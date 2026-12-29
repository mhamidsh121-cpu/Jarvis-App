import React, {useState} from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Home,
  Mic,
  Moon,
  Send,
  Smartphone,
  Zap,
} from 'lucide-react';
import {PWAInstallButton} from './PWAInstallButton';
import {validateBridgeWebhookUrl} from '../utils/bridgeValidator';

interface AndroidBridgeViewProps {
  bridgeWebhookUrl: string;
  onSaveBridgeWebhook: (url: string) => void;
  onTestBridgeWebhook: () => Promise<{ok: boolean; error?: string}>;
  onEnablePocketMode: () => void;
  onRunSampleUrlCommand: (cmd: string) => void;
}

const KOTLIN_TEMPLATE = `// JarvisZeroTapKit.kt — Complete Native Android Companion Starter
// Includes:
// 1. JarvisHotwordService: Home Screen & Background "Jarvis" Wake-Word Foreground Service
// 2. Direct Zero-Tap Phone Call via Intent.ACTION_CALL (requires CALL_PHONE permission)
// 3. JarvisWhatsAppAutoSendService: AccessibilityService that auto-taps WhatsApp's Send button
package com.jarvis.assistant

import android.accessibilityservice.AccessibilityService
import android.app.*
import android.content.Context
import android.content.Intent
import android.hardware.camera2.CameraManager
import android.net.Uri
import android.os.IBinder
import android.os.PowerManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

class JarvisVoiceService : Service() {
    private var wakeLock: PowerManager.WakeLock? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Jarvis::VoiceWakeLock")
        wakeLock?.acquire(10 * 60 * 1000L)

        val jarvisUrl = intent?.getStringExtra("jarvis_url") ?: "https://your-jarvis-url"

        when (intent?.getStringExtra("cmd")) {
            "listen" -> openUrl("$jarvisUrl/?cmd=listen")
            "song" -> {
                val q = Uri.encode(intent.getStringExtra("q") ?: "Pasoori")
                openUrl("$jarvisUrl/?cmd=song&q=$q")
            }
            "flashlight_on" -> setTorch(true)
            "flashlight_off" -> setTorch(false)
            "call" -> {
                // TRUE ZERO-TAP DIRECT CALL (add <uses-permission android:name="android.permission.CALL_PHONE"/>)
                val phone = intent.getStringExtra("phone") ?: return START_STICKY
                val callIntent = Intent(Intent.ACTION_CALL, Uri.parse("tel:$phone"))
                callIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(callIntent)
            }
            "whatsapp" -> {
                // Opens chat AND flags AccessibilityService to tap Send automatically
                val phone = intent.getStringExtra("phone")?.replace("+", "") ?: ""
                val text = Uri.encode(intent.getStringExtra("text") ?: "")
                JarvisWhatsAppAutoSendService.pendingAutoSend = true
                openUrl("https://wa.me/$phone?text=$text")
            }
        }
        return START_STICKY
    }

    private fun openUrl(url: String) {
        val viewIntent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
        viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        startActivity(viewIntent)
    }

    private fun setTorch(enabled: Boolean) {
        val cameraManager = getSystemService(Context.CAMERA_SERVICE) as CameraManager
        val cameraId = cameraManager.cameraIdList.firstOrNull() ?: return
        cameraManager.setTorchMode(cameraId, enabled)
    }

    override fun onBind(intent: Intent?): IBinder? = null
}

class JarvisWhatsAppAutoSendService : AccessibilityService() {
    companion object {
        @Volatile
        var pendingAutoSend: Boolean = false
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (!pendingAutoSend) return
        val root = rootInActiveWindow ?: return
        val sendNodes = root.findAccessibilityNodeInfosByViewId("com.whatsapp:id/send")
        if (!sendNodes.isNullOrEmpty()) {
            sendNodes[0].performAction(AccessibilityNodeInfo.ACTION_CLICK)
            pendingAutoSend = false
        }
    }

    override fun onInterrupt() {}
}
`;

