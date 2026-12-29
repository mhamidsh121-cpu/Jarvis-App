package com.jarvis.assistant

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import kotlin.math.abs

/**
 * J.A.R.V.I.S. True Android Home Screen Floating Overlay Service
 *
 * Works PROPERLY ON THE ANDROID HOME SCREEN AND OVER ALL APPS even when the
 * main J.A.R.V.I.S. app is minimized or in the background:
 * - Uses authorized SYSTEM_ALERT_WINDOW (TYPE_APPLICATION_OVERLAY on Android 8+).
 * - Smart tap-vs-drag circular Jarvis orb with automatic snap-to-screen-edge.
 * - Expandable futuristic mini panel with REAL built-in SpeechRecognizer mic
 *   listening directly from the Home Screen (no need to re-open the main app!).
 * - Executes voice commands directly on the Home Screen via JarvisAccessibilityService
 *   & Android Intents (WhatsApp, YouTube, Instagram, Chrome, Back, Home, Scroll,
 *   Minimize, Close, Emergency Stop) AND broadcasts complex queries back to MainActivity.
 */
class JarvisFloatingPanelService : Service() {

    companion object {
        const val ACTION_START = "com.jarvis.assistant.FLOATING_START"
        const val ACTION_STOP = "com.jarvis.assistant.FLOATING_STOP"
        const val ACTION_MINIMIZE = "com.jarvis.assistant.FLOATING_MINIMIZE"
        const val ACTION_EXPAND = "com.jarvis.assistant.FLOATING_EXPAND"
        const val ACTION_UPDATE = "com.jarvis.assistant.FLOATING_UPDATE"
        const val ACTION_HOME_VOICE_COMMAND = "com.jarvis.assistant.HOME_VOICE_COMMAND"

        private const val CHANNEL_ID = "jarvis_floating_panel_channel"
        private const val NOTIFICATION_ID = 4092

        @Volatile
        var isRunning: Boolean = false

        @Volatile
        var isMinimized: Boolean = false

        @Volatile
        var keepActiveOnMinimize: Boolean = true

        @Volatile
        var isMicMuted: Boolean = false

        @Volatile
        var isListeningOnHome: Boolean = false

        @Volatile
        var lastStatusText: String = "Home Screen Mode · Ready"

        @Volatile
        var lastCommandText: String = "Tap Listen to speak on Home Screen"

        @Volatile
        var lastAppText: String = "Home Screen"

        @Volatile
        private var activeService: JarvisFloatingPanelService? = null

        fun updateCurrentApp(appLabel: String) {
            lastAppText = appLabel
            activeService?.refreshLabels()
        }

        fun updateLiveState(status: String, command: String) {
            lastStatusText = status
            lastCommandText = command
            activeService?.refreshLabels()
        }
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private var windowManager: WindowManager? = null
    private var rootView: View? = null
    private var layoutParams: WindowManager.LayoutParams? = null
    private var speechRecognizer: SpeechRecognizer? = null

    private var orbView: TextView? = null
    private var panelContainer: LinearLayout? = null
    private var statusTextView: TextView? = null
    private var commandTextView: TextView? = null
    private var appTextView: TextView? = null
    private var listenBtn: Button? = null
    private var muteBtn: Button? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        activeService = this
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                keepActiveOnMinimize = false
                stopHomeListening()
                stopFloatingOverlay()
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_MINIMIZE -> {
                isMinimized = true
                applyExpandCollapse()
                return START_STICKY
            }
            ACTION_EXPAND -> {
                isMinimized = false
                applyExpandCollapse()
                return START_STICKY
            }
            ACTION_UPDATE -> {
                intent.getStringExtra("status")?.let { lastStatusText = it }
                intent.getStringExtra("command")?.let { lastCommandText = it }
                intent.getStringExtra("app")?.let { lastAppText = it }
                refreshLabels()
                return START_STICKY
            }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            isRunning = false
            stopSelf()
            return START_NOT_STICKY
        }

