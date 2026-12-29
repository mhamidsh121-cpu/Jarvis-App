package com.jarvis.assistant

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Intent
import android.graphics.Path
import android.os.Build
import android.os.Bundle
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import org.json.JSONArray
import org.json.JSONObject

/**
 * J.A.R.V.I.S. Native Android Accessibility Service
 *
 * Transparent, node-based UI interaction (no hardcoded screen coordinates):
 * - Reads active package, window title, buttons, editable fields, and visible text.
 * - Locates UI targets by text, contentDescription, or viewIdResourceName.
 * - Performs clicks, text entry (ACTION_SET_TEXT), scrolling, and global navigation.
 * - Strictly refuses to automate lockscreens, biometrics, OTP fields, or payment confirmation.
 */
class JarvisAccessibilityService : AccessibilityService() {

    companion object {
        @Volatile
        var instance: JarvisAccessibilityService? = null

        @Volatile
        var currentPackageName: String = ""

        @Volatile
        var currentClassName: String = ""

        @Volatile
        var screenAnalysisIndicatorActive: Boolean = false

        private val SENSITIVE_PACKAGE_KEYWORDS = listOf(
            "keyguard",
            "biometric",
            "lockscreen",
            "systemui.keyguard",
            "packageinstaller",
            "permissioncontroller",
            "wallet",
            "banking",
            "easypaisa",
            "jazzcash"
        )

        private val SENSITIVE_TEXT_KEYWORDS = listOf(
            "one-time password",
            "otp",
            "verification code",
            "enter pin",
            "biometric",
            "fingerprint",
            "confirm payment",
            "pay now",
            "transfer money",
            "cvv"
        )
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onDestroy() {
        if (instance === this) instance = null
        super.onDestroy()
    }

    override fun onInterrupt() {
        screenAnalysisIndicatorActive = false
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null) return
        val pkg = event.packageName?.toString()
        if (!pkg.isNullOrBlank()) {
            currentPackageName = pkg
            JarvisFloatingPanelService.updateCurrentApp(resolveAppLabel(pkg))
        }
        val cls = event.className?.toString()
        if (!cls.isNullOrBlank()) {
            currentClassName = cls
        }
    }

    private fun resolveAppLabel(pkg: String): String {
        return try {
            val info = packageManager.getApplicationInfo(pkg, 0)
            packageManager.getApplicationLabel(info)?.toString() ?: pkg
        } catch (_: Exception) {
            pkg
        }
    }

    private fun isProtectedScreen(root: AccessibilityNodeInfo?): Boolean {
        val pkgLower = currentPackageName.lowercase()
        if (SENSITIVE_PACKAGE_KEYWORDS.any { pkgLower.contains(it) }) return true
        if (root == null) return false

        val texts = mutableListOf<String>()
        collectVisibleTexts(root, texts, 24)
        val joined = texts.joinToString(" ").lowercase()
        return SENSITIVE_TEXT_KEYWORDS.any { joined.contains(it) }
    }

    private fun collectVisibleTexts(
        node: AccessibilityNodeInfo?,
        out: MutableList<String>,
        limit: Int
    ) {
        if (node == null || out.size >= limit) return
        if (node.isPassword) return // Never inspect password fields!

        val text = node.text?.toString()?.trim()
        val desc = node.contentDescription?.toString()?.trim()
        if (!text.isNullOrBlank() && out.size < limit) out.add(text)
        else if (!desc.isNullOrBlank() && out.size < limit) out.add(desc)

        for (i in 0 until node.childCount) {
            if (out.size >= limit) break
            collectVisibleTexts(node.getChild(i), out, limit)
        }
    }

