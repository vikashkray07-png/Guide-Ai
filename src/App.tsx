import { useCallback, useRef, useState } from "react";
import { AnimatePresence } from "motion/react";
import { FloatingBubble } from "./components/FloatingBubble";
import { GuideOverlay } from "./components/GuideOverlay";
import { PermissionModal } from "./components/PermissionModal";
import { WorkspaceScreen } from "./components/WorkspaceScreen";
import { VOICE_CHARACTERS } from "./data/guideConfig";
import { useVoiceCommand } from "./hooks/useVoiceCommand";
import { useVoicePlayer } from "./hooks/useVoicePlayer";
import type {
  ChatMessage,
  LanguagePreference,
  VoiceCharacterId,
} from "./types/guide";
import { captureVideoFrame, type CapturedFrame } from "./utils/screenCapture";

const PERMISSIONS_DONE_KEY = "guide_ai_permissions_completed_v1";

function hasCompletedInitialSetup(): boolean {
  try {
    return typeof window !== "undefined" && localStorage.getItem(PERMISSIONS_DONE_KEY) === "1";
  } catch {
    return false;
  }
}

function shouldInspectScreenForPrompt(prompt: string): boolean {
  return /\b(screen|page|this|here|above|below|visible|shown|solve|error|form|image|photo|screenshot|read|help me here|what is on)\b|स्क्रीन|इसपे|इसमें|यहाँ|दिखा|पढ़|हल|सवाल|isme|ispe|ye kya|yaha|dikha|padh/i.test(
    prompt
  );
}

