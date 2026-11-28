import { useCallback, useEffect, useRef, useState } from "react";
import type { VoiceCharacterId } from "../types/guide";

export function useVoicePlayer() {
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  const stopSpeech = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }

    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }

    setIsLoadingAudio(false);
    setSpeakingId(null);
  }, []);

  useEffect(() => {
    return () => {
      stopSpeech();
    };
  }, [stopSpeech]);

  const playBrowserFallback = useCallback(
    (text: string, characterId: VoiceCharacterId, itemId: string) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        setSpeakingId(null);
        return;
      }

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      const hasDevanagari = /[\u0900-\u097F]/.test(text);
      const isHindiChar = characterId === "aarav" || characterId === "kavya";
      const targetLang = hasDevanagari || isHindiChar ? "hi" : "en";

      const voices = window.speechSynthesis.getVoices();
      const matchingLang = voices.filter((v) =>
        v.lang.toLowerCase().startsWith(targetLang)
      );

      if (matchingLang.length > 0) {
        const isFemale = characterId === "kavya" || characterId === "aria";
        const gendered = matchingLang.find((v) => {
          const n = v.name.toLowerCase();
          return isFemale
            ? n.includes("female") || n.includes("kavya") || n.includes("aria") || n.includes("samantha") || n.includes("zira") || n.includes("kalpana") || n.includes("lekha") || n.includes("swara") || n.includes("heera")
            : n.includes("male") || n.includes("aarav") || n.includes("david") || n.includes("mark") || n.includes("daniel") || n.includes("rishi") || n.includes("madhur") || n.includes("hemant");
        });
        utterance.voice = gendered ?? matchingLang[0];
      }

      utterance.lang = targetLang === "hi" ? "hi-IN" : "en-US";
      utterance.pitch =
        characterId === "aarav"
          ? 0.88
          : characterId === "kavya"
            ? 1.12
            : characterId === "ethan"
              ? 0.92
              : 1.08;
      utterance.rate = 0.98;
      utterance.onend = () => setSpeakingId(null);
      utterance.onerror = () => setSpeakingId(null);

      setSpeakingId(itemId);
      window.speechSynthesis.speak(utterance);
    },
    []
  );

  const speakText = useCallback(
    async (text: string, characterId: VoiceCharacterId, itemId: string) => {
      if (!text.trim()) return;

      if (speakingId === itemId) {
        stopSpeech();
        return;
      }

      stopSpeech();
      const controller = new AbortController();
      abortRef.current = controller;
      setSpeakingId(itemId);
      setIsLoadingAudio(true);

      try {
        const res = await fetch("/api/guide/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, characterId }),
          signal: controller.signal,
        });

        const data = (await res.json()) as {
          audioBase64?: string;
          mimeType?: string;
          error?: string;
        };

        if (controller.signal.aborted) return;

        if (!res.ok || !data.audioBase64) {
          throw new Error(data.error || "Audio generation failed");
        }

        const byteChars = atob(data.audioBase64);
        const bytes = new Uint8Array(byteChars.length);
        for (let i = 0; i < byteChars.length; i++) {
          bytes[i] = byteChars.charCodeAt(i);
        }

        const blob = new Blob([bytes], { type: data.mimeType || "audio/wav" });
        const url = URL.createObjectURL(blob);
        objectUrlRef.current = url;

        const audio = new Audio(url);
        audioRef.current = audio;

        audio.onended = () => {
          stopSpeech();
        };
        audio.onerror = () => {
          stopSpeech();
        };

        setIsLoadingAudio(false);
        await audio.play();
      } catch (err) {
        if (controller.signal.aborted) return;
        setIsLoadingAudio(false);
        playBrowserFallback(text, characterId, itemId);
        if (err instanceof Error && err.name === "AbortError") {
          stopSpeech();
        }
      }
    },
    [playBrowserFallback, speakingId, stopSpeech]
  );

  return {
    speakingId,
    isLoadingAudio,
    speakText,
    stopSpeech,
  };
}