    /**
     * Reads current accessible screen state safely (skipping password fields and protected screens).
     */
    fun getScreenSummaryJson(): String {
        screenAnalysisIndicatorActive = true
        val result = JSONObject()
        val root = rootInActiveWindow
        result.put("serviceConnected", true)
        result.put("packageName", currentPackageName)
        result.put("appLabel", if (currentPackageName.isNotBlank()) resolveAppLabel(currentPackageName) else "Unknown")
        result.put("className", currentClassName)

        if (root == null) {
            result.put("ok", false)
            result.put("error", "No accessible active window available.")
            screenAnalysisIndicatorActive = false
            return result.toString()
        }

        if (isProtectedScreen(root)) {
            result.put("ok", false)
            result.put("protectedScreen", true)
            result.put("error", "Protected security, OTP, lockscreen, or payment screen detected. Jarvis does not read or bypass protected screens.")
            screenAnalysisIndicatorActive = false
            return result.toString()
        }

        val buttons = JSONArray()
        val editableFields = JSONArray()
        val visibleTexts = JSONArray()
        var focusedField = ""

        fun traverse(node: AccessibilityNodeInfo?, depth: Int) {
            if (node == null || depth > 14 || node.isPassword) return
            val label = node.text?.toString()?.trim()
                ?: node.contentDescription?.toString()?.trim()
                ?: ""

            if (node.isEditable) {
                val fieldObj = JSONObject()
                fieldObj.put("hint", if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) node.hintText?.toString() ?: "" else "")
                fieldObj.put("text", label)
                fieldObj.put("focused", node.isFocused)
                fieldObj.put("viewId", node.viewIdResourceName ?: "")
                if (editableFields.length() < 10) editableFields.put(fieldObj)
                if (node.isFocused) focusedField = label.ifBlank { fieldObj.optString("hint") }
            } else if (node.isClickable && label.isNotBlank() && buttons.length() < 20) {
                buttons.put(label)
            } else if (label.isNotBlank() && visibleTexts.length() < 25) {
                visibleTexts.put(label)
            }

            for (i in 0 until node.childCount) {
                traverse(node.getChild(i), depth + 1)
            }
        }

