export type VoiceCharacterId = "aarav" | "kavya" | "ethan" | "aria";

export interface VoiceCharacter {
  id: VoiceCharacterId;
  name: string;
  gender: "Male" | "Female";
  primaryLanguage: string;
  accentLabel: string;
  description: string;
  sampleText: string;
  speechRecognitionLang: string;
}

export type LanguagePreference =
  | "auto"
  | "Hindi"
  | "Hinglish"
  | "English"
  | "Bengali"
  | "Marathi"
  | "Tamil";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: number;
  isStreaming?: boolean;
  error?: string;
}

export type ScreenSourceMode = "page" | "display" | "uploaded";
