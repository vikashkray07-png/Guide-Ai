package com.guideai.app

import android.Manifest
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Base64
import android.util.DisplayMetrics
import android.view.Gravity
import android.view.KeyEvent
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.EditText
import android.widget.ImageButton
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import java.io.ByteArrayOutputStream
import kotlin.math.hypot

class GuideOverlayService : Service() {

    companion object {
        const val ACTION_START = "com.guideai.app.ACTION_START"
        const val ACTION_OPEN_OVERLAY = "com.guideai.app.ACTION_OPEN_OVERLAY"
        const val ACTION_STOP = "com.guideai.app.ACTION_STOP"
        const val EXTRA_RESULT_CODE = "result_code"
        const val EXTRA_RESULT_DATA = "result_data"
        private const val CHANNEL_ID = "guide_ai_overlay_channel"
        private const val NOTIF_ID = 1042

        @Volatile
        var isRunning: Boolean = false
            private set
    }

    private lateinit var windowManager: WindowManager
    private lateinit var apiClient: GuideApiClient
    private val mainHandler = Handler(Looper.getMainLooper())

    private var bubbleView: View? = null
    private var bubbleParams: WindowManager.LayoutParams? = null
    private var overlayView: View? = null

    private var mediaProjection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null
    private var screenWidth = 720
    private var screenHeight = 1280
    private var screenDensity = 320

    private var speechRecognizer: SpeechRecognizer? = null
    private var isListening = false
    private val history = mutableListOf<Pair<String, String>>()
    private val sessionEntries = mutableListOf<Pair<String, String>>()

    private fun cleanDisplayText(raw: String): String {
        return raw
            .replace(Regex("```[\\s\\S]*?```")) { match ->
                match.value.replace(Regex("```[a-zA-Z]*\\n?"), "").replace("```", "")
            }
            .replace(Regex("\\*\\*([^*]+)\\*\\*"), "$1")
            .replace(Regex("\\*([^*]+)\\*"), "$1")
            .replace(Regex("__([^_]+)__"), "$1")
            .replace(Regex("`([^`]+)`"), "$1")
            .replace(Regex("(?m)^#{1,6}\\s+"), "")
            .replace(Regex("(?m)^\\s*\\*\\s+"), "- ")
    }

