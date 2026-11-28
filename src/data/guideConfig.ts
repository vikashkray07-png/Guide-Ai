import type { LanguagePreference, VoiceCharacter } from "../types/guide";

export const VOICE_CHARACTERS: VoiceCharacter[] = [
  {
    id: "aarav",
    name: "Aarav",
    gender: "Male",
    primaryLanguage: "Hindi & Hinglish",
    accentLabel: "Warm Male · Hindi & English",
    description: "Deep, calm male voice with crisp Hindi Devanagari and English pronunciation.",
    sampleText: "नमस्ते, मैं आरव हूँ। आज मैं आपकी क्या मदद कर सकता हूँ?",
    speechRecognitionLang: "hi-IN",
  },
  {
    id: "kavya",
    name: "Kavya",
    gender: "Female",
    primaryLanguage: "Hindi & Hinglish",
    accentLabel: "Expressive Female · Hindi & English",
    description: "Clear, melodic female voice tuned for natural Hindi rhythm and accurate diction.",
    sampleText: "नमस्ते, मैं काव्या हूँ। स्क्रीन दिखाएं या सवाल पूछें, मैं तुरंत मदद करूँगी।",
    speechRecognitionLang: "hi-IN",
  },
  {
    id: "ethan",
    name: "Ethan",
    gender: "Male",
    primaryLanguage: "English",
    accentLabel: "Crisp Male · English",
    description: "Confident, deep male narrator for clear English guidance and technical answers.",
    sampleText: "Hello, I am Ethan. Ask anything about your screen and I will guide you step by step.",
    speechRecognitionLang: "en-US",
  },
  {
    id: "aria",
    name: "Aria",
    gender: "Female",
    primaryLanguage: "English",
    accentLabel: "Natural Female · English",
    description: "Smooth, studio-clear female narrator with natural pacing and effortless flow.",
    sampleText: "Hi, I am Aria. Tap the G bubble anytime and I will help you right away.",
    speechRecognitionLang: "en-US",
  },
];

export const LANGUAGE_OPTIONS: { value: LanguagePreference; label: string }[] = [
  { value: "auto", label: "Auto (Any Language)" },
  { value: "Hindi", label: "Hindi (हिन्दी)" },
  { value: "Hinglish", label: "Hinglish" },
  { value: "English", label: "English" },
  { value: "Bengali", label: "Bengali (বাংলা)" },
  { value: "Marathi", label: "Marathi (मराठी)" },
  { value: "Tamil", label: "Tamil (தமிழ்)" },
];