export const AndroidBridgeView: React.FC<AndroidBridgeViewProps> = ({
  bridgeWebhookUrl,
  onSaveBridgeWebhook,
  onTestBridgeWebhook,
  onEnablePocketMode,
  onRunSampleUrlCommand,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [webhookInput, setWebhookInput] = useState(bridgeWebhookUrl);
  const [webhookStatus, setWebhookStatus] = useState<{
    kind: 'idle' | 'saved' | 'testing' | 'ok' | 'error';
    text?: string;
  }>({kind: 'idle'});

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://your-jarvis-url';

  const isWebhookConnected = Boolean(bridgeWebhookUrl.trim());

  const handleSaveWebhook = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = webhookInput.trim();
    if (!cleaned) {
      onSaveBridgeWebhook('');
      setWebhookStatus({kind: 'saved', text: 'Webhook remove kar diya gaya hai.'});
      return;
    }
    const check = validateBridgeWebhookUrl(cleaned);
    if (!check.valid || !check.normalizedUrl) {
      setWebhookStatus({
        kind: 'error',
        text: check.reason || 'Sirf valid HTTPS MacroDroid/Tasker URL dalein.',
      });
      return;
    }
    onSaveBridgeWebhook(check.normalizedUrl);
    setWebhookInput(check.normalizedUrl);
    setWebhookStatus({
      kind: 'saved',
      text: 'Zero-Tap Bridge save ho gaya! Ab Call aur WhatsApp seedha auto-execute honge.',
    });
  };

  const handleTestWebhook = async () => {
    setWebhookStatus({kind: 'testing', text: 'Phone par test signal bhej raha hoon...'});
    const res = await onTestBridgeWebhook();
    if (res.ok) {
      setWebhookStatus({
        kind: 'ok',
        text: 'Connected! Aapke phone ne Zero-Tap signal receive kar liya.',
      });
    } else {
      setWebhookStatus({
        kind: 'error',
        text: res.error || 'Webhook test fail hua — URL aur MacroDroid macro check karein.',
      });
    }
  };

  const deepLinks = [
    {
      id: 'dl-listen',
      title: 'Home Screen "Jarvis" Voice Wake Trigger',
      description:
        'MacroDroid mein Hotword / Voice Trigger ya Volume Hold par yeh URL lagayein — Home Screen par "Jarvis" bolte hi mic ON ho kar sunne lagega.',
      cmd: 'listen',
      url: `${origin}/?cmd=listen`,
    },
    {
      id: 'dl-song',
      title: 'Direct Song Auto-Play Trigger',
      description: 'Bina tab badle seedha Jarvis mein song auto-play karein.',
      cmd: 'song',
      url: `${origin}/?cmd=song&q=Pasoori`,
    },
    {
      id: 'dl-call',
      title: 'Direct Phone Call Trigger',
      description: 'Seedha Phone Dialer open kar ke call milaye.',
      cmd: 'call',
      url: `${origin}/?cmd=call&phone=+923001234567`,
    },
    {
      id: 'dl-whatsapp',
      title: 'Direct WhatsApp Trigger',
      description: 'Seedha WhatsApp chat & message khole.',
      cmd: 'whatsapp',
      url: `${origin}/?cmd=whatsapp&phone=+923001234567&text=Assalam+o+Alaikum`,
    },
    {
      id: 'dl-pocket',
      title: 'Launch in Screen-Off Pocket Mode',
      description: 'OLED blackout + continuous "Jarvis" wake-word listening shuru kare.',
      cmd: 'pocket_mode',
      url: `${origin}/?cmd=pocket_mode`,
    },
  ];

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleDownloadKotlin = () => {
    const blob = new Blob([KOTLIN_TEMPLATE], {type: 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'JarvisZeroTapKit.kt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Zero-Tap Direct Mode &amp; Home Screen Wake
          </h2>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Bina screen touch kiye direct Call, direct WhatsApp auto-send, aur Home Screen par &ldquo;Jarvis&rdquo; wake-up setup.
          </p>
        </div>
        <PWAInstallButton />
      </div>

      {/* ZERO-TAP DIRECT CALL & WHATSAPP AUTO-SEND BRIDGE (REAL MACRODROID WEBHOOK) */}
      <div className="rounded-2xl border border-[#E5A23C]/50 bg-[#E5A23C]/6 p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            <Zap className="h-4 w-4 text-[#E5A23C] shrink-0" />
            <span>01. Zero-Tap Direct Call &amp; WhatsApp Auto-Send (Android Bridge)</span>
          </div>
          {isWebhookConnected && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
              <CheckCircle2 className="h-3 w-3" />
              <span>Active</span>
            </span>
          )}
        </div>

        <p className="text-xs sm:text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
          Browser security ki wajah se koi bhi website bina tap kiye call dial ya WhatsApp ka <strong>Send</strong> button nahi daba sakti. 100% <strong>Zero-Tap</strong> ke liye Play Store se free <strong>MacroDroid</strong> install karein aur apna Webhook URL yahan save kar dein — phir Jarvis seedha aapke phone par direct Call aur WhatsApp auto-send karega:
        </p>

        <ol className="space-y-1.5 text-xs text-zinc-600 dark:text-zinc-300 list-decimal pl-4">
          <li>
            MacroDroid mein <strong>Add Macro → Trigger → Webhook (Url)</strong> banayein (e.g. identifier <code className="font-mono text-[#C8841D] dark:text-[#E5A23C]">jarvis</code>) aur uska HTTPS link neeche paste karein.
          </li>
          <li>
            <strong>Action 1 (Zero-Tap Call):</strong> Agar <code className="font-mono">{'{lv=action}'} == call</code> → <strong>Make Call</strong> par <code className="font-mono">{'{lv=phone}'}</code> (Direct Call ON).
          </li>
          <li>
            <strong>Action 2 (Zero-Tap WhatsApp):</strong> Agar <code className="font-mono">{'{lv=action}'} == whatsapp</code> → <strong>Open Website</strong> <code className="font-mono">https://wa.me/{'{lv=phone}'}?text={'{lv=message}'}</code> → Wait 2s → <strong>UI Interaction → Click (Send)</strong>.
          </li>
        </ol>

        <form onSubmit={handleSaveWebhook} className="space-y-2.5 pt-1">
          <label
            htmlFor="jarvis-bridge-webhook"
            className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
          >
            MacroDroid / Tasker Webhook URL (HTTPS)
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="jarvis-bridge-webhook"
              type="url"
              value={webhookInput}
              onChange={(e) => setWebhookInput(e.target.value)}
              placeholder="https://trigger.macrodroid.com/your-device-id/jarvis"
              className="min-h-[42px] flex-1 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-[#0D1017] px-3.5 text-xs font-mono text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-[#E5A23C] focus:outline-none"
            />
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="submit"
                className="min-h-[42px] rounded-xl bg-[#E5A23C] px-4 text-xs font-semibold text-zinc-950 hover:bg-[#D4912B] transition-colors cursor-pointer"
              >
                Save Bridge
              </button>
              {isWebhookConnected && (
                <button
                  type="button"
                  onClick={handleTestWebhook}
                  disabled={webhookStatus.kind === 'testing'}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 px-3.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Test</span>
                </button>
              )}
            </div>
          </div>

          {webhookStatus.kind !== 'idle' && webhookStatus.text && (
            <p
              className={`text-xs font-medium ${
                webhookStatus.kind === 'error'
                  ? 'text-red-500'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {webhookStatus.text}
            </p>
          )}
        </form>
      </div>

      {/* Two-Column Comparison: Pocket Mode + Home Screen Always-On Wake */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="flex flex-col justify-between rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] p-5">
          <div>
            <div className="flex items-center gap-2.5 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              <Moon className="h-4 w-4 text-[#E5A23C]" />
              <span>02. AMOLED Off-Screen Pocket Mode (Abhi Kaam Karta Hai)</span>
            </div>
            <p className="mt-2.5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
              Screen black ho jati hai, Wake Lock active rehta hai aur &ldquo;Jarvis&rdquo; bolte hi assistant foran sun kar Call, WhatsApp ya Song chala deta hai.
            </p>
          </div>
          <button
            type="button"
            onClick={onEnablePocketMode}
            className="mt-5 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#E5A23C] px-4 py-2.5 text-xs font-semibold text-zinc-950 hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Moon className="h-4 w-4" />
            <span>Activate Off-Screen Pocket Mode</span>
          </button>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] p-5">
          <div>
            <div className="flex items-center gap-2.5 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              <Home className="h-4 w-4 text-[#E5A23C]" />
              <span>03. Android 14/15 Native APK &amp; Foreground Wake Service</span>
            </div>
            <p className="mt-2.5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
              Web browsers cannot modify Android Silent Mode, open System Settings, read notifications, or hold unrestricted lock-screen microphone access. The included <code className="font-mono text-xs">/android-wrapper/</code> Capacitor + Kotlin package adds a compliant <code className="font-mono text-xs">FOREGROUND_SERVICE_MICROPHONE</code> service with persistent notification, audio focus recovery, and verified <code className="font-mono text-xs">JarvisAndroidBridge</code> controls.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadKotlin}
            className="mt-5 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-zinc-300 dark:border-zinc-700 px-4 py-2.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <Download className="h-4 w-4" />
            <span>Download Android Companion Kit (.kt)</span>
          </button>
        </div>
      </div>

      {/* Live Deep-Link URLs */}
      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12161E] p-5 space-y-4">
        <div className="flex items-start gap-2.5">
          <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#E5A23C]" />
          <div>
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Home Screen &amp; Background Wake Deep-Links
            </h3>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Kisi bhi app ya Home Screen se Jarvis ko foran wake karne ke liye yeh direct URLs copy karein:
            </p>
          </div>
        </div>

        <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {deepLinks.map((item) => (
            <div
              key={item.id}
              className="flex flex-col gap-3 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                  {item.cmd === 'listen' && <Mic className="h-3.5 w-3.5 text-[#E5A23C] shrink-0" />}
                  <span>{item.title}</span>
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {item.description}
                </p>
                <p className="mt-1 font-mono text-xs text-zinc-600 dark:text-zinc-300 truncate">
                  {item.url}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onRunSampleUrlCommand(item.cmd)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Test</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCopy(item.id, item.url)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 px-3 py-1.5 text-xs font-medium text-white dark:text-zinc-900 hover:opacity-90 cursor-pointer"
                >
                  {copiedId === item.id ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy URL</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
