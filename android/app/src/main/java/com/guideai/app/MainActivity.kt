package com.guideai.app

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.widget.AdapterView
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.Spinner
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {

    private lateinit var apiClient: GuideApiClient
    private lateinit var btnMasterToggle: Button
    private lateinit var btnLaunchPrimary: Button
    private lateinit var btnAutoSpeak: Button
    private lateinit var spinnerLanguage: Spinner
    private lateinit var edtServerUrl: EditText
    private lateinit var btnSaveUrl: Button
    private lateinit var charactersContainer: LinearLayout

    private var pendingActivation = false

    private val overlayPermLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) {
            if (Settings.canDrawOverlays(this)) {
                continueActivationFlow()
            } else {
                pendingActivation = false
                Toast.makeText(
                    this,
                    "Allow 'Display over other apps' to show the floating G bubble.",
                    Toast.LENGTH_LONG
                ).show()
            }
        }

    private val runtimePermsLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
            continueWithScreenCapture()
        }

    private val screenCaptureLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            pendingActivation = false
            startGuideService(result.resultCode, result.data)
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        apiClient = GuideApiClient(this)

        btnMasterToggle = findViewById(R.id.btnMasterToggle)
        btnLaunchPrimary = findViewById(R.id.btnLaunchPrimary)
        btnAutoSpeak = findViewById(R.id.btnAutoSpeak)
        spinnerLanguage = findViewById(R.id.spinnerLanguage)
        edtServerUrl = findViewById(R.id.edtServerUrl)
        btnSaveUrl = findViewById(R.id.btnSaveUrl)
        charactersContainer = findViewById(R.id.charactersContainer)

        setupLanguageSpinner()
        setupAutoSpeakButton()
        setupServerUrl()
        renderCharacters()

        btnMasterToggle.setOnClickListener {
            if (GuideOverlayService.isRunning) {
                stopGuideService()
            } else {
                beginActivationFlow()
            }
        }

        btnLaunchPrimary.setOnClickListener {
            if (GuideOverlayService.isRunning) {
                val intent = Intent(this, GuideOverlayService::class.java).apply {
                    action = GuideOverlayService.ACTION_OPEN_OVERLAY
                }
                startService(intent)
            } else {
                beginActivationFlow()
            }
        }
    }

    override fun onResume() {
        super.onResume()
        refreshRunningButtons()
    }

    override fun onDestroy() {
        apiClient.release()
        super.onDestroy()
    }

    private fun refreshRunningButtons() {
        if (GuideOverlayService.isRunning) {
            btnMasterToggle.text = "OFF"
            btnMasterToggle.setBackgroundResource(R.drawable.btn_red)
            btnMasterToggle.setTextColor(Color.WHITE)
            btnLaunchPrimary.text = "OPEN GUIDE AI OVERLAY"
        } else {
            btnMasterToggle.text = "TURN ON"
            btnMasterToggle.setBackgroundResource(R.drawable.btn_gold)
            btnMasterToggle.setTextColor(Color.parseColor("#111827"))
            btnLaunchPrimary.text = "LAUNCH GUIDE AI"
        }
    }

    private fun beginActivationFlow() {
        pendingActivation = true
        if (!Settings.canDrawOverlays(this)) {
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:$packageName")
            )
            overlayPermLauncher.launch(intent)
            return
        }
        continueActivationFlow()
    }

    private fun continueActivationFlow() {
        if (!pendingActivation) return

        val needed = mutableListOf<String>()
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) {
            needed.add(Manifest.permission.RECORD_AUDIO)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS)
        }

        if (needed.isNotEmpty()) {
            runtimePermsLauncher.launch(needed.toTypedArray())
        } else {
            continueWithScreenCapture()
        }
    }

    private fun continueWithScreenCapture() {
        val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        screenCaptureLauncher.launch(mgr.createScreenCaptureIntent())
    }

    private fun startGuideService(resultCode: Int, data: Intent?) {
        val intent = Intent(this, GuideOverlayService::class.java).apply {
            action = GuideOverlayService.ACTION_START
            putExtra(GuideOverlayService.EXTRA_RESULT_CODE, resultCode)
            if (data != null) {
                putExtra(GuideOverlayService.EXTRA_RESULT_DATA, data)
            }
        }
        ContextCompat.startForegroundService(this, intent)
        btnMasterToggle.postDelayed({ refreshRunningButtons() }, 250)
    }

    private fun stopGuideService() {
        val intent = Intent(this, GuideOverlayService::class.java).apply {
            action = GuideOverlayService.ACTION_STOP
        }
        startService(intent)
        btnMasterToggle.postDelayed({ refreshRunningButtons() }, 200)
    }

    private fun setupLanguageSpinner() {
        val labels = GuidePrefs.LANGUAGES.map { it.second }
        val adapter = ArrayAdapter(this, android.R.layout.simple_spinner_item, labels).apply {
            setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item)
        }
        spinnerLanguage.adapter = adapter

        val current = GuidePrefs.getLanguage(this)
        val idx = GuidePrefs.LANGUAGES.indexOfFirst { it.first == current }.coerceAtLeast(0)
        spinnerLanguage.setSelection(idx)

        spinnerLanguage.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
            override fun onItemSelected(
                parent: AdapterView<*>?,
                view: View?,
                position: Int,
                id: Long
            ) {
                (view as? TextView)?.setTextColor(Color.WHITE)
                GuidePrefs.setLanguage(this@MainActivity, GuidePrefs.LANGUAGES[position].first)
            }

            override fun onNothingSelected(parent: AdapterView<*>?) {}
        }
    }

    private fun setupAutoSpeakButton() {
        fun updateLabel() {
            val enabled = GuidePrefs.isAutoSpeak(this)
            btnAutoSpeak.text = if (enabled) "Voice: ON" else "Voice: OFF"
            btnAutoSpeak.setTextColor(
                if (enabled) Color.parseColor("#F4B94B") else Color.parseColor("#CBD5E1")
            )
        }
        updateLabel()
        btnAutoSpeak.setOnClickListener {
            val next = !GuidePrefs.isAutoSpeak(this)
            GuidePrefs.setAutoSpeak(this, next)
            updateLabel()
        }
    }

    private fun setupServerUrl() {
        edtServerUrl.setText(GuidePrefs.getServerUrl(this))
        btnSaveUrl.setOnClickListener {
            val entered = edtServerUrl.text.toString().trim()
            if (entered.startsWith("https://")) {
                GuidePrefs.setServerUrl(this, entered)
                Toast.makeText(this, "Server URL saved", Toast.LENGTH_SHORT).show()
            } else {
                Toast.makeText(this, "Please enter a valid https:// URL", Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun renderCharacters() {
        charactersContainer.removeAllViews()
        val selectedId = GuidePrefs.getSelectedCharacter(this)
        val density = resources.displayMetrics.density
        val pad = (14 * density).toInt()
        val marginBottom = (12 * density).toInt()

        for (char in GuidePrefs.CHARACTERS) {
            val isSelected = char.id == selectedId
            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(pad, pad, pad, pad)
                setBackgroundResource(if (isSelected) R.drawable.card_selected_bg else R.drawable.card_bg)
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    bottomMargin = marginBottom
                }
            }

            val title = TextView(this).apply {
                text = char.name
                setTextColor(Color.WHITE)
                textSize = 16f
                setTypeface(null, android.graphics.Typeface.BOLD)
            }

            val subtitle = TextView(this).apply {
                text = char.languageLabel
                setTextColor(Color.parseColor("#94A3B8"))
                textSize = 12f
            }

            val desc = TextView(this).apply {
                text = char.description
                setTextColor(Color.parseColor("#CBD5E1"))
                textSize = 12f
                setPadding(0, (6 * density).toInt(), 0, (10 * density).toInt())
            }

            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }

            val btnSelect = Button(this).apply {
                text = if (isSelected) "SELECTED" else "SELECT"
                textSize = 12f
                setTypeface(null, android.graphics.Typeface.BOLD)
                setBackgroundResource(if (isSelected) R.drawable.btn_gold else R.drawable.btn_slate)
                setTextColor(if (isSelected) Color.parseColor("#111827") else Color.WHITE)
                layoutParams = LinearLayout.LayoutParams(
                    0,
                    (40 * density).toInt(),
                    1f
                ).apply {
                    marginEnd = (8 * density).toInt()
                }
                setOnClickListener {
                    GuidePrefs.setSelectedCharacter(this@MainActivity, char.id)
                    renderCharacters()
                }
            }

            val btnTest = Button(this).apply {
                text = "TEST"
                textSize = 12f
                setTypeface(null, android.graphics.Typeface.BOLD)
                setBackgroundResource(R.drawable.btn_slate)
                setTextColor(Color.parseColor("#F4B94B"))
                layoutParams = LinearLayout.LayoutParams(
                    (96 * density).toInt(),
                    (40 * density).toInt()
                )
                setOnClickListener {
                    apiClient.speakText(char.sampleText, char.id)
                }
            }

            row.addView(btnSelect)
            row.addView(btnTest)
            card.addView(title)
            card.addView(subtitle)
            card.addView(desc)
            card.addView(row)
            charactersContainer.addView(card)
        }
    }
}