function stripMarkdown(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[a-z]*\n?/gi, "").replace(/```/g, ""))
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*\*\s+/gm, "- ");
}

export default function App() {
  const [isGuideOn, setIsGuideOn] = useState(() => hasCompletedInitialSetup());
  const [isOverlayOpen, setIsOverlayOpen] = useState(false);
  const [showPermissionPrompt, setShowPermissionPrompt] = useState(false);
  const [isRequestingPermissions, setIsRequestingPermissions] = useState(false);

  const [bubblePosition, setBubblePosition] = useState<{ x: number; y: number }>(() => {
    if (typeof window === "undefined") return { x: 24, y: 120 };
    return {
      x: Math.max(16, window.innerWidth - 76),
      y: Math.max(90, Math.round(window.innerHeight * 0.22)),
    };
  });

  const [isSharingDisplay, setIsSharingDisplay] = useState(false);
  const displayStreamRef = useRef<MediaStream | null>(null);
  const displayVideoRef = useRef<HTMLVideoElement | null>(null);

  const [autoSpeak, setAutoSpeak] = useState(true);
  const [selectedCharacter, setSelectedCharacter] = useState<VoiceCharacterId>("kavya");
  const [language, setLanguage] = useState<LanguagePreference>("auto");

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const askAbortRef = useRef<AbortController | null>(null);

  const { speakingId, isLoadingAudio, speakText, stopSpeech } = useVoicePlayer();

  const stopDisplayShare = useCallback(() => {
    if (displayStreamRef.current) {
      displayStreamRef.current.getTracks().forEach((track) => track.stop());
      displayStreamRef.current = null;
    }
    if (displayVideoRef.current) {
      displayVideoRef.current.srcObject = null;
    }
    setIsSharingDisplay(false);
  }, []);

  const requestInitialPermissionsAndActivate = useCallback(async () => {
    setIsRequestingPermissions(true);

    // 1. Request Microphone permission (for voice commands)
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        const micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        micStream.getTracks().forEach((t) => t.stop());
      } catch {
        // User denied or unavailable; text chat still works cleanly
      }
    }

    // 2. Request Screen Capture permission (if supported by current browser)
    if (navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) {
      try {
        const screenStream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 10, max: 15 } },
          audio: false,
        });

        stopDisplayShare();
        displayStreamRef.current = screenStream;

        const [videoTrack] = screenStream.getVideoTracks();
        if (videoTrack) {
          videoTrack.onended = () => {
            stopDisplayShare();
          };
        }

        if (displayVideoRef.current) {
          displayVideoRef.current.srcObject = screenStream;
          await displayVideoRef.current.play().catch(() => {});
        }
        setIsSharingDisplay(true);
      } catch {
        // User denied or mobile browser blocked getDisplayMedia; page-context capture remains active
      }
    }

    try {
      localStorage.setItem(PERMISSIONS_DONE_KEY, "1");
    } catch {
      // Ignore storage failures
    }

    setIsRequestingPermissions(false);
    setShowPermissionPrompt(false);
    setIsGuideOn(true);
    setIsOverlayOpen(false);
  }, [stopDisplayShare]);

  const handleTurnOnGuide = useCallback(() => {
    if (!hasCompletedInitialSetup()) {
      setShowPermissionPrompt(true);
      return;
    }
    setIsGuideOn(true);
    setIsOverlayOpen(false);
  }, []);

  const getActiveScreenSnapshot = useCallback((): {
    frame: CapturedFrame | null;
    textContext: string;
  } => {
    if (isSharingDisplay) {
      const frame = captureVideoFrame(displayVideoRef.current);
      if (frame) {
        return {
          frame,
          textContext: "Live shared screen captured right now.",
        };
      }
    }

    const visibleText =
      typeof document !== "undefined"
        ? (document.querySelector("main")?.innerText ?? "").trim().slice(0, 3000)
        : "";

    return {
      frame: null,
      textContext: visibleText
        ? `Current screen view:\n${visibleText}`
        : "User is currently on the Guide AI screen.",
    };
  }, [isSharingDisplay]);

  const handleStopGenerating = useCallback(() => {
    if (askAbortRef.current) {
      askAbortRef.current.abort();
      askAbortRef.current = null;
    }
    setIsGenerating(false);
  }, []);

  const handleSendMessage = useCallback(
    async (
      userPrompt: string,
      options?: { mode?: "chat" | "screen-inspect" }
    ) => {
      const trimmed = userPrompt.trim();
      if (!trimmed) return;

      handleStopGenerating();
      stopSpeech();
      setInterimTranscript("");

      const isScreenMode =
        options?.mode === "screen-inspect" || shouldInspectScreenForPrompt(trimmed);
      const snapshot = isScreenMode
        ? getActiveScreenSnapshot()
        : { frame: null, textContext: "" };

      const userMsgId = `u-${Date.now()}`;
      const assistantMsgId = `a-${Date.now() + 1}`;

      const historySnapshot = messages
        .filter((m) => !m.error && m.text.trim())
        .slice(-8)
        .map((m) => ({ role: m.role, text: m.text }));

      setMessages((prev) => [
        ...prev,
        {
          id: userMsgId,
          role: "user",
          text: trimmed,
          timestamp: Date.now(),
        },
        {
          id: assistantMsgId,
          role: "assistant",
          text: "",
          timestamp: Date.now(),
          isStreaming: true,
        },
      ]);

      const controller = new AbortController();
      askAbortRef.current = controller;
      setIsGenerating(true);

      let accumulatedText = "";

      try {
        const response = await fetch("/api/guide/ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: trimmed,
            history: historySnapshot,
            screenImageBase64: snapshot.frame?.base64,
            screenImageMimeType: snapshot.frame?.mimeType,
            screenTextContext: snapshot.textContext || undefined,
            language,
            mode: isScreenMode ? "screen-inspect" : "chat",
          }),
          signal: controller.signal,
        });

        if (!response.ok) {
          const errJson = (await response.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || "Guide AI could not respond right now.");
        }

        const reader = response.body?.getReader();
        if (!reader) {
          throw new Error("Streaming unavailable.");
        }

        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            const trimmedLine = line.trim();
            if (!trimmedLine.startsWith("data:")) continue;
            const jsonText = trimmedLine.slice(5).trim();
            if (!jsonText) continue;

            try {
              const event = JSON.parse(jsonText) as {
                type: string;
                text?: string;
                error?: string;
              };

              if (event.type === "delta" && event.text) {
                accumulatedText += event.text;
                const cleanText = stripMarkdown(accumulatedText);
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantMsgId ? { ...m, text: cleanText } : m
                  )
                );
              } else if (event.type === "error") {
                throw new Error(event.error || "Guide AI encountered an error.");
              }
            } catch (parseErr) {
              if (parseErr instanceof Error && parseErr.message !== "Unexpected end of JSON input") {
                throw parseErr;
              }
            }
          }
        }

        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId ? { ...m, isStreaming: false } : m
          )
        );

        if (autoSpeak && accumulatedText.trim()) {
          void speakText(accumulatedText, selectedCharacter, assistantMsgId);
        }
      } catch (err) {
        if (controller.signal.aborted) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId ? { ...m, isStreaming: false } : m
            )
          );
        } else {
          const message =
            err instanceof Error ? err.message : "Could not reach Guide AI.";
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? { ...m, text: message, isStreaming: false, error: message }
                : m
            )
          );
        }
      } finally {
        setIsGenerating(false);
        askAbortRef.current = null;
      }
    },
    [
      autoSpeak,
      getActiveScreenSnapshot,
      handleStopGenerating,
      language,
      messages,
      selectedCharacter,
      speakText,
      stopSpeech,
    ]
  );

  const activeChar =
    VOICE_CHARACTERS.find((c) => c.id === selectedCharacter) ?? VOICE_CHARACTERS[1];

  const speechLang =
    language === "Hindi" || language === "Hinglish"
      ? "hi-IN"
      : language === "English"
        ? "en-US"
        : activeChar.speechRecognitionLang;

  const { isListening, isTranscribing, startListening, stopListening } = useVoiceCommand({
    lang: speechLang,
    onInterim: (text) => setInterimTranscript(text),
    onTranscript: (finalText) => {
      setInterimTranscript("");
      void handleSendMessage(finalText);
    },
    onError: (errMsg) => {
      setInterimTranscript("");
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          text: errMsg,
          timestamp: Date.now(),
          error: errMsg,
        },
      ]);
    },
  });

  // Complete Power Off — shuts down overlay AND floating G bubble completely
  const handleTurnOffGuide = useCallback(() => {
    handleStopGenerating();
    stopListening();
    stopSpeech();
    stopDisplayShare();
    setInterimTranscript("");
    setMessages([]);
    setIsOverlayOpen(false);
    setIsGuideOn(false);
  }, [handleStopGenerating, stopDisplayShare, stopListening, stopSpeech]);

  const handleAskAboutScreen = useCallback(() => {
    const prompt =
      language === "Hindi"
        ? "इस स्क्रीन पर क्या है बताओ और यहाँ जो भी काम या सवाल अटका है उसे पूरा करने के लिए सही कदम बताओ।"
        : language === "Hinglish"
          ? "Is screen ke baare me batao aur jo kaam ya sawal fasa hai use pura karne ke liye step-by-step madad karo."
          : "Tell me what is on this screen and guide me step-by-step to complete any task or issue shown here.";

    void handleSendMessage(prompt, { mode: "screen-inspect" });
  }, [handleSendMessage, language]);

  return (
    <>
      <WorkspaceScreen
        isGuideOn={isGuideOn}
        isOverlayOpen={isOverlayOpen}
        onTurnOnGuide={handleTurnOnGuide}
        onTurnOffGuide={handleTurnOffGuide}
        onOpenOverlay={() => setIsOverlayOpen(true)}
        displayVideoRef={displayVideoRef}
        selectedCharacter={selectedCharacter}
        onSelectCharacter={setSelectedCharacter}
        speakingId={speakingId}
        isLoadingAudio={isLoadingAudio}
        onTestVoice={(text, charId, id) => void speakText(text, charId, id)}
        onStopSpeech={stopSpeech}
        autoSpeak={autoSpeak}
        onToggleAutoSpeak={() => setAutoSpeak((v) => !v)}
        language={language}
        onSelectLanguage={setLanguage}
      />

      <AnimatePresence>
        {showPermissionPrompt && (
          <PermissionModal
            isRequesting={isRequestingPermissions}
            onAllowAndActivate={() => void requestInitialPermissionsAndActivate()}
            onCancel={() => setShowPermissionPrompt(false)}
          />
        )}
      </AnimatePresence>

      {isGuideOn && !isOverlayOpen && (
        <FloatingBubble
          position={bubblePosition}
          onPositionChange={setBubblePosition}
          onTap={() => setIsOverlayOpen(true)}
        />
      )}

      <AnimatePresence>
        {isGuideOn && isOverlayOpen && (
          <GuideOverlay
            messages={messages}
            isGenerating={isGenerating}
            onAskAboutScreen={handleAskAboutScreen}
            onSendMessage={(text) => void handleSendMessage(text)}
            onStopGenerating={handleStopGenerating}
            onCancel={() => {
              handleStopGenerating();
              stopListening();
              stopSpeech();
              setInterimTranscript("");
              setMessages([]);
              setIsOverlayOpen(false);
            }}
            onPowerOff={handleTurnOffGuide}
            isListening={isListening}
            isTranscribing={isTranscribing}
            interimTranscript={interimTranscript}
            onToggleVoiceCommand={startListening}
            speakingId={speakingId}
            isLoadingAudio={isLoadingAudio}
            onSpeakMessage={(text, msgId) =>
              void speakText(text, selectedCharacter, msgId)
            }
            onStopSpeech={stopSpeech}
          />
        )}
      </AnimatePresence>
    </>
  );
}
