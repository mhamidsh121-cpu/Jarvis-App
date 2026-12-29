package com.jarvis.assistant

import android.Manifest
import android.app.AlarmManager
import android.app.AppOpsManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject

/**
 * Complete Android 8-15 (API 26-35) Permission & Special Access Inspector.
 *
 * Guarantees:
 * - Never assumes opening a Settings page means permission was granted.
 * - Tracks granted, denied, permanently_denied, and special_missing accurately.
 * - Requests permissions strictly per feature (never all at app launch).
 */
class JarvisPermissionManager(private val context: Context) {

    companion object {
        private const val PREFS_NAME = "jarvis_permission_history"
        private const val KEY_ASKED_PREFIX = "asked_"
    }

    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun markPermissionRequested(permission: String) {
        prefs.edit().putBoolean(KEY_ASKED_PREFIX + permission, true).apply()
    }

    fun wasPermissionRequested(permission: String): Boolean {
        return prefs.getBoolean(KEY_ASKED_PREFIX + permission, false)
    }

    fun isRuntimeGranted(permission: String): Boolean {
        return ContextCompat.checkSelfPermission(context, permission) ==
            PackageManager.PERMISSION_GRANTED
    }

    fun getRuntimeState(activity: android.app.Activity?, permission: String): String {
        if (isRuntimeGranted(permission)) return "granted"
        val asked = wasPermissionRequested(permission)
        if (asked && activity != null && !ActivityCompat.shouldShowRequestPermissionRationale(activity, permission)) {
            return "permanently_denied"
        }
        return if (asked) "denied" else "prompt"
    }

