package com.jarvis.assistant

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Android 14/15 compliant microphone foreground service for real Homescreen & Background
 * "Jarvis" wake-word listening and zero-tap command execution.
 *
 * Key guarantees:
 * - Runs Android SpeechRecognizer continuously on the Main Looper while on Homescreen or other apps.
 * - Detects "Jarvis" (English / Roman Urdu / Urdu / Hindi / Punjabi phonetic variants) on both
 *   partial and final transcripts and extracts any inline command ("Jarvis YouTube kholo").
 * - Cleanly stops mic capture & releases audio focus BEFORE launching Jarvis UI so Android
 *   switches back to crisp 48kHz stereo speaker audio (zero voice distortion!).
 * - Self-heals automatically on SpeechRecognizer timeouts, errors, audio-focus return, or screen unlock.
 * - Requires RECORD_AUDIO + FOREGROUND_SERVICE_MICROPHONE + POST_NOTIFICATIONS, and shows a
 *   transparent persistent notification with a one-tap Stop button.
 */
class JarvisWakeForegroundService : Service() {

    companion object {
        private const val TAG = "JarvisWakeService"
        private const val CHANNEL_ID = "jarvis_mic_foreground"
        private const val NOTIFICATION_ID = 7041

        const val ACTION_START = "com.jarvis.assistant.ACTION_START_WAKE"
        const val ACTION_STOP = "com.jarvis.assistant.ACTION_STOP_WAKE"
        const val ACTION_PAUSE_FOR_APP = "com.jarvis.assistant.ACTION_PAUSE_FOR_APP"
        const val ACTION_RESUME_BACKGROUND = "com.jarvis.assistant.ACTION_RESUME_BACKGROUND"
        const val ACTION_WAKE_DETECTED = "com.jarvis.assistant.ACTION_WAKE_DETECTED"
        const val EXTRA_VOICE_COMMAND = "jarvis_voice_command"
        const val EXTRA_DEEP_LINK = "jarvis_deep_link"

        private val WAKE_REGEX = Regex(
            "(?:^|[\\s,.:;!?])(?:(?:hey|hi|ok|okay|suno|oye|veere|paaji)\\s+)?" +
                "(jarvis|jervis|jarves|jarvish|jarvas|jarviz|jarwis|jarbis|javis|جاروس|جارویس|जार्विस|जर्विस|ਜਾਰਵਿਸ)" +
                "(?=$|[\\s,.:;!?'-])",
            RegexOption.IGNORE_CASE
        )

        private val isRunning = AtomicBoolean(false)
        fun isServiceActive(): Boolean = isRunning.get()
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private var speechRecognizer: SpeechRecognizer? = null
    private val isListeningNow = AtomicBoolean(false)
    private val pausedForForegroundApp = AtomicBoolean(false)
    private var wakeLock: PowerManager.WakeLock? = null
    private var audioManager: AudioManager? = null
    private var focusRequest: AudioFocusRequest? = null
    private var lastTriggerAtMs: Long = 0L

    private val restartRunnable = Runnable {
        if (isRunning.get() && !pausedForForegroundApp.get()) {
            startSpeechWakeLoop()
        }
    }

    private val audioFocusListener = AudioManager.OnAudioFocusChangeListener { focusChange ->
        when (focusChange) {
            AudioManager.AUDIOFOCUS_LOSS,
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
                Log.i(TAG, "Audio focus interrupted (call/media); pausing background wake mic.")
                stopSpeechWakeLoop()
            }
            AudioManager.AUDIOFOCUS_GAIN -> {
                if (isRunning.get() && !pausedForForegroundApp.get()) {
                    scheduleRestart(450L)
                }
            }
        }
    }

