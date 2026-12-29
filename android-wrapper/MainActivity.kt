package com.jarvis.assistant

import android.Manifest
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.getcapacitor.BridgeActivity
import org.json.JSONObject

/**
 * J.A.R.V.I.S. Native Android Host Activity
 *
 * Key responsibilities:
 * - Exposes JarvisDeviceBridge as `window.JarvisAndroidBridge` inside the WebView.
 * - Requests runtime permissions ONLY when the user enables a specific feature.
 * - Automatically rechecks all 15 permissions in `onResume()` whenever the user returns
 *   from Android Settings and dispatches `jarvis-permissions-updated` to the web UI.
 * - Automatically hands off to `JarvisFloatingPanelService` on `onUserLeaveHint()` when the
 *   user presses Home / minimizes the app, so the floating panel stays working on the
 *   Android Home Screen!
 * - Forwards Home Screen overlay voice commands straight to the WebView processor.
 */
class MainActivity : BridgeActivity() {

    private lateinit var permissionManager: JarvisPermissionManager
    private lateinit var runtimePermissionLauncher: ActivityResultLauncher<Array<String>>
    private lateinit var mediaProjectionLauncher: ActivityResultLauncher<Intent>

    @Volatile
    var mediaProjectionConsentGranted: Boolean = false

    private val homeCommandReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val command = intent?.getStringExtra("command")?.trim() ?: return
            if (command.isEmpty()) return
            val webView = bridge?.webView ?: return
            val safePayload = JSONObject().put("command", command).toString()
            webView.post {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('jarvis-home-voice-command', { detail: $safePayload }));",
                    null
                )
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        permissionManager = JarvisPermissionManager(this)

        runtimePermissionLauncher = registerForActivityResult(
            ActivityResultContracts.RequestMultiplePermissions()
        ) {
            // Never assume granted — push actual OS check back to WebView dashboard
            notifyWebViewPermissionsChanged()
        }

        mediaProjectionLauncher = registerForActivityResult(
            ActivityResultContracts.StartActivityForResult()
        ) { result ->
            mediaProjectionConsentGranted = (result.resultCode == Activity.RESULT_OK && result.data != null)
            notifyWebViewPermissionsChanged()
        }

        bridge?.webView?.addJavascriptInterface(
            JarvisDeviceBridge(this, permissionManager),
            "JarvisAndroidBridge"
        )

        val filter = IntentFilter(JarvisFloatingPanelService.ACTION_HOME_VOICE_COMMAND)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(homeCommandReceiver, filter, RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            registerReceiver(homeCommandReceiver, filter)
        }
    }

    override fun onDestroy() {
        try {
            unregisterReceiver(homeCommandReceiver)
        } catch (_: Exception) {
        }
        super.onDestroy()
    }

    override fun onResume() {
        super.onResume()
        // Automatically recheck all permissions when returning from Android Settings
        notifyWebViewPermissionsChanged()
    }

    /**
     * Triggered when the user presses Home or switches apps (minimizes JARVIS).
     * Automatically keeps/launches the real Android Home Screen Floating Overlay
     * so JARVIS stays visible and working on top of the Home Screen!
     */
    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (JarvisFloatingPanelService.keepActiveOnMinimize && permissionManager.isOverlayGranted()) {
            val intent = Intent(this, JarvisFloatingPanelService::class.java).apply {
                action = JarvisFloatingPanelService.ACTION_START
            }
            try {
                ContextCompat.startForegroundService(this, intent)
            } catch (_: Exception) {
                // Gracefully ignore if OS restricts start
            }
        }
    }

    fun requestPermissionsForFeature(permissionId: String) {
        val perms: Array<String> = when (permissionId) {
            "microphone" -> arrayOf(Manifest.permission.RECORD_AUDIO)
            "camera" -> arrayOf(Manifest.permission.CAMERA)
            "contacts" -> arrayOf(Manifest.permission.READ_CONTACTS)
            "location" -> arrayOf(
                Manifest.permission.ACCESS_COARSE_LOCATION,
                Manifest.permission.ACCESS_FINE_LOCATION
            )
            "gallery" -> permissionManager.getGalleryPermissionsForSdk()
            "bluetooth" -> permissionManager.getBluetoothPermissionsForSdk()
            "notifications" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                arrayOf(Manifest.permission.POST_NOTIFICATIONS)
            } else {
                emptyArray()
            }
            "call_phone" -> arrayOf(Manifest.permission.CALL_PHONE)
            else -> emptyArray()
        }

        if (perms.isEmpty()) {
            permissionManager.openSettingsFor(permissionId)
            return
        }

        val state = permissionManager.getRuntimeState(this, perms.first())
        if (state == "permanently_denied") {
            permissionManager.openSettingsFor(permissionId)
            return
        }

        perms.forEach { permissionManager.markPermissionRequested(it) }
        runOnUiThread {
            runtimePermissionLauncher.launch(perms)
        }
    }

    fun requestScreenCaptureConsent() {
        val mpm = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as? MediaProjectionManager ?: return
        runOnUiThread {
            mediaProjectionLauncher.launch(mpm.createScreenCaptureIntent())
        }
    }

    fun notifyWebViewPermissionsChanged() {
        val webView = bridge?.webView ?: return
        webView.post {
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('jarvis-permissions-updated'));",
                null
            )
        }
    }
}

/**
 * Opt-in Boot Recovery Receiver.
 */
class JarvisBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED &&
            intent.action != Intent.ACTION_MY_PACKAGE_REPLACED
        ) {
            return
        }
        val prefs = context.getSharedPreferences("jarvis_boot_prefs", Context.MODE_PRIVATE)
        val userOptedIn = prefs.getBoolean("boot_recovery_prompt", false)
        if (!userOptedIn) return

        val channelId = "jarvis_boot_recovery"
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            nm.createNotificationChannel(
                NotificationChannel(channelId, "J.A.R.V.I.S. Resume Prompt", NotificationManager.IMPORTANCE_LOW)
            )
        }

        val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
        val pi = PendingIntent.getActivity(
            context,
            88,
            launch,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(context, channelId)
            .setContentTitle("J.A.R.V.I.S. Ready to Resume")
            .setContentText("Tap to restart hands-free wake service after device reboot.")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setAutoCancel(true)
            .setContentIntent(pi)
            .build()

        try {
            nm.notify(4099, notification)
        } catch (_: SecurityException) {
            // POST_NOTIFICATIONS not granted; gracefully skip
        }
    }
}