    fun isOverlayGranted(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Settings.canDrawOverlays(context)
        } else {
            true
        }
    }

    fun isAccessibilityEnabled(): Boolean {
        val expected = ComponentName(context, JarvisAccessibilityService::class.java).flattenToString()
        val enabledServices = Settings.Secure.getString(
            context.contentResolver,
            Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
        ) ?: return false
        return enabledServices.split(':').any {
            it.equals(expected, ignoreCase = true) ||
                it.endsWith("/.JarvisAccessibilityService", ignoreCase = true)
        }
    }

    fun isNotificationListenerEnabled(): Boolean {
        val enabled = Settings.Secure.getString(
            context.contentResolver,
            "enabled_notification_listeners"
        ) ?: return false
        return enabled.contains(context.packageName)
    }

    fun isNotificationsEnabled(): Boolean {
        val postGranted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            isRuntimeGranted(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            true
        }
        return postGranted && NotificationManagerCompat.from(context).areNotificationsEnabled()
    }

    fun isBatteryOptimizationIgnored(): Boolean {
        val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return false
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pm.isIgnoringBatteryOptimizations(context.packageName)
        } else {
            true
        }
    }

    fun isUsageAccessGranted(): Boolean {
        val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as? AppOpsManager ?: return false
        val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            appOps.unsafeCheckOpNoThrow(
                AppOpsManager.OPSTR_GET_USAGE_STATS,
                android.os.Process.myUid(),
                context.packageName
            )
        } else {
            @Suppress("DEPRECATION")
            appOps.checkOpNoThrow(
                AppOpsManager.OPSTR_GET_USAGE_STATS,
                android.os.Process.myUid(),
                context.packageName
            )
        }
        return mode == AppOpsManager.MODE_ALLOWED
    }

    fun isWriteSettingsGranted(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Settings.System.canWrite(context)
        } else {
            true
        }
    }

    fun isExactAlarmGranted(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return false
        return am.canScheduleExactAlarms()
    }

    fun getGalleryPermissionsForSdk(): Array<String> {
        return when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE -> arrayOf(
                Manifest.permission.READ_MEDIA_IMAGES,
                Manifest.permission.READ_MEDIA_VIDEO,
                Manifest.permission.READ_MEDIA_AUDIO,
                Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED
            )
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU -> arrayOf(
                Manifest.permission.READ_MEDIA_IMAGES,
                Manifest.permission.READ_MEDIA_VIDEO,
                Manifest.permission.READ_MEDIA_AUDIO
            )
            else -> arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
    }

    fun getBluetoothPermissionsForSdk(): Array<String> {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            arrayOf(
                Manifest.permission.BLUETOOTH_CONNECT,
                Manifest.permission.BLUETOOTH_SCAN
            )
        } else {
            arrayOf(
                Manifest.permission.BLUETOOTH,
                Manifest.permission.BLUETOOTH_ADMIN
            )
        }
    }

    fun getGalleryState(activity: android.app.Activity?): String {
        val perms = getGalleryPermissionsForSdk()
        if (perms.any { isRuntimeGranted(it) }) return "granted"
        return getRuntimeState(activity, perms.first())
    }

    fun getBluetoothState(activity: android.app.Activity?): String {
        val perms = getBluetoothPermissionsForSdk()
        if (perms.all { isRuntimeGranted(it) }) return "granted"
        return getRuntimeState(activity, perms.first())
    }

    fun getLocationState(activity: android.app.Activity?): String {
        if (isRuntimeGranted(Manifest.permission.ACCESS_FINE_LOCATION) ||
            isRuntimeGranted(Manifest.permission.ACCESS_COARSE_LOCATION)
        ) {
            return "granted"
        }
        return getRuntimeState(activity, Manifest.permission.ACCESS_FINE_LOCATION)
    }

    /**
     * Returns full JSON snapshot for all 15 dashboard permissions + SDK metadata.
     */
    fun getAllStatusesJson(
        activity: android.app.Activity?,
        mediaProjectionReady: Boolean
    ): String {
        val root = JSONObject()
        root.put("platform", "android-native")
        root.put("sdkInt", Build.VERSION.SDK_INT)
        root.put("androidRelease", Build.VERSION.RELEASE ?: "unknown")
        root.put("packageName", context.packageName)

        val statuses = JSONObject()
        statuses.put("microphone", getRuntimeState(activity, Manifest.permission.RECORD_AUDIO))
        statuses.put("accessibility", if (isAccessibilityEnabled()) "granted" else "special_missing")
        statuses.put("floating_window", if (isOverlayGranted()) "granted" else "special_missing")
        statuses.put("notifications", if (isNotificationsEnabled()) "granted" else {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                getRuntimeState(activity, Manifest.permission.POST_NOTIFICATIONS)
            } else {
                "special_missing"
            }
        })
        statuses.put("notification_listener", if (isNotificationListenerEnabled()) "granted" else "special_missing")
        statuses.put("contacts", getRuntimeState(activity, Manifest.permission.READ_CONTACTS))
        statuses.put("camera", getRuntimeState(activity, Manifest.permission.CAMERA))
        statuses.put("gallery", getGalleryState(activity))
        statuses.put("location", getLocationState(activity))
        statuses.put("bluetooth", getBluetoothState(activity))
        statuses.put("background_service", if (JarvisWakeForegroundService.isRunning) "granted" else "special_missing")
        statuses.put("battery_optimization", if (isBatteryOptimizationIgnored()) "granted" else "special_missing")
        statuses.put("usage_access", if (isUsageAccessGranted()) "granted" else "special_missing")
        statuses.put("modify_system_settings", if (isWriteSettingsGranted()) "granted" else "special_missing")
        statuses.put("screen_capture", if (mediaProjectionReady) "granted" else "special_missing")

        root.put("statuses", statuses)
        root.put("exactAlarmGranted", isExactAlarmGranted())
        root.put("floatingPanelRunning", JarvisFloatingPanelService.isRunning)
        root.put("accessibilityServiceConnected", JarvisAccessibilityService.instance != null)

        val checkedList = JSONArray()
        statuses.keys().forEach { checkedList.put(it) }
        root.put("checkedCount", checkedList.length())
        return root.toString()
    }

    /**
     * Opens the exact Android Settings screen for a special or permanently-denied permission.
     * NEVER marks the permission granted — MainActivity.onResume() rechecks actual OS state.
     */
    fun openSettingsFor(permissionId: String): Boolean {
        val intent = when (permissionId) {
            "accessibility" -> Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
            "floating_window" -> Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:${context.packageName}")
            )
            "notification_listener" -> Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
            "notifications" -> Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            }
            "battery_optimization" -> Intent(
                Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                Uri.parse("package:${context.packageName}")
            )
            "usage_access" -> Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)
            "modify_system_settings" -> Intent(
                Settings.ACTION_MANAGE_WRITE_SETTINGS,
                Uri.parse("package:${context.packageName}")
            )
            "exact_alarm" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                Intent(
                    Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                    Uri.parse("package:${context.packageName}")
                )
            } else {
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
            }
            "bluetooth" -> Intent(Settings.ACTION_BLUETOOTH_SETTINGS)
            "location" -> Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)
            else -> Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:${context.packageName}")
            )
        }
        return try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            true
        } catch (_: Exception) {
            try {
                val fallback = Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:${context.packageName}")
                ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(fallback)
                true
            } catch (_: Exception) {
                false
            }
        }
    }
}
