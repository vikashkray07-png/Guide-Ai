import React from "react";
import { motion } from "motion/react";
import { Check, Power, Square, Volume2, VolumeX } from "lucide-react";
import { LANGUAGE_OPTIONS, VOICE_CHARACTERS } from "../data/guideConfig";
import type { LanguagePreference, VoiceCharacterId } from "../types/guide";

interface WorkspaceScreenProps {
  isGuideOn: boolean;
  isOverlayOpen: boolean;
  onTurnOnGuide: () => void;
  onTurnOffGuide: () => void;
  onOpenOverlay: () => void;
  displayVideoRef: React.RefObject<HTMLVideoElement | null>;
  selectedCharacter: VoiceCharacterId;
  onSelectCharacter: (id: VoiceCharacterId) => void;
  speakingId: string | null;
  isLoadingAudio: boolean;
  onTestVoice: (text: string, characterId: VoiceCharacterId, sampleId: string) => void;
  onStopSpeech: () => void;
  autoSpeak: boolean;
  onToggleAutoSpeak: () => void;
  language: LanguagePreference;
  onSelectLanguage: (lang: LanguagePreference) => void;
}

export function WorkspaceScreen({
  isGuideOn,
  isOverlayOpen,
  onTurnOnGuide,
  onTurnOffGuide,
  onOpenOverlay,
  displayVideoRef,
  selectedCharacter,
  onSelectCharacter,
  speakingId,
  isLoadingAudio,
  onTestVoice,
  onStopSpeech,
  autoSpeak,
  onToggleAutoSpeak,
  language,
  onSelectLanguage,
}: WorkspaceScreenProps) {
  return (
    <div className="relative min-h-[100dvh] overflow-x-hidden bg-[#090E17] text-slate-100">
      {/* Subtle Ambient Gold Backdrop Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 -top-40 mx-auto h-80 max-w-3xl rounded-full bg-[#F4B94B]/10 blur-[120px]"
      />

      {/* Hidden video element to hold active screen capture stream cleanly */}
      <video ref={displayVideoRef} autoPlay playsInline muted className="hidden" />

      {/* Minimal Header — Brand + Power Action only */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#090E17]/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[#F4C465] to-[#D69D33] text-sm font-extrabold text-[#111827]">
              G
            </span>
            <span className="text-lg font-bold tracking-tight text-[#F4B94B]">
              Guide AI
            </span>
          </div>

          <button
            type="button"
            onClick={isGuideOn ? onTurnOffGuide : onTurnOnGuide}
            className={`inline-flex min-h-[40px] shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-4 text-xs font-bold tracking-wide uppercase transition-colors ${
              isGuideOn
                ? "bg-[#DF3232] text-white hover:bg-red-700"
                : "bg-[#F4B94B] text-[#111827] hover:bg-[#e5aa3d]"
            }`}
          >
            <Power className="h-3.5 w-3.5" />
            <span>{isGuideOn ? "OFF" : "Turn On"}</span>
          </button>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-5xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
        {/* Premium Hero Control Surface */}
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
          className="rounded-2xl border border-white/10 bg-[#111927]/90 p-5 shadow-2xl sm:p-8"
        >
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="max-w-xl space-y-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-white sm:text-4xl [text-wrap:balance]">
                Your fast screen &amp; voice guide, in any language.
              </h1>
              <p className="text-sm leading-relaxed text-slate-400 sm:text-base">
                Tap <span className="font-semibold text-[#F4B94B]">Launch Guide AI</span> to activate the floating{" "}
                <span className="font-semibold text-[#F4B94B]">G</span> bubble and ask anything by text or voice.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <motion.button
                whileTap={{ scale: 0.97 }}
                type="button"
                onClick={isGuideOn ? onOpenOverlay : onTurnOnGuide}
                className="inline-flex min-h-[46px] items-center justify-center rounded-xl bg-[#F4B94B] px-6 text-sm font-bold text-[#111827] shadow-lg shadow-[#F4B94B]/15 transition-colors hover:bg-[#e5aa3d]"
              >
                {isGuideOn
                  ? isOverlayOpen
                    ? "Overlay Active"
                    : "Open Guide AI"
                  : "Launch Guide AI"}
              </motion.button>
            </div>
          </div>

          {/* Language & Voice Reply Controls */}
          <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-white/10 pt-5">
            <div className="flex items-center gap-2">
              <label htmlFor="home-language" className="text-xs font-medium text-slate-400">
                Language
              </label>
              <select
                id="home-language"
                value={language}
                onChange={(e) => onSelectLanguage(e.target.value as LanguagePreference)}
                className="min-h-[40px] rounded-xl border border-white/15 bg-[#1A2436] px-3 text-xs font-medium text-white focus:border-[#F4B94B] focus:outline-none"
              >
                {LANGUAGE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={onToggleAutoSpeak}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition-colors ${
                autoSpeak
                  ? "border-[#F4B94B]/40 bg-[#F4B94B]/15 text-[#F4B94B]"
                  : "border-white/15 bg-white/5 text-slate-300 hover:bg-white/10"
              }`}
            >
              {autoSpeak ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
              <span>{autoSpeak ? "Auto-Speak: On" : "Auto-Speak: Off"}</span>
            </button>
          </div>
        </motion.section>

        {/* Voice Characters Selection on Home Page */}
        <section className="space-y-4">
          <div>
            <h2 className="text-lg font-bold text-white sm:text-xl">
              Voice Characters
            </h2>
            <p className="text-sm text-slate-400">
              Select a Hindi or English voice character for clear, natural pronunciation.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {VOICE_CHARACTERS.map((char, index) => {
              const isSelected = selectedCharacter === char.id;
              const sampleId = `sample-${char.id}`;
              const isSpeakingSample = speakingId === sampleId;

              return (
                <motion.div
                  key={char.id}
                  initial={{ opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.35,
                    delay: index * 0.06,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  className={`flex flex-col justify-between rounded-2xl border p-5 transition-colors ${
                    isSelected
                      ? "border-[#F4B94B] bg-[#162032] shadow-lg shadow-[#F4B94B]/10"
                      : "border-white/10 bg-[#111927] hover:border-white/20"
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-white">
                          {char.name}
                        </h3>
                        <p className="text-xs text-slate-400">
                          {char.primaryLanguage} · {char.gender}
                        </p>
                      </div>
                      {isSelected && (
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#F4B94B] text-[#111827]">
                          <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                        </span>
                      )}
                    </div>

                    <p className="mt-3 text-xs leading-relaxed text-slate-300">
                      {char.description}
                    </p>
                    <p className="mt-2.5 text-xs italic text-slate-400">
                      “{char.sampleText}”
                    </p>
                  </div>

                  <div className="mt-4 flex items-center gap-2 pt-2">
                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      onClick={() => onSelectCharacter(char.id)}
                      className={`min-h-[42px] flex-1 rounded-xl px-3 text-xs font-bold transition-colors ${
                        isSelected
                          ? "bg-[#F4B94B] text-[#111827]"
                          : "border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10"
                      }`}
                    >
                      {isSelected ? "Selected" : "Select"}
                    </motion.button>

                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      onClick={() =>
                        isSpeakingSample
                          ? onStopSpeech()
                          : onTestVoice(char.sampleText, char.id, sampleId)
                      }
                      aria-label={`Test ${char.name} voice`}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-semibold text-slate-200 transition-colors hover:bg-white/10"
                    >
                      {isSpeakingSample ? (
                        <>
                          <Square className="h-3.5 w-3.5 fill-current text-[#F4B94B]" />
                          <span className="text-[#F4B94B]">
                            {isLoadingAudio ? "..." : "Stop"}
                          </span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-3.5 w-3.5" />
                          <span>Test</span>
                        </>
                      )}
                    </motion.button>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