    private val screenReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            when (intent?.action) {
                Intent.ACTION_SCREEN_OFF -> {
                    Log.d(TAG, "Screen locked — keeping foreground wake service alive if battery permits.")
                }
                Intent.ACTION_USER_PRESENT, Intent.ACTION_SCREEN_ON -> {
                    if (isRunning.get() && !pausedForForegroundApp.get() && !isListeningNow.get()) {
                        scheduleRestart(350L)
                    }
                }
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        createNotificationChannel()
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(Intent.ACTION_USER_PRESENT)
        }
        registerReceiver(screenReceiver, filter)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                shutdownService()
                return START_NOT_STICKY
            }
            ACTION_PAUSE_FOR_APP -> {
                // App UI is in foreground and handling voice directly — avoid dual-mic contention!
                pausedForForegroundApp.set(true)
                stopSpeechWakeLoop()
                return START_STICKY
            }
            ACTION_RESUME_BACKGROUND -> {
                pausedForForegroundApp.set(false)
                if (isRunning.get()) {
                    scheduleRestart(350L)
                }
                return START_STICKY
            }
        }

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) {
            Log.w(TAG, "RECORD_AUDIO permission not granted; refusing to start foreground service.")
            stopSelf()
            return START_NOT_STICKY
        }

        val notification = buildPersistentNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }

        isRunning.set(true)
        pausedForForegroundApp.set(false)
        acquireSafeWakeLock()
        requestAudioFocus()
        scheduleRestart(200L)

        return START_STICKY
    }

    private fun scheduleRestart(delayMs: Long) {
        mainHandler.removeCallbacks(restartRunnable)
        mainHandler.postDelayed(restartRunnable, delayMs)
    }

    private fun startSpeechWakeLoop() {
        if (!isRunning.get() || pausedForForegroundApp.get()) return
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            Log.w(TAG, "Android SpeechRecognizer unavailable on this device.")
            return
        }
        if (!isListeningNow.compareAndSet(false, true)) return

        try {
            destroyRecognizerInternal()
            val recognizer = SpeechRecognizer.createSpeechRecognizer(this)
            speechRecognizer = recognizer

            recognizer.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {}
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}

                override fun onEndOfSpeech() {
                    isListeningNow.set(false)
                }

                override fun onError(error: Int) {
                    isListeningNow.set(false)
                    if (!isRunning.get() || pausedForForegroundApp.get()) return
                    val backoffMs = when (error) {
                        SpeechRecognizer.ERROR_NO_MATCH,
                        SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> 220L
                        SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> 900L
                        SpeechRecognizer.ERROR_AUDIO,
                        SpeechRecognizer.ERROR_NETWORK,
                        SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> 1400L
                        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> {
                            Log.e(TAG, "Microphone permission revoked; stopping service.")
                            shutdownService()
                            return
                        }
                        else -> 700L
                    }
                    scheduleRestart(backoffMs)
                }

                override fun onPartialResults(partialResults: Bundle?) {
                    val matches = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    checkCandidatesForWake(matches, isFinal = false)
                }

                override fun onResults(results: Bundle?) {
                    isListeningNow.set(false)
                    val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    val triggered = checkCandidatesForWake(matches, isFinal = true)
                    if (!triggered && isRunning.get() && !pausedForForegroundApp.get()) {
                        scheduleRestart(220L)
                    }
                }

                override fun onEvent(eventType: Int, params: Bundle?) {}
            })

            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-IN")
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
                putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, false)
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1400L)
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1100L)
            }
            recognizer.startListening(intent)
        } catch (err: Throwable) {
            Log.e(TAG, "SpeechRecognizer start failed: ${err.message}", err)
            isListeningNow.set(false)
            scheduleRestart(1200L)
        }
    }

    private fun checkCandidatesForWake(candidates: List<String>?, isFinal: Boolean): Boolean {
        if (candidates.isNullOrEmpty()) return false
        val now = System.currentTimeMillis()
        if (now - lastTriggerAtMs < 2000L) return false

        for (raw in candidates) {
            val clean = raw.trim()
            val match = WAKE_REGEX.find(clean) ?: continue
            val afterWake = clean
                .substring(match.range.last + 1)
                .trimStart(' ', ',', '.', ':', ';', '!', '?', '-')
                .trim()

            // On partial results, wait briefly if user just started saying "Jarvis..." so inline command finishes;
            // fire immediately if we already have >=2 words after "Jarvis" OR on final result!
            val wordCount = if (afterWake.isEmpty()) 0 else afterWake.split(Regex("\\s+")).size
            if (!isFinal && wordCount < 2) {
                continue
            }

            lastTriggerAtMs = now
            dispatchHomescreenWake(afterWake)
            return true
        }
        return false
    }

    private fun dispatchHomescreenWake(commandAfterWake: String) {
        Log.i(TAG, "Wake word detected from background/homescreen! cmd='$commandAfterWake'")
        // CRITICAL: Stop mic & abandon focus BEFORE launching Jarvis UI so voice playback is 100% crisp!
        stopSpeechWakeLoop()
        abandonAudioFocus()

        val encodedCmd = Uri.encode(commandAfterWake)
        val deepLink = if (commandAfterWake.isNotEmpty()) {
            "?cmd=voice&q=$encodedCmd"
        } else {
            "?cmd=voice"
        }

        // 1. Broadcast for already-running MainActivity WebView listener
        val broadcast = Intent(ACTION_WAKE_DETECTED).apply {
            setPackage(packageName)
            putExtra(EXTRA_VOICE_COMMAND, commandAfterWake)
            putExtra(EXTRA_DEEP_LINK, deepLink)
        }
        sendBroadcast(broadcast)

        // 2. Bring MainActivity to foreground automatically from Homescreen or another app
        try {
            val launchIntent = Intent(this, MainActivity::class.java).apply {
                addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK or
                        Intent.FLAG_ACTIVITY_SINGLE_TOP or
                        Intent.FLAG_ACTIVITY_CLEAR_TOP or
                        Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
                )
                putExtra(EXTRA_VOICE_COMMAND, commandAfterWake)
                putExtra(EXTRA_DEEP_LINK, deepLink)
            }
            startActivity(launchIntent)
        } catch (err: Throwable) {
            Log.e(TAG, "Failed to bring Jarvis to foreground: ${err.message}", err)
        }
    }

    private fun stopSpeechWakeLoop() {
        mainHandler.removeCallbacks(restartRunnable)
        isListeningNow.set(false)
        mainHandler.post { destroyRecognizerInternal() }
    }

    private fun destroyRecognizerInternal() {
        try {
            speechRecognizer?.cancel()
            speechRecognizer?.destroy()
        } catch (_: Throwable) {
        } finally {
            speechRecognizer = null
        }
    }

    private fun requestAudioFocus() {
        val am = audioManager ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANT)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
                .setOnAudioFocusChangeListener(audioFocusListener)
                .build()
            focusRequest = req
            am.requestAudioFocus(req)
        }
    }

    private fun abandonAudioFocus() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            focusRequest?.let { audioManager?.abandonAudioFocusRequest(it) }
        }
    }

    private fun acquireSafeWakeLock() {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        if (wakeLock?.isHeld == true) return
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Jarvis::WakeServiceLock").apply {
            setReferenceCounted(false)
            acquire(30 * 60 * 1000L) // 30-minute bounded safety lease
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Jarvis Homescreen Wake Listening",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Persistent indicator while Jarvis listens for \"Jarvis\" on Homescreen."
                setShowBadge(false)
            }
            val nm = getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(channel)
        }
    }

    private fun buildPersistentNotification(): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPending = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopIntent = Intent(this, JarvisWakeForegroundService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPending = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("Jarvis Homescreen Wake Active")
            .setContentText("Say \"Jarvis\" anytime from Homescreen · Tap Stop to disable")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setOngoing(true)
            .setContentIntent(openPending)
            .addAction(android.R.drawable.ic_media_pause, "Stop Listening", stopPending)
            .build()
    }

    private fun shutdownService() {
        isRunning.set(false)
        stopSpeechWakeLoop()
        abandonAudioFocus()
        if (wakeLock?.isHeld == true) {
            wakeLock?.release()
        }
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        try {
            unregisterReceiver(screenReceiver)
        } catch (_: Throwable) {
        }
        shutdownService()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