        traverse(root, 0)
        result.put("ok", true)
        result.put("protectedScreen", false)
        result.put("buttons", buttons)
        result.put("editableFields", editableFields)
        result.put("focusedField", focusedField)
        result.put("visibleTexts", visibleTexts)
        screenAnalysisIndicatorActive = false
        return result.toString()
    }

    /**
     * Clicks a UI element matching text, contentDescription, or viewId (walks up to clickable parent).
     */
    fun clickByTextOrDescription(query: String): JSONObject {
        val out = JSONObject()
        val root = rootInActiveWindow
        if (root == null) {
            return out.put("ok", false).put("error", "No active window.")
        }
        if (isProtectedScreen(root)) {
            return out.put("ok", false).put("error", "Blocked on protected security/payment screen.")
        }

        val target = findNodeByQuery(root, query.trim(), requireEditable = false)
        if (target == null) {
            return out.put("ok", false).put("error", "Element '$query' not found on current screen.")
        }

        var clickable: AccessibilityNodeInfo? = target
        while (clickable != null && !clickable.isClickable) {
            clickable = clickable.parent
        }
        val clicked = (clickable ?: target).performAction(AccessibilityNodeInfo.ACTION_CLICK)
        return out
            .put("ok", clicked)
            .put("matchedLabel", target.text?.toString() ?: target.contentDescription?.toString() ?: query)
            .put("verified", clicked)
    }

    /**
     * Enters text into the currently focused editable field (or optional matching field query).
     */
    fun enterTextIntoField(textToType: String, fieldQuery: String? = null): JSONObject {
        val out = JSONObject()
        val root = rootInActiveWindow
        if (root == null) {
            return out.put("ok", false).put("error", "No active window.")
        }
        if (isProtectedScreen(root)) {
            return out.put("ok", false).put("error", "Blocked on protected security/payment screen.")
        }

        val target = if (!fieldQuery.isNullOrBlank()) {
            findNodeByQuery(root, fieldQuery, requireEditable = true)
        } else {
            findFocusedOrFirstEditable(root)
        }

        if (target == null || target.isPassword) {
            return out.put("ok", false).put("error", "No editable non-password input field found.")
        }

        target.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, textToType)
        }
        val ok = target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
        return out
            .put("ok", ok)
            .put("typedLength", textToType.length)
            .put("verified", ok)
    }

    /**
     * Scrolls the active scrollable container up or down safely.
     */
    fun scrollActiveScreen(direction: String): JSONObject {
        val out = JSONObject()
        val root = rootInActiveWindow ?: return out.put("ok", false).put("error", "No active window.")
        val scrollable = findFirstScrollable(root)
        val action = if (direction.equals("up", ignoreCase = true) || direction.equals("backward", ignoreCase = true)) {
            AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
        } else {
            AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
        }

        if (scrollable != null) {
            val ok = scrollable.performAction(action)
            return out.put("ok", ok).put("direction", direction).put("method", "node_scroll")
        }

        // Fallback swipe gesture on Android 7+ if container doesn't expose standard scroll action
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            val dm = resources.displayMetrics
            val x = dm.widthPixels * 0.5f
            val startY = if (action == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD) dm.heightPixels * 0.72f else dm.heightPixels * 0.28f
            val endY = if (action == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD) dm.heightPixels * 0.28f else dm.heightPixels * 0.72f
            val path = Path().apply {
                moveTo(x, startY)
                lineTo(x, endY)
            }
            val gesture = GestureDescription.Builder()
                .addStroke(GestureDescription.StrokeDescription(path, 0, 260))
                .build()
            val dispatched = dispatchGesture(gesture, null, null)
            return out.put("ok", dispatched).put("direction", direction).put("method", "gesture_scroll")
        }

        return out.put("ok", false).put("error", "No scrollable area detected.")
    }

    /**
     * Global phone navigation: back, home, recents, notifications, quick_settings.
     */
    fun performGlobalNavigation(actionName: String): JSONObject {
        val actionCode = when (actionName.lowercase()) {
            "back" -> GLOBAL_ACTION_BACK
            "home" -> GLOBAL_ACTION_HOME
            "recents", "recent", "apps" -> GLOBAL_ACTION_RECENTS
            "notifications" -> GLOBAL_ACTION_NOTIFICATIONS
            "quick_settings" -> GLOBAL_ACTION_QUICK_SETTINGS
            else -> return JSONObject().put("ok", false).put("error", "Unsupported global action: $actionName")
        }
        val ok = performGlobalAction(actionCode)
        return JSONObject().put("ok", ok).put("action", actionName)
    }

    /**
     * Launches an installed app by Android package name safely.
     */
    fun launchAppPackage(packageName: String): JSONObject {
        val intent = packageManager.getLaunchIntentForPackage(packageName)
            ?: return JSONObject().put("ok", false).put("error", "App '$packageName' is not installed.")
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return try {
            startActivity(intent)
            JSONObject().put("ok", true).put("packageName", packageName)
        } catch (e: Exception) {
            JSONObject().put("ok", false).put("error", e.message ?: "Failed to launch app.")
        }
    }

    /**
     * Multi-step WhatsApp UI helper (only runs the specific step requested; NEVER silently sends
     * without explicit user confirmation passed from the voice workflow engine).
     */
    fun performWhatsAppStep(step: String, contactName: String, message: String, confirmed: Boolean): JSONObject {
        return when (step.lowercase()) {
            "open_app" -> launchAppPackage("com.whatsapp")
            "open_chat" -> {
                // Click Search button or contact row directly if visible in WhatsApp chat list
                val direct = clickByTextOrDescription(contactName)
                if (direct.optBoolean("ok")) return direct.put("step", "open_chat")
                val searchClick = clickByTextOrDescription("Search")
                if (searchClick.optBoolean("ok")) {
                    enterTextIntoField(contactName, "Search")
                }
                JSONObject()
                    .put("ok", searchClick.optBoolean("ok"))
                    .put("step", "open_chat")
                    .put("detail", "Searched for $contactName in WhatsApp.")
            }
            "type_message" -> {
                enterTextIntoField(message, "Message").put("step", "type_message")
            }
            "send_message" -> {
                if (!confirmed) {
                    return JSONObject()
                        .put("ok", false)
                        .put("requiresConfirmation", true)
                        .put("error", "Explicit user confirmation is required before pressing Send.")
                }
                clickByTextOrDescription("Send").put("step", "send_message")
            }
            else -> JSONObject().put("ok", false).put("error", "Unknown WhatsApp step: $step")
        }
    }

    private fun findNodeByQuery(
        node: AccessibilityNodeInfo?,
        query: String,
        requireEditable: Boolean
    ): AccessibilityNodeInfo? {
        if (node == null || node.isPassword) return null
        val q = query.lowercase()
        val text = node.text?.toString()?.lowercase() ?: ""
        val desc = node.contentDescription?.toString()?.lowercase() ?: ""
        val hint = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            node.hintText?.toString()?.lowercase() ?: ""
        } else {
            ""
        }
        val viewId = node.viewIdResourceName?.lowercase() ?: ""

        val matches = text.contains(q) || desc.contains(q) || hint.contains(q) || viewId.endsWith(q)
        if (matches && (!requireEditable || node.isEditable)) {
            return node
        }

        for (i in 0 until node.childCount) {
            val found = findNodeByQuery(node.getChild(i), query, requireEditable)
            if (found != null) return found
        }
        return null
    }

    private fun findFocusedOrFirstEditable(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        val focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
        if (focused != null && focused.isEditable && !focused.isPassword) return focused

        fun scan(node: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
            if (node == null) return null
            if (node.isEditable && !node.isPassword) return node
            for (i in 0 until node.childCount) {
                val res = scan(node.getChild(i))
                if (res != null) return res
            }
            return null
        }
        return scan(root)
    }

    private fun findFirstScrollable(node: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
        if (node == null) return null
        if (node.isScrollable) return node
        for (i in 0 until node.childCount) {
            val res = findFirstScrollable(node.getChild(i))
            if (res != null) return res
        }
        return null
    }
}