        keepActiveOnMinimize = true
        startForeground(NOTIFICATION_ID, buildNotification())
        if (rootView == null) {
            attachFloatingOverlay()
        }
        isRunning = true
        return START_STICKY
    }

    private fun attachFloatingOverlay() {
        val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        windowManager = wm

        val overlayType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        // FLAG_NOT_FOCUSABLE keeps Home Screen & underlying apps fully touchable!
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = 24
            y = 240
        }
        layoutParams = params

        val wrapper = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }

        // 1. Minimized Draggable Circular Jarvis Orb (snaps to screen edge, tap to expand)
        val orb = TextView(this).apply {
            text = "J"
            textSize = 21f
            setTextColor(Color.parseColor("#E0F7FF"))
            gravity = Gravity.CENTER
            width = dp(58)
            height = dp(58)
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor("#F0081626"))
                setStroke(dp(2), Color.parseColor("#22D3EE"))
            }
        }
        orbView = orb

        // 2. Expanded Interactive Home Screen Mini Panel
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(12), dp(14), dp(12))
            minimumWidth = dp(272)
            background = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = dp(20).toFloat()
                setColor(Color.parseColor("#F2071321"))
                setStroke(dp(1), Color.parseColor("#38BDF8"))
            }
        }
        panelContainer = panel

        val titleRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val title = TextView(this).apply {
            text = "J.A.R.V.I.S. · HOME SCREEN"
            textSize = 11f
            setTextColor(Color.parseColor("#67E8F9"))
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        val minBtn = Button(this).apply {
            text = "—"
            textSize = 13f
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.TRANSPARENT)
            setOnClickListener {
                isMinimized = true
                applyExpandCollapse()
            }
        }
        val closeBtn = Button(this).apply {
            text = "✕"
            textSize = 13f
            setTextColor(Color.parseColor("#FDA4AF"))
            setBackgroundColor(Color.TRANSPARENT)
            setOnClickListener {
                keepActiveOnMinimize = false
                stopHomeListening()
                stopFloatingOverlay()
                stopSelf()
            }
        }
        titleRow.addView(title)
        titleRow.addView(minBtn)
        titleRow.addView(closeBtn)

        val statusTv = TextView(this).apply {
            text = lastStatusText
            textSize = 12f
            setTextColor(Color.parseColor("#BAE6FD"))
        }
        statusTextView = statusTv

        val cmdTv = TextView(this).apply {
            text = lastCommandText
            textSize = 13f
            setTextColor(Color.WHITE)
            setPadding(0, dp(4), 0, dp(4))
        }
        commandTextView = cmdTv

        val appTv = TextView(this).apply {
            text = "Active App: $lastAppText"
            textSize = 11f
            setTextColor(Color.parseColor("#94A3B8"))
        }
        appTextView = appTv

        // Interactive Home Screen Controls (Work WITHOUT opening the main app!)
        val actionRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(10), 0, 0)
        }

        val lBtn = Button(this).apply {
            text = "🎤 Listen"
            textSize = 11f
            setTextColor(Color.parseColor("#04121E"))
            background = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat()
                setColor(Color.parseColor("#22D3EE"))
            }
            layoutParams = LinearLayout.LayoutParams(0, dp(38), 1.4f).apply {
                marginEnd = dp(6)
            }
            setOnClickListener {
                if (isListeningOnHome) {
                    stopHomeListening()
                } else {
                    startHomeVoiceListening()
                }
            }
        }
        listenBtn = lBtn

        val mBtn = Button(this).apply {
            text = if (isMicMuted) "Muted" else "Mute"
            textSize = 11f
            setTextColor(Color.WHITE)
            background = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat()
                setColor(Color.parseColor("#1E293B"))
            }
            layoutParams = LinearLayout.LayoutParams(0, dp(38), 0.9f).apply {
                marginEnd = dp(6)
            }
            setOnClickListener {
                isMicMuted = !isMicMuted
                if (isMicMuted) stopHomeListening()
                refreshLabels()
            }
        }
        muteBtn = mBtn

        val stopBtn = Button(this).apply {
            text = "Stop"
            textSize = 11f
            setTextColor(Color.WHITE)
            background = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat()
                setColor(Color.parseColor("#E11D48"))
            }
            layoutParams = LinearLayout.LayoutParams(0, dp(38), 0.8f)
            setOnClickListener {
                stopHomeListening()
                isMicMuted = true
                lastStatusText = "Emergency Stop Active"
                lastCommandText = "All tasks halted."
                refreshLabels()
            }
        }

        actionRow.addView(lBtn)
        actionRow.addView(mBtn)
        actionRow.addView(stopBtn)

        val openAppBtn = Button(this).apply {
            text = "Open Full J.A.R.V.I.S."
            textSize = 11f
            setTextColor(Color.parseColor("#67E8F9"))
            setBackgroundColor(Color.TRANSPARENT)
            setOnClickListener {
                val launch = packageManager.getLaunchIntentForPackage(packageName)
                launch?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                if (launch != null) startActivity(launch)
            }
        }

        panel.addView(titleRow)
        panel.addView(statusTv)
        panel.addView(cmdTv)
        panel.addView(appTv)
        panel.addView(actionRow)
        panel.addView(openAppBtn)

        wrapper.addView(orb)
        wrapper.addView(panel)

        // Smart Drag vs. Tap Touch Listener (snaps orb cleanly to left/right edge on release!)
        var initialX = 0
        var initialY = 0
        var initialTouchX = 0f
        var initialTouchY = 0f
        var isDragging = false

        val dragListener = View.OnTouchListener { view, event ->
            val lp = layoutParams ?: return@OnTouchListener false
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    initialX = lp.x
                    initialY = lp.y
                    initialTouchX = event.rawX
                    initialTouchY = event.rawY
                    isDragging = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = (event.rawX - initialTouchX).toInt()
                    val dy = (event.rawY - initialTouchY).toInt()
                    if (abs(dx) > 10 || abs(dy) > 10) {
                        isDragging = true
                        lp.x = initialX + dx
                        lp.y = initialY + dy
                        try {
                            wm.updateViewLayout(wrapper, lp)
                        } catch (_: Exception) {
                        }
                    }
                    true
                }
                MotionEvent.ACTION_UP -> {
                    if (!isDragging && view === orb) {
                        isMinimized = false
                        applyExpandCollapse()
                    } else if (isDragging && isMinimized) {
                        // Snap minimized orb smoothly to nearest screen edge
                        val screenW = resources.displayMetrics.widthPixels
                        lp.x = if (lp.x + dp(29) < screenW / 2) dp(12) else screenW - dp(70)
                        try {
                            wm.updateViewLayout(wrapper, lp)
                        } catch (_: Exception) {
                        }
                    }
                    true
                }
                else -> false
            }
        }
        orb.setOnTouchListener(dragListener)
        titleRow.setOnTouchListener(dragListener)

        rootView = wrapper
        applyExpandCollapse()
        try {
            wm.addView(wrapper, params)
        } catch (_: Exception) {
            isRunning = false
        }
    }

    /**
     * Real on-Home-Screen voice recognition using Android SpeechRecognizer so the user
     * can control their phone directly from the Home Screen without opening the main app!
     */
    private fun startHomeVoiceListening() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) {
            lastStatusText = "Microphone permission required"
            refreshLabels()
            return
        }
        isMicMuted = false
        mainHandler.post {
            stopHomeListening()
            if (!SpeechRecognizer.isRecognitionAvailable(this)) {
                lastStatusText = "Speech recognition unavailable"
                refreshLabels()
                return@post
            }
            val sr = SpeechRecognizer.createSpeechRecognizer(this)
            speechRecognizer = sr
            sr.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {
                    isListeningOnHome = true
                    lastStatusText = "Listening on Home Screen..."
                    refreshLabels()
                }
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {
                    lastStatusText = "Processing command..."
                    refreshLabels()
                }
                override fun onError(error: Int) {
                    isListeningOnHome = false
                    lastStatusText = "Tap Listen to try again"
                    refreshLabels()
                }
                override fun onResults(results: Bundle?) {
                    isListeningOnHome = false
                    val spoken = results
                        ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        ?.firstOrNull()
                        ?.trim()
                    if (!spoken.isNullOrBlank()) {
                        lastCommandText = spoken
                        executeHomeScreenCommand(spoken)
                    } else {
                        lastStatusText = "Home Screen Mode · Ready"
                    }
                    refreshLabels()
                }
                override fun onPartialResults(partialResults: Bundle?) {
                    val partial = partialResults
                        ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        ?.firstOrNull()
                    if (!partial.isNullOrBlank()) {
                        lastCommandText = partial
                        refreshLabels()
                    }
                }
                override fun onEvent(eventType: Int, params: Bundle?) {}
            })

            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
            }
            sr.startListening(intent)
        }
    }

    private fun stopHomeListening() {
        isListeningOnHome = false
        mainHandler.post {
            try {
                speechRecognizer?.stopListening()
                speechRecognizer?.destroy()
            } catch (_: Exception) {
            }
            speechRecognizer = null
            refreshLabels()
        }
    }

    /**
     * Executes instant Android Home Screen commands directly via Accessibility & Intents,
     * and forwards full conversational commands to the J.A.R.V.I.S. WebView/MainActivity.
     */
    private fun executeHomeScreenCommand(raw: String) {
        val lower = raw.lowercase()
        val acc = JarvisAccessibilityService.instance

        when {
            lower.contains("minimize") -> {
                isMinimized = true
                applyExpandCollapse()
                lastStatusText = "Minimized to Orb"
                return
            }
            lower.contains("home screen mode off") || lower.contains("close panel") -> {
                keepActiveOnMinimize = false
                stopFloatingOverlay()
                stopSelf()
                return
            }
            lower.contains("go back") || lower == "back" || lower.contains("wapas") -> {
                acc?.performGlobalNavigation("back")
                lastStatusText = "Navigated Back"
                return
            }
            lower.contains("go home") || lower == "home" -> {
                acc?.performGlobalNavigation("home")
                lastStatusText = "Home Screen"
                return
            }
            lower.contains("scroll down") || lower.contains("neeche scroll") -> {
                acc?.scrollActiveScreen("down")
                lastStatusText = "Scrolled Down"
                return
            }
            lower.contains("scroll up") || lower.contains("upar scroll") -> {
                acc?.scrollActiveScreen("up")
                lastStatusText = "Scrolled Up"
                return
            }
            lower.contains("whatsapp") && (lower.contains("open") || lower.contains("kholo")) -> {
                acc?.launchAppPackage("com.whatsapp")
                lastStatusText = "Opened WhatsApp"
                return
            }
            lower.contains("youtube") && (lower.contains("open") || lower.contains("kholo")) -> {
                acc?.launchAppPackage("com.google.android.youtube")
                lastStatusText = "Opened YouTube"
                return
            }
            lower.contains("instagram") && (lower.contains("open") || lower.contains("kholo")) -> {
                acc?.launchAppPackage("com.instagram.android")
                lastStatusText = "Opened Instagram"
                return
            }
            lower.contains("chrome") && (lower.contains("open") || lower.contains("kholo")) -> {
                acc?.launchAppPackage("com.android.chrome")
                lastStatusText = "Opened Chrome"
                return
            }
        }

        // Forward full AI / multi-step command to MainActivity WebView processor
        lastStatusText = "Sent to J.A.R.V.I.S."
        val forward = Intent(ACTION_HOME_VOICE_COMMAND).apply {
            setPackage(packageName)
            putExtra("command", raw)
        }
        sendBroadcast(forward)
    }

    private fun applyExpandCollapse() {
        orbView?.post {
            orbView?.visibility = if (isMinimized) View.VISIBLE else View.GONE
            panelContainer?.visibility = if (isMinimized) View.GONE else View.VISIBLE
        }
    }

    private fun refreshLabels() {
        statusTextView?.post {
            statusTextView?.text = lastStatusText
            commandTextView?.text = lastCommandText
            appTextView?.text = "Active App: $lastAppText"
            listenBtn?.text = if (isListeningOnHome) "⏹ Stop Mic" else "🎤 Listen"
            muteBtn?.text = if (isMicMuted) "Unmute" else "Mute"
        }
    }

    private fun stopFloatingOverlay() {
        isRunning = false
        val view = rootView
        rootView = null
        if (view != null) {
            try {
                windowManager?.removeView(view)
            } catch (_: Exception) {
            }
        }
    }

    override fun onDestroy() {
        stopHomeListening()
        stopFloatingOverlay()
        if (activeService === this) activeService = null
        super.onDestroy()
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(
                CHANNEL_ID,
                "J.A.R.V.I.S. Floating Home Screen Mode",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Keeps the floating Jarvis panel running on your Home Screen."
            }
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.createNotificationChannel(ch)
        }
    }

    private fun buildNotification(): Notification {
        val stopIntent = Intent(this, JarvisFloatingPanelService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPending = PendingIntent.getService(
            this,
            31,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("J.A.R.V.I.S. Active on Home Screen")
            .setContentText("Floating panel stays working even while minimized.")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setOngoing(true)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Close Panel", stopPending)
            .build()
    }
}