    private fun shouldInspectScreen(prompt: String): Boolean {
        val pattern = Regex(
            "(?i)\\b(screen|page|this|here|above|below|visible|shown|solve|error|form|image|photo|screenshot|read|help me here|what is on)\\b|स्क्रीन|इसपे|इसमें|यहाँ|दिखा|पढ़|हल|सवाल|isme|ispe|ye kya|yaha|dikha|padh"
        )
        return pattern.containsMatchIn(prompt)
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        isRunning = true
        windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        apiClient = GuideApiClient(this)
        createNotificationChannel()
        initDisplayMetrics()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopCompletely()
                return START_NOT_STICKY
            }
            ACTION_OPEN_OVERLAY -> {
                showOverlay()
                return START_STICKY
            }
        }

        val resultCode = intent?.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED)
            ?: Activity.RESULT_CANCELED
        val resultData: Intent? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent?.getParcelableExtra(EXTRA_RESULT_DATA, Intent::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent?.getParcelableExtra(EXTRA_RESULT_DATA)
        }

        val hasProjectionGrant = resultCode == Activity.RESULT_OK && resultData != null
        val notif = buildNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            val fgsType = if (hasProjectionGrant || mediaProjection != null) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
            } else {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            }
            startForeground(NOTIF_ID, notif, fgsType)
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIF_ID,
                notif,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
            )
        } else {
            startForeground(NOTIF_ID, notif)
        }

        if (hasProjectionGrant && mediaProjection == null && resultData != null) {
            setupMediaProjection(resultCode, resultData)
        }

        if (bubbleView == null && overlayView == null) {
            showBubble()
        }

        return START_STICKY
    }

    private fun initDisplayMetrics() {
        val metrics = DisplayMetrics()
        @Suppress("DEPRECATION")
        windowManager.defaultDisplay.getRealMetrics(metrics)
        screenDensity = metrics.densityDpi
        val scale = if (metrics.widthPixels > 1080) 1080f / metrics.widthPixels else 1f
        screenWidth = (metrics.widthPixels * scale).toInt().coerceAtLeast(360)
        screenHeight = (metrics.heightPixels * scale).toInt().coerceAtLeast(640)
    }

    private fun setupMediaProjection(resultCode: Int, data: Intent) {
        try {
            val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
            val projection = mgr.getMediaProjection(resultCode, data) ?: return
            projection.registerCallback(object : MediaProjection.Callback() {
                override fun onStop() {
                    mainHandler.post { cleanupProjection() }
                }
            }, mainHandler)

            val reader = ImageReader.newInstance(
                screenWidth,
                screenHeight,
                PixelFormat.RGBA_8888,
                2
            )
            val display = projection.createVirtualDisplay(
                "GuideAIScreenCapture",
                screenWidth,
                screenHeight,
                screenDensity,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                reader.surface,
                null,
                mainHandler
            )

            mediaProjection = projection
            imageReader = reader
            virtualDisplay = display
        } catch (_: Exception) {
            cleanupProjection()
        }
    }

    private fun cleanupProjection() {
        try {
            virtualDisplay?.release()
        } catch (_: Exception) {
        }
        virtualDisplay = null
        try {
            imageReader?.close()
        } catch (_: Exception) {
        }
        imageReader = null
        try {
            mediaProjection?.stop()
        } catch (_: Exception) {
        }
        mediaProjection = null
    }

    private fun captureScreenBase64(): String? {
        val reader = imageReader ?: return null
        val image = try {
            reader.acquireLatestImage()
        } catch (_: Exception) {
            null
        } ?: return null

        return try {
            val planes = image.planes
            val buffer = planes[0].buffer
            val pixelStride = planes[0].pixelStride
            val rowStride = planes[0].rowStride
            val rowPadding = rowStride - pixelStride * screenWidth

            val bitmap = Bitmap.createBitmap(
                screenWidth + rowPadding / pixelStride,
                screenHeight,
                Bitmap.Config.ARGB_8888
            )
            bitmap.copyPixelsFromBuffer(buffer)
            val cropped = Bitmap.createBitmap(bitmap, 0, 0, screenWidth, screenHeight)
            if (cropped != bitmap) {
                bitmap.recycle()
            }

            val out = ByteArrayOutputStream()
            cropped.compress(Bitmap.CompressFormat.JPEG, 78, out)
            cropped.recycle()
            Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
        } catch (_: Exception) {
            null
        } finally {
            image.close()
        }
    }

    private fun showBubble() {
        removeOverlay()
        if (bubbleView != null) return

        val view = LayoutInflater.from(this).inflate(R.layout.overlay_bubble, null)
        val density = resources.displayMetrics.density
        val defaultX = resources.displayMetrics.widthPixels - (72 * density).toInt()
        val defaultY = (resources.displayMetrics.heightPixels * 0.25f).toInt()

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = defaultX
            y = defaultY
        }

        val bubbleBtn = view.findViewById<View>(R.id.bubbleButton)
        var initialX = 0
        var initialY = 0
        var touchX = 0f
        var touchY = 0f
        var moved = false

        bubbleBtn.setOnTouchListener { _, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    initialX = params.x
                    initialY = params.y
                    touchX = event.rawX
                    touchY = event.rawY
                    moved = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = (event.rawX - touchX).toInt()
                    val dy = (event.rawY - touchY).toInt()
                    if (hypot(dx.toDouble(), dy.toDouble()) > 10) {
                        moved = true
                    }
                    params.x = initialX + dx
                    params.y = initialY + dy
                    try {
                        windowManager.updateViewLayout(view, params)
                    } catch (_: Exception) {
                    }
                    true
                }
                MotionEvent.ACTION_UP -> {
                    if (!moved) {
                        showOverlay()
                    }
                    true
                }
                else -> false
            }
        }

        bubbleView = view
        bubbleParams = params
        windowManager.addView(view, params)
    }

    private fun removeBubble() {
        bubbleView?.let {
            try {
                windowManager.removeView(it)
            } catch (_: Exception) {
            }
        }
        bubbleView = null
    }

    private fun showOverlay() {
        removeBubble()
        if (overlayView != null) return

        val view = LayoutInflater.from(this).inflate(R.layout.overlay_panel, null)
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.BOTTOM
            softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
        }

        val txtResponse = view.findViewById<TextView>(R.id.txtResponse)
        val scroll = view.findViewById<ScrollView>(R.id.responseScroll)
        val edtQuestion = view.findViewById<EditText>(R.id.edtQuestion)
        val btnOff = view.findViewById<Button>(R.id.btnOff)
        val btnMic = view.findViewById<ImageButton>(R.id.btnMic)
        val btnSend = view.findViewById<ImageButton>(R.id.btnSend)
        val btnAskScreen = view.findViewById<Button>(R.id.btnAskScreen)
        val btnCancel = view.findViewById<Button>(R.id.btnCancel)

        fun renderConversation(statusLine: String? = null) {
            if (sessionEntries.isEmpty() && statusLine == null) {
                txtResponse.text = "➤ Hello I'm GUIDE AI Your screen and assist helper"
            } else {
                val sb = StringBuilder()
                for ((role, text) in sessionEntries) {
                    if (sb.isNotEmpty()) sb.append("\n\n")
                    if (role == "user") {
                        sb.append("You: ").append(cleanDisplayText(text))
                    } else {
                        sb.append("➤ ").append(cleanDisplayText(text))
                    }
                }
                if (!statusLine.isNullOrBlank()) {
                    if (sb.isNotEmpty()) sb.append("\n\n")
                    sb.append(statusLine)
                }
                txtResponse.text = sb.toString()
            }
            scroll.post { scroll.fullScroll(View.FOCUS_DOWN) }
        }

        fun resetSession() {
            stopListening()
            apiClient.cancelActiveRequest()
            apiClient.stopSpeech()
            history.clear()
            sessionEntries.clear()
        }

        fun sendPrompt(prompt: String, mode: String) {
            val trimmed = prompt.trim()
            if (trimmed.isEmpty()) return

            val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
            imm.hideSoftInputFromWindow(edtQuestion.windowToken, 0)

            apiClient.cancelActiveRequest()
            apiClient.stopSpeech()

            sessionEntries.add("user" to trimmed)
            val answerIndex = sessionEntries.size
            sessionEntries.add("assistant" to "Thinking...")
            renderConversation()

            val isScreenMode = mode == "screen-inspect" || shouldInspectScreen(trimmed)
            val needsCapture = isScreenMode && mediaProjection != null && imageReader != null
            if (needsCapture && overlayView != null) {
                view.visibility = View.INVISIBLE
                mainHandler.postDelayed({
                    val firstShot = captureScreenBase64()
                    if (firstShot != null) {
                        view.visibility = View.VISIBLE
                        executeAsk(trimmed, "screen-inspect", firstShot) { text ->
                            sessionEntries[answerIndex] = "assistant" to text
                            renderConversation()
                        }
                    } else {
                        mainHandler.postDelayed({
                            val retryShot = captureScreenBase64()
                            view.visibility = View.VISIBLE
                            executeAsk(trimmed, "screen-inspect", retryShot) { text ->
                                sessionEntries[answerIndex] = "assistant" to text
                                renderConversation()
                            }
                        }, 120)
                    }
                }, 140)
            } else {
                executeAsk(trimmed, if (isScreenMode) "screen-inspect" else "chat", null) { text ->
                    sessionEntries[answerIndex] = "assistant" to text
                    renderConversation()
                }
            }
        }

        btnOff.setOnClickListener {
            stopCompletely()
        }

        btnCancel.setOnClickListener {
            resetSession()
            showBubble()
        }

        btnAskScreen.setOnClickListener {
            val lang = GuidePrefs.getLanguage(this)
            val prompt = when (lang) {
                "Hindi" -> "इस स्क्रीन पर क्या है बताओ और यहाँ जो भी काम या सवाल अटका है उसे पूरा करने के लिए सही कदम बताओ।"
                "Hinglish" -> "Is screen ke baare me batao aur jo kaam ya sawal fasa hai use pura karne ke liye step-by-step madad karo."
                else -> "Tell me what is on this screen and guide me step-by-step to complete any task or issue shown here."
            }
            sendPrompt(prompt, "screen-inspect")
        }

        btnSend.setOnClickListener {
            val text = edtQuestion.text.toString().trim()
            if (text.isNotEmpty()) {
                edtQuestion.setText("")
                sendPrompt(text, "chat")
            }
        }

        edtQuestion.setOnEditorActionListener { _, actionId, event ->
            val isSend = actionId == EditorInfo.IME_ACTION_SEND ||
                (event != null && event.keyCode == KeyEvent.KEYCODE_ENTER && event.action == KeyEvent.ACTION_DOWN)
            if (isSend) {
                val text = edtQuestion.text.toString().trim()
                if (text.isNotEmpty()) {
                    edtQuestion.setText("")
                    sendPrompt(text, "chat")
                }
                true
            } else {
                false
            }
        }

        btnMic.setOnClickListener {
            if (isListening) {
                stopListening()
                renderConversation()
            } else {
                startVoiceInput(
                    onPartial = { partial -> renderConversation("🎙 $partial") },
                    onFinal = { finalText ->
                        edtQuestion.setText("")
                        sendPrompt(finalText, "chat")
                    },
                    onErr = { err -> renderConversation("➤ $err") }
                )
            }
        }

        overlayView = view
        windowManager.addView(view, params)
    }

    private fun executeAsk(
        prompt: String,
        mode: String,
        screenBase64: String?,
        updateUi: (String) -> Unit
    ) {
        val charId = GuidePrefs.getSelectedCharacter(this)
        apiClient.streamAsk(
            message = prompt,
            history = history.toList(),
            screenBase64 = screenBase64,
            mode = mode,
            onDelta = { partial -> updateUi(cleanDisplayText(partial)) },
            onComplete = { finalAnswer ->
                val cleaned = cleanDisplayText(finalAnswer)
                if (cleaned.isNotBlank()) {
                    history.add("user" to prompt)
                    history.add("assistant" to cleaned)
                    while (history.size > 12) {
                        history.removeAt(0)
                    }
                    updateUi(cleaned)
                    if (GuidePrefs.isAutoSpeak(this)) {
                        apiClient.speakText(cleaned, charId)
                    }
                }
            },
            onError = { err -> updateUi(err) }
        )
    }

    private fun startVoiceInput(
        onPartial: (String) -> Unit,
        onFinal: (String) -> Unit,
        onErr: (String) -> Unit
    ) {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) {
            onErr("Please allow Microphone permission in Guide AI.")
            return
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            onErr("Voice recognition service is unavailable on this device.")
            return
        }

        stopListening()
        val recognizer = SpeechRecognizer.createSpeechRecognizer(this)
        speechRecognizer = recognizer

        val charInfo = GuidePrefs.getCharacterInfo(GuidePrefs.getSelectedCharacter(this))
        val lang = when (GuidePrefs.getLanguage(this)) {
            "Hindi", "Hinglish" -> "hi-IN"
            "English" -> "en-US"
            else -> charInfo.speechLang
        }

        recognizer.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) {
                isListening = true
                onPartial("Listening...")
            }

            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {
                isListening = false
            }

            override fun onError(error: Int) {
                isListening = false
                when (error) {
                    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS ->
                        onErr("Please allow Microphone permission in Guide AI.")
                    SpeechRecognizer.ERROR_NO_MATCH -> {}
                    else -> onErr("Could not hear clearly. Try again.")
                }
            }

            override fun onResults(results: Bundle?) {
                isListening = false
                val list = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                val spoken = list?.firstOrNull()?.trim().orEmpty()
                if (spoken.isNotEmpty()) {
                    onFinal(spoken)
                }
            }

            override fun onPartialResults(partialResults: Bundle?) {
                val list = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                val spoken = list?.firstOrNull()?.trim().orEmpty()
                if (spoken.isNotEmpty()) {
                    onPartial(spoken)
                }
            }

            override fun onEvent(eventType: Int, params: Bundle?) {}
        })

        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        }
        recognizer.startListening(intent)
    }

    private fun stopListening() {
        isListening = false
        try {
            speechRecognizer?.stopListening()
            speechRecognizer?.destroy()
        } catch (_: Exception) {
        }
        speechRecognizer = null
    }

    private fun removeOverlay() {
        overlayView?.let {
            try {
                windowManager.removeView(it)
            } catch (_: Exception) {
            }
        }
        overlayView = null
    }

    private fun stopCompletely() {
        isRunning = false
        stopListening()
        apiClient.cancelActiveRequest()
        apiClient.stopSpeech()
        history.clear()
        sessionEntries.clear()
        removeOverlay()
        removeBubble()
        cleanupProjection()
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        isRunning = false
        stopListening()
        removeOverlay()
        removeBubble()
        cleanupProjection()
        apiClient.release()
        super.onDestroy()
    }

    private fun createNotificationChannel() {
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Guide AI Overlay",
            NotificationManager.IMPORTANCE_LOW
        )
        val mgr = getSystemService(NotificationManager::class.java)
        mgr.createNotificationChannel(channel)
    }

    private fun buildNotification(): Notification {
        val openIntent = Intent(this, MainActivity::class.java)
        val openPending = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_IMMUTABLE
        )

        val stopIntent = Intent(this, GuideOverlayService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPending = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("Guide AI is active")
            .setContentText("Tap the floating G bubble anytime")
            .setSmallIcon(R.drawable.ic_guide_launcher)
            .setContentIntent(openPending)
            .addAction(0, "OFF", stopPending)
            .setOngoing(true)
            .build()
    }
}
