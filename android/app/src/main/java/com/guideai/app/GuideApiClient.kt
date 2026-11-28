package com.guideai.app

import android.content.Context
import android.media.MediaPlayer
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import java.util.concurrent.Executors

class GuideApiClient(private val context: Context) {

    private val executor = Executors.newCachedThreadPool()
    private val mainHandler = Handler(Looper.getMainLooper())
    private var mediaPlayer: MediaPlayer? = null
    private var localTts: TextToSpeech? = null
    private var localTtsReady = false

    @Volatile
    private var activeConnection: HttpURLConnection? = null

    init {
        localTts = TextToSpeech(context.applicationContext) { status ->
            localTtsReady = status == TextToSpeech.SUCCESS
        }
    }

    fun cancelActiveRequest() {
        try {
            activeConnection?.disconnect()
        } catch (_: Exception) {
        }
        activeConnection = null
    }

    fun stopSpeech() {
        try {
            mediaPlayer?.stop()
            mediaPlayer?.release()
        } catch (_: Exception) {
        }
        mediaPlayer = null

        try {
            localTts?.stop()
        } catch (_: Exception) {
        }
    }

    fun release() {
        cancelActiveRequest()
        stopSpeech()
        try {
            localTts?.shutdown()
        } catch (_: Exception) {
        }
        localTts = null
        executor.shutdownNow()
    }

    fun streamAsk(
        message: String,
        history: List<Pair<String, String>>,
        screenBase64: String?,
        mode: String,
        onDelta: (String) -> Unit,
        onComplete: (String) -> Unit,
        onError: (String) -> Unit
    ) {
        cancelActiveRequest()
        executor.execute {
            var conn: HttpURLConnection? = null
            val accumulated = StringBuilder()
            try {
                val baseUrl = GuidePrefs.getServerUrl(context)
                val url = URL("$baseUrl/api/guide/ask")
                conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 15_000
                    readTimeout = 45_000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                    setRequestProperty("Accept", "text/event-stream")
                }
                activeConnection = conn

                val historyArr = JSONArray()
                for ((role, text) in history.takeLast(8)) {
                    historyArr.put(JSONObject().apply {
                        put("role", role)
                        put("text", text)
                    })
                }

                val payload = JSONObject().apply {
                    put("message", message)
                    put("history", historyArr)
                    put("language", GuidePrefs.getLanguage(context))
                    put("mode", mode)
                    if (!screenBase64.isNullOrBlank()) {
                        put("screenImageBase64", screenBase64)
                        put("screenImageMimeType", "image/jpeg")
                    }
                }

                OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                    writer.write(payload.toString())
                    writer.flush()
                }

                val status = conn.responseCode
                if (status !in 200..299) {
                    val errText = try {
                        conn.errorStream?.bufferedReader()?.readText().orEmpty()
                    } catch (_: Exception) {
                        ""
                    }
                    val parsedMsg = try {
                        JSONObject(errText).optString("error")
                    } catch (_: Exception) {
                        ""
                    }
                    val finalErr = parsedMsg.ifBlank { "Server error ($status)" }
                    mainHandler.post { onError(finalErr) }
                    return@execute
                }

                BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).use { reader ->
                    var line: String?
                    while (reader.readLine().also { line = it } != null) {
                        val trimmed = line?.trim().orEmpty()
                        if (!trimmed.startsWith("data:")) continue
                        val jsonPart = trimmed.removePrefix("data:").trim()
                        if (jsonPart.isEmpty()) continue

                        try {
                            val obj = JSONObject(jsonPart)
                            when (obj.optString("type")) {
                                "delta" -> {
                                    val delta = obj.optString("text", "")
                                    if (delta.isNotEmpty()) {
                                        accumulated.append(delta)
                                        val snapshot = accumulated.toString()
                                        mainHandler.post { onDelta(snapshot) }
                                    }
                                }
                                "error" -> {
                                    val errMsg = obj.optString("error", "Guide AI error")
                                    mainHandler.post { onError(errMsg) }
                                    return@execute
                                }
                            }
                        } catch (_: Exception) {
                        }
                    }
                }

                val finalText = accumulated.toString().trim()
                mainHandler.post { onComplete(finalText) }
            } catch (e: Exception) {
                val msg = e.message ?: "Connection failed"
                mainHandler.post { onError(msg) }
            } finally {
                activeConnection = null
                try {
                    conn?.disconnect()
                } catch (_: Exception) {
                }
            }
        }
    }

    fun speakText(
        text: String,
        characterId: String,
        onDone: (() -> Unit)? = null
    ) {
        if (text.isBlank()) {
            onDone?.invoke()
            return
        }
        stopSpeech()

        executor.execute {
            var conn: HttpURLConnection? = null
            try {
                val baseUrl = GuidePrefs.getServerUrl(context)
                val url = URL("$baseUrl/api/guide/tts")
                conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 15_000
                    readTimeout = 30_000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                }

                val payload = JSONObject().apply {
                    put("text", text)
                    put("characterId", characterId)
                }

                OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                    writer.write(payload.toString())
                    writer.flush()
                }

                if (conn.responseCode !in 200..299) {
                    throw IllegalStateException("TTS failed ${conn.responseCode}")
                }

                val respStr = conn.inputStream.bufferedReader().readText()
                val audioB64 = JSONObject(respStr).optString("audioBase64", "")
                if (audioB64.isBlank()) {
                    throw IllegalStateException("Empty audio")
                }

                val wavBytes = Base64.decode(audioB64, Base64.DEFAULT)
                val tempFile = File.createTempFile("guide_tts_", ".wav", context.cacheDir)
                tempFile.writeBytes(wavBytes)

                mainHandler.post {
                    try {
                        val player = MediaPlayer()
                        mediaPlayer = player
                        player.setDataSource(tempFile.absolutePath)
                        player.setOnCompletionListener {
                            it.release()
                            mediaPlayer = null
                            tempFile.delete()
                            onDone?.invoke()
                        }
                        player.setOnErrorListener { mp, _, _ ->
                            mp.release()
                            mediaPlayer = null
                            tempFile.delete()
                            onDone?.invoke()
                            true
                        }
                        player.prepare()
                        player.start()
                    } catch (_: Exception) {
                        tempFile.delete()
                        playFallbackTts(text, characterId, onDone)
                    }
                }
            } catch (_: Exception) {
                mainHandler.post {
                    playFallbackTts(text, characterId, onDone)
                }
            } finally {
                try {
                    conn?.disconnect()
                } catch (_: Exception) {
                }
            }
        }
    }

    private fun playFallbackTts(
        text: String,
        characterId: String,
        onDone: (() -> Unit)?
    ) {
        val tts = localTts
        if (!localTtsReady || tts == null) {
            onDone?.invoke()
            return
        }
        val locale = if (characterId == "aarav" || characterId == "kavya") {
            Locale("hi", "IN")
        } else {
            Locale.US
        }
        tts.language = locale
        tts.setPitch(
            when (characterId) {
                "aarav" -> 0.88f
                "kavya" -> 1.12f
                "ethan" -> 0.92f
                else -> 1.08f
            }
        )
        tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "guide_tts")
        onDone?.invoke()
    }
}
