import React, { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { Mic, MicOff, Send, Square, Volume2 } from "lucide-react";
import type { ChatMessage } from "../types/guide";

interface GuideOverlayProps {
  messages: ChatMessage[];
  isGenerating: boolean;
  onAskAboutScreen: () => void;
  onSendMessage: (text: string) => void;
  onStopGenerating: () => void;
  onCancel: () => void;
  onPowerOff: () => void;
  isListening: boolean;
  isTranscribing: boolean;
  interimTranscript: string;
  onToggleVoiceCommand: () => void;
  speakingId: string | null;
  isLoadingAudio: boolean;
  onSpeakMessage: (text: string, messageId: string) => void;
  onStopSpeech: () => void;
}

function cleanDisplayText(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[a-z]*\n?/gi, "").replace(/```/g, ""))
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*\*\s+/gm, "- ");
}

export function GuideOverlay({
  messages,
  isGenerating,
  onAskAboutScreen,
  onSendMessage,
  onStopGenerating,
  onCancel,
  onPowerOff,
  isListening,
  isTranscribing,
  interimTranscript,
  onToggleVoiceCommand,
  speakingId,
  isLoadingAudio,
  onSpeakMessage,
  onStopSpeech,
}: GuideOverlayProps) {
  const [inputText, setInputText] = useState("");
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, isGenerating, interimTranscript, isListening, isTranscribing]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed) return;
    setInputText("");
    onSendMessage(trimmed);
  };

  return (
    <motion.div
      role="dialog"
      aria-label="Guide AI Overlay"
      initial={{ y: 40, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      exit={{ y: 40, opacity: 0 }}
      transition={{ type: "spring", stiffness: 360, damping: 30 }}
      className="fixed inset-x-0 bottom-0 z-50 flex h-[310px] flex-col overflow-hidden border-t border-white/10 bg-[#101826] px-4 pt-3.5 pb-4 text-slate-100 shadow-[0_-16px_48px_rgba(0,0,0,0.65)] sm:inset-x-auto sm:right-5 sm:bottom-5 sm:h-[325px] sm:w-[410px] sm:rounded-2xl sm:border"
    >
      {/* Top Row: Guide AI + OFF */}
      <div className="flex shrink-0 items-center justify-between gap-3">
        <span className="text-lg font-bold tracking-tight text-[#F4B94B]">
          Guide AI
        </span>

        <button
          type="button"
          onClick={onPowerOff}
          aria-label="Turn Off Guide AI"
          className="inline-flex min-h-[38px] min-w-[68px] items-center justify-center rounded-md bg-[#DF3232] px-4 text-xs font-bold tracking-wide text-white uppercase transition-colors hover:bg-red-700 active:scale-95"
        >
          OFF
        </button>
      </div>

      {/* Fixed-height Scrollable Chat Area */}
      <div
        ref={scrollContainerRef}
        className="guide-scroll mt-3 min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1 text-sm leading-relaxed"
      >
        {messages.length === 0 ? (
          <p className="flex items-start gap-2 text-slate-100">
            <span aria-hidden="true" className="mt-0.5 text-xs text-[#F4B94B]">
              ➤
            </span>
            <span>Hello I&apos;m GUIDE AI Your screen and assist helper</span>
          </p>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === "user";
            const isSpeakingThis = speakingId === msg.id;
            const display = cleanDisplayText(msg.text);

            if (isUser) {
              return (
                <div
                  key={msg.id}
                  className="rounded-md bg-white/[0.06] px-2.5 py-1.5 text-xs text-slate-200"
                >
                  <span className="font-semibold text-[#F4B94B]">You: </span>
                  <span className="break-words">{display}</span>
                </div>
              );
            }

            return (
              <div key={msg.id} className="space-y-1">
                <div
                  className={`flex items-start gap-2 ${
                    msg.error ? "text-rose-300" : "text-slate-100"
                  }`}
                >
                  <span aria-hidden="true" className="mt-0.5 shrink-0 text-xs text-[#F4B94B]">
                    ➤
                  </span>
                  <div className="min-w-0 flex-1 whitespace-pre-wrap break-words">
                    {display || (msg.isStreaming ? "Thinking..." : "")}
                  </div>
                </div>

                {display && !msg.isStreaming && !msg.error && (
                  <div className="pl-5">
                    <button
                      type="button"
                      onClick={() =>
                        isSpeakingThis
                          ? onStopSpeech()
                          : onSpeakMessage(display, msg.id)
                      }
                      className="inline-flex min-h-[28px] items-center gap-1 text-[11px] font-medium text-slate-400 transition-colors hover:text-[#F4B94B]"
                    >
                      {isSpeakingThis ? (
                        <>
                          <Square className="h-3 w-3 fill-current text-[#F4B94B]" />
                          <span className="text-[#F4B94B]">
                            {isLoadingAudio ? "Loading..." : "Stop"}
                          </span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-3.5 w-3.5" />
                          <span>Listen</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}

        {(isListening || isTranscribing) && (
          <p className="text-xs font-medium text-[#F4B94B]">
            {isTranscribing
              ? "Processing voice..."
              : interimTranscript || "Listening..."}
          </p>
        )}
      </div>

      {/* Input Row */}
      <form onSubmit={handleSubmit} className="mt-3 shrink-0">
        <div className="flex items-center gap-1 rounded-md bg-[#232F40] px-3 py-1 focus-within:ring-1 focus-within:ring-[#F4B94B]/70">
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Ask a question..."
            className="min-h-[40px] w-full flex-1 bg-transparent text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />

          <button
            type="button"
            onClick={onToggleVoiceCommand}
            aria-label={isListening ? "Stop voice command" : "Voice command"}
            title={isListening ? "Stop listening" : "Voice command"}
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition-colors ${
              isListening
                ? "bg-rose-600 text-white animate-pulse"
                : "text-slate-300 hover:bg-white/10 hover:text-white"
            }`}
          >
            {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>

          {isGenerating ? (
            <button
              type="button"
              onClick={onStopGenerating}
              aria-label="Stop response"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[#F4B94B] transition-colors hover:bg-white/10"
            >
              <Square className="h-4 w-4 fill-current" />
            </button>
          ) : (
            inputText.trim() && (
              <button
                type="submit"
                aria-label="Send question"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[#F4B94B] transition-colors hover:bg-white/10"
              >
                <Send className="h-4 w-4" />
              </button>
            )
          )}
        </div>
      </form>

      {/* Bottom 2-Button Row: ASK ABOUT SCREEN & CANCEL */}
      <div className="mt-2.5 grid shrink-0 grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={onAskAboutScreen}
          disabled={isGenerating}
          className="flex min-h-[46px] items-center justify-center rounded-md bg-[#F4B94B] px-3 text-xs font-bold tracking-wide text-[#111827] uppercase transition-colors hover:bg-[#e5aa3d] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
        >
          ASK ABOUT SCREEN
        </button>

        <button
          type="button"
          onClick={onCancel}
          className="flex min-h-[46px] items-center justify-center rounded-md bg-[#37475A] px-3 text-xs font-bold tracking-wide text-white uppercase transition-colors hover:bg-[#44576d] active:scale-[0.98]"
        >
          CANCEL
        </button>
      </div>
    </motion.div>
  );
}
