# J.A.R.V.I.S. Native Android Assistant — Build, Permissions & Verification Guide

This folder contains the complete native Kotlin & XML implementation for turning J.A.R.V.I.S. into a full Android 8.0–15 (API 26–35) voice-controlled phone assistant while keeping the full React + Vite web/PWA interface synchronized through `window.JarvisAndroidBridge`.

## 1. Included Native Android Source Files

| File | Purpose |
| :--- | :--- |
| `AndroidManifest.xml` | Android 8–15 permissions, `<queries>` for 14 apps, AccessibilityService, Floating Panel Service, Microphone Wake Service, Notification Listener, and Boot Recovery Receiver. |
| `res/xml/jarvis_accessibility_service_config.xml` | Minimal transparent AccessibilityService capabilities (`canRetrieveWindowContent`, `canPerformGestures`, interactive windows & view IDs). |
| `JarvisPermissionManager.kt` | Inspects all 15 permissions & special accesses across API 26–35 (`granted`, `denied`, `permanently_denied`, `special_missing`) and opens the exact Android Settings screen without assuming grant. |
| `JarvisAccessibilityService.kt` | Node-based screen awareness & universal app control (click by text/ID, `ACTION_SET_TEXT`, scroll, global navigation, multi-step WhatsApp UI helper) with strict protection against lockscreen, biometric, OTP, and payment automation. |
| `JarvisFloatingPanelService.kt` | Authorized `SYSTEM_ALERT_WINDOW` draggable circular Jarvis icon + expandable mini panel over other apps. |
| `JarvisWakeForegroundService.kt` | Android 14/15 compliant `foregroundServiceType="microphone"` wake service with persistent notification, audio focus handling, and screen-state recovery. |
| `JarvisDeviceBridge.kt` | Complete `@JavascriptInterface` (`window.JarvisAndroidBridge`) bridging all 15 permissions, floating panel, accessibility actions, hardware controls, notification reader/clear, and 4 dashboard tests. |
| `MainActivity.kt` | Capacitor/WebView host Activity with per-feature runtime permission launcher, `MediaProjection` consent launcher, `onResume()` automatic permission recheck, and Android 14+ compliant `JarvisBootReceiver`. |

---

## 2. Build & APK Packaging Instructions (Capacitor + Android Studio)

1. Build the production web bundle:
   ```bash
   npm install
   npm run build
   ```
2. Add Capacitor Android wrapper:
   ```bash
   npm install @capacitor/core @capacitor/cli @capacitor/android
   npx cap init "JARVIS" "com.jarvis.assistant" --web-dir=dist
   npx cap add android
   ```
3. Copy native files into `android/app/src/main/`:
   - `AndroidManifest.xml` → `android/app/src/main/AndroidManifest.xml`
   - `res/xml/jarvis_accessibility_service_config.xml` → `android/app/src/main/res/xml/jarvis_accessibility_service_config.xml`
   - Add `<string name="jarvis_accessibility_description">J.A.R.V.I.S. uses Accessibility to read visible screen labels and tap buttons, type text, scroll, or navigate apps when you give a voice command. It never reads passwords or bypasses security/OTP screens.</string>` to `android/app/src/main/res/values/strings.xml`.
   - Copy all `*.kt` files into `android/app/src/main/java/com/jarvis/assistant/`.
4. Verify `android/app/build.gradle`:
   - `minSdk = 26` (Android 8.0 Oreo)
   - `targetSdk = 35` (Android 15)
   - `compileSdk = 35`
5. Sync and build APK:
   ```bash
   npx cap sync android
   npx cap open android
   ```
   In Android Studio: **Build → Build Bundle(s) / APK(s) → Build APK(s)** (or run directly on a USB-connected phone).

---

## 3. Permissions & Google Play Policy Compliance

- **Per-Feature Requests:** Permissions are requested only when the user enables the relevant feature inside **JARVIS → Settings → Permissions & Access**.
- **Storage & Gallery:** Uses Android Photo Picker, Storage Access Framework (SAF), and scoped `READ_MEDIA_*` / `READ_MEDIA_VISUAL_USER_SELECTED` (with `READ_EXTERNAL_STORAGE` capped at `maxSdkVersion="32"`). `MANAGE_EXTERNAL_STORAGE` is intentionally omitted.
- **Calls & SMS:** Prefers `ACTION_DIAL` and `ACTION_SENDTO` (`smsto:`) intents so the user reviews before calling or sending. Restricted `SEND_SMS` / `READ_SMS` permissions are intentionally omitted by default for Google Play compliance.
- **Accessibility & Security Guard:** `JarvisAccessibilityService` skips password fields (`node.isPassword`), blocks lockscreens/biometrics/OTP/payment screens, and requires explicit user confirmation before pressing WhatsApp Send.
- **Android 14+ Foreground Services:** Microphone wake service declares `foregroundServiceType="microphone"`; Floating Panel declares `foregroundServiceType="specialUse"`; `JarvisBootReceiver` posts a tap-to-resume notification instead of illegally starting a mic foreground service from `BOOT_COMPLETED`.

---

## 4. On-Device Android Testing Checklist

1. Install debug APK on Android 10–15 device and open **JARVIS → Settings → Permissions & Access**.
2. Confirm no permission popups spam at app startup.
3. Grant Microphone, test live audio meter, then enable Accessibility Service in Android Settings and return to JARVIS — verify `onResume()` updates status automatically to **Enabled**.
4. Enable **Display Over Other Apps** and tap **Test Floating Window** — confirm circular orb appears over home screen, drags smoothly, expands, minimizes, and closes.
5. Test multi-step WhatsApp voice flow: `"WhatsApp kholo"` → `"Ali ki chat kholo"` → `"Usay message likho: Main ghar aa raha hoon"` → `"Send kar do"` → verify confirmation prompt before sending.

---

## 5. Known Platform Limitations (Honest Disclosure)

- **Browser / PWA Mode vs. Native APK:** In Chrome/Safari/PWA without the installed Android APK wrapper, browsers cannot read other apps' screens, draw system overlays over other apps, toggle Android Accessibility/Notification Listener, or press Send inside WhatsApp. In browser mode, JARVIS honestly marks native-only permissions as **Android APK Required** while still providing full Web Mic, Camera Vision, Notifications, Geolocation, Floating In-App Mini Panel, App Deep Links, and Confirmation Workflows.
- **OEM Battery Killers (Xiaomi/MIUI, Samsung OneUI, Oppo/Vivo):** Even with Battery Optimization exempted, some OEMs suspend background services aggressively until the user enables Autostart / Unrestricted battery in device settings.
- **App UI Changes:** Third-party apps (e.g. WhatsApp, Instagram) periodically rename button labels or view IDs; node-based matching (`text`, `contentDescription`, `viewId`) is far more resilient than coordinates, but fallback manual confirmation is kept for safety.
- **Protected Screens:** Android blocks Accessibility inspection on `FLAG_SECURE` banking screens, system lock screens, biometric prompts, and password fields by design.
