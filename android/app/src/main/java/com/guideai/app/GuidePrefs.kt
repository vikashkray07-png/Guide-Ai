package com.guideai.app

import android.content.Context

data class VoiceCharacterInfo(
    val id: String,
    val name: String,
    val languageLabel: String,
    val description: String,
    val sampleText: String,
    val speechLang: String
)

object GuidePrefs {
    private const val PREF_NAME = "guide_ai_prefs"
    private const val KEY_CHARACTER = "selected_character"
    private const val KEY_LANGUAGE = "selected_language"
    private const val KEY_AUTO_SPEAK = "auto_speak"
    private const val KEY_SERVER_URL = "server_url"

    const val DEFAULT_SERVER_URL =
        "https://ais-pre-76smaozkjb33tiqzgsznt2-296701316429.asia-northeast1.run.app"

    val CHARACTERS = listOf(
        VoiceCharacterInfo(
            id = "aarav",
            name = "Aarav",
            languageLabel = "Hindi & Hinglish · Male",
            description = "Deep, calm male voice with crisp Hindi and English pronunciation.",
            sampleText = "नमस्ते, मैं आरव हूँ। आज मैं आपकी क्या मदद कर सकता हूँ?",
            speechLang = "hi-IN"
        ),
        VoiceCharacterInfo(
            id = "kavya",
            name = "Kavya",
            languageLabel = "Hindi & Hinglish · Female",
            description = "Clear, melodic female voice tuned for natural Hindi rhythm.",
            sampleText = "नमस्ते, मैं काव्या हूँ। स्क्रीन दिखाएं या सवाल पूछें, मैं तुरंत मदद करूँगी।",
            speechLang = "hi-IN"
        ),
        VoiceCharacterInfo(
            id = "ethan",
            name = "Ethan",
            languageLabel = "English · Male",
            description = "Confident, deep male narrator for clear English guidance.",
            sampleText = "Hello, I am Ethan. Ask anything about your screen and I will guide you.",
            speechLang = "en-US"
        ),
        VoiceCharacterInfo(
            id = "aria",
            name = "Aria",
            languageLabel = "English · Female",
            description = "Smooth, studio-clear female narrator with effortless flow.",
            sampleText = "Hi, I am Aria. Tap the G bubble anytime and I will help you right away.",
            speechLang = "en-US"
        )
    )

    val LANGUAGES = listOf(
        "auto" to "Auto (Any Language)",
        "Hindi" to "Hindi (हिन्दी)",
        "Hinglish" to "Hinglish",
        "English" to "English",
        "Bengali" to "Bengali (বাংলা)",
        "Marathi" to "Marathi (मराठी)",
        "Tamil" to "Tamil (தமிழ்)"
    )

    private fun prefs(context: Context) =
        context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)

    fun getSelectedCharacter(context: Context): String =
        prefs(context).getString(KEY_CHARACTER, "kavya") ?: "kavya"

    fun setSelectedCharacter(context: Context, id: String) {
        prefs(context).edit().putString(KEY_CHARACTER, id).apply()
    }

    fun getLanguage(context: Context): String =
        prefs(context).getString(KEY_LANGUAGE, "auto") ?: "auto"

    fun setLanguage(context: Context, lang: String) {
        prefs(context).edit().putString(KEY_LANGUAGE, lang).apply()
    }

    fun isAutoSpeak(context: Context): Boolean =
        prefs(context).getBoolean(KEY_AUTO_SPEAK, true)

    fun setAutoSpeak(context: Context, enabled: Boolean) {
        prefs(context).edit().putBoolean(KEY_AUTO_SPEAK, enabled).apply()
    }

    fun getServerUrl(context: Context): String =
        prefs(context).getString(KEY_SERVER_URL, DEFAULT_SERVER_URL) ?: DEFAULT_SERVER_URL

    fun setServerUrl(context: Context, url: String) {
        val cleaned = url.trim().trimEnd('/')
        if (cleaned.startsWith("https://")) {
            prefs(context).edit().putString(KEY_SERVER_URL, cleaned).apply()
        }
    }

    fun getCharacterInfo(id: String): VoiceCharacterInfo =
        CHARACTERS.firstOrNull { it.id == id } ?: CHARACTERS[1]
}
