import { useCallback, useEffect, useRef, useState } from "react";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}

interface SpeechRecognitionInstance extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

interface UseVoiceCommandOptions {
  lang: string;
  onInterim?: (text: string) => void;
  onTranscript: (text: string) => void;
  onError?: (message: string) => void;
}

export function useVoiceCommand({
  lang,
  onInterim,
  onTranscript,
  onError,
}: UseVoiceCommandOptions) {
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const autoStopTimerRef = useRef<number | null>(null);
  const finalBufferRef = useRef("");
  const latestPreviewRef = useRef("");
  const fallbackTriggeredRef = useRef(false);

  const onInterimRef = useRef(onInterim);
  const onTranscriptRef = useRef(onTranscript);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onInterimRef.current = onInterim;
    onTranscriptRef.current = onTranscript;
    onErrorRef.current = onError;
  }, [onInterim, onTranscript, onError]);

  const clearAutoStopTimer = useCallback(() => {
    if (autoStopTimerRef.current !== null) {
      window.clearTimeout(autoStopTimerRef.current);
      autoStopTimerRef.current = null;
    }
  }, []);

  const stopListening = useCallback(() => {
    clearAutoStopTimer();

    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore already stopped recognition
      }
      recognitionRef.current = null;
    }

    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try {
        recorderRef.current.stop();
      } catch {
        // Ignore
      }
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    setIsListening(false);
  }, [clearAutoStopTimer]);

  useEffect(() => {
    return () => {
      stopListening();
    };
  }, [stopListening]);

  const startMediaRecorderFallback = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const mimeType = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : MediaRecorder.isTypeSupported("audio/mp4")
          ? "audio/mp4"
          : "";

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        clearAutoStopTimer();
        setIsListening(false);
        const blobType = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: blobType });
        chunksRef.current = [];

        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
        }

        if (blob.size < 400) {
          onInterimRef.current?.("");
          return;
        }

        setIsTranscribing(true);
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error("Audio read failed."));
            reader.readAsDataURL(blob);
          });

          const res = await fetch("/api/guide/transcribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              audioBase64: base64,
              mimeType: blobType,
              languageHint: lang,
            }),
          });
          const data = (await res.json()) as { text?: string; error?: string };
          if (!res.ok) {
            throw new Error(data.error || "Could not transcribe voice.");
          }
          if (data.text && data.text.trim()) {
            onTranscriptRef.current(data.text.trim());
          } else {
            onErrorRef.current?.("Could not hear clearly. Please speak again.");
          }
        } catch (err) {
          const message =
            err instanceof Error ? err.message : "Voice transcription failed.";
          onErrorRef.current?.(message);
        } finally {
          setIsTranscribing(false);
        }
      };

      recorderRef.current = recorder;
      recorder.start();
      setIsListening(true);
      onInterimRef.current?.("Listening... tap Mic again to send");

      clearAutoStopTimer();
      autoStopTimerRef.current = window.setTimeout(() => {
        if (recorderRef.current && recorderRef.current.state !== "inactive") {
          try {
            recorderRef.current.stop();
          } catch {
            // Ignore
          }
        }
      }, 9000);
    } catch {
      setIsListening(false);
      onErrorRef.current?.(
        "Microphone permission is required for voice commands."
      );
    }
  }, [clearAutoStopTimer, lang]);

  const startListening = useCallback(() => {
    if (isListening || isTranscribing) {
      stopListening();
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      void startMediaRecorderFallback();
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = lang;
      finalBufferRef.current = "";
      latestPreviewRef.current = "";
      fallbackTriggeredRef.current = false;

      recognition.onresult = (event) => {
        let interim = "";
        let finalChunk = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const text = result[0]?.transcript ?? "";
          if (result.isFinal) {
            finalChunk += text;
          } else {
            interim += text;
          }
        }

        if (finalChunk) {
          finalBufferRef.current = `${finalBufferRef.current} ${finalChunk}`.trim();
        }
        const preview = `${finalBufferRef.current} ${interim}`.trim();
        if (preview) {
          latestPreviewRef.current = preview;
          onInterimRef.current?.(preview);
        }
      };

      recognition.onerror = (event) => {
        setIsListening(false);
        recognitionRef.current = null;

        if (
          event.error === "network" ||
          event.error === "service-not-allowed" ||
          event.error === "audio-capture" ||
          event.error === "language-not-supported"
        ) {
          fallbackTriggeredRef.current = true;
          void startMediaRecorderFallback();
          return;
        }

        if (event.error === "not-allowed") {
          onErrorRef.current?.("Microphone access was blocked. Please allow mic permission.");
        } else if (event.error !== "no-speech" && event.error !== "aborted") {
          onErrorRef.current?.(`Voice input issue: ${event.error}`);
        }
      };

      recognition.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
        if (fallbackTriggeredRef.current) {
          return;
        }
        const spoken = (finalBufferRef.current || latestPreviewRef.current).trim();
        finalBufferRef.current = "";
        latestPreviewRef.current = "";
        if (spoken) {
          onTranscriptRef.current(spoken);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
      setIsListening(true);
    } catch {
      void startMediaRecorderFallback();
    }
  }, [isListening, isTranscribing, lang, startMediaRecorderFallback, stopListening]);

  return {
    isListening,
    isTranscribing,
    startListening,
    stopListening,
  };
}
