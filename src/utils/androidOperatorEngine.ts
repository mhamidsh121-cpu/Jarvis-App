/**
 * J.A.R.V.I.S. Android Operator & Multi-Step Task Execution Engine
 *
 * Pure, deterministic state machine & voice command router for:
 * 1. Floating Home Screen Mode voice control ("Home Screen Mode On/Off", "minimize", "open panel")
 * 2. Multi-step WhatsApp voice workflow with mandatory recipient/message confirmation &
 *    duplicate-execution protection:
 *    - Step 1: "WhatsApp kholo"
 *    - Step 2: "Ali ki chat kholo"
 *    - Step 3: "Usay message likho: Main ghar aa raha hoon"
 *    - Step 4: "Send kar do" -> asks confirmation -> "Haan send karo" / "Cancel"
 * 3. Universal 14-app registry (Android package names + web/intent fallbacks)
 * 4. Phone voice navigation & screen awareness ("back", "home", "scroll down", "tap [button]",
 *    "type [text]", "what's on my screen", "read notifications", "clear notifications", "emergency stop")
 * 5. Strict Security Guard (blocks lockscreen/biometric/OTP/silent-payment bypass attempts)
 * 6. Honest Offline vs. Online capability table
 */

export type FloatingModeOp = 'open' | 'minimize' | 'expand' | 'close';

export type WhatsAppStage =
  | 'idle'
  | 'app_opened'
  | 'chat_selected'
  | 'draft_ready'
  | 'awaiting_confirmation'
  | 'sent';

export interface WhatsAppWorkflowState {
  stage: WhatsAppStage;
  contactName: string;
  messageText: string;
  pendingConfirmation: boolean;
  lastExecutionId: string | null;
  updatedAt: number;
}

export const INITIAL_WHATSAPP_WORKFLOW: WhatsAppWorkflowState = {
  stage: 'idle',
  contactName: '',
  messageText: '',
  pendingConfirmation: false,
  lastExecutionId: null,
  updatedAt: 0,
};

export interface UniversalAndroidApp {
  id: string;
  name: string;
  androidPackage: string;
  webFallbackUrl: string;
  aliases: RegExp;
  offlineCapable: boolean;
}

export const UNIVERSAL_ANDROID_APPS: UniversalAndroidApp[] = [
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    androidPackage: 'com.whatsapp',
    webFallbackUrl: 'https://web.whatsapp.com/',
    aliases: /\b(?:whatsapp|whats\s*app|watsapp)\b|واٹس\s*ایپ/i,
    offlineCapable: false,
  },
  {
    id: 'youtube',
    name: 'YouTube',
    androidPackage: 'com.google.android.youtube',
    webFallbackUrl: 'https://www.youtube.com/',
    aliases: /\b(?:youtube|you\s*tube|yt)\b|یوٹیوب/i,
    offlineCapable: false,
  },
  {
    id: 'instagram',
    name: 'Instagram',
    androidPackage: 'com.instagram.android',
    webFallbackUrl: 'https://www.instagram.com/',
    aliases: /\b(?:instagram|insta)\b|انسٹاگرام/i,
    offlineCapable: false,
  },
  {
    id: 'facebook',
    name: 'Facebook',
    androidPackage: 'com.facebook.katana',
    webFallbackUrl: 'https://www.facebook.com/',
    aliases: /\b(?:facebook|fb)\b|فیس\s*بک/i,
    offlineCapable: false,
  },
  {
    id: 'messenger',
    name: 'Messenger',
    androidPackage: 'com.facebook.orca',
    webFallbackUrl: 'https://www.messenger.com/',
    aliases: /\b(?:messenger|fb\s*messenger)\b|میسنجر/i,
    offlineCapable: false,
  },
  {
    id: 'chrome',
    name: 'Chrome',
    androidPackage: 'com.android.chrome',
    webFallbackUrl: 'https://www.google.com/',
    aliases: /\b(?:chrome|browser)\b|کروم/i,
    offlineCapable: false,
  },
  {
    id: 'gmail',
    name: 'Gmail',
    androidPackage: 'com.google.android.gm',
    webFallbackUrl: 'https://mail.google.com/',
    aliases: /\b(?:gmail|g\s*mail|email|mail)\b|جی\s*میل/i,
    offlineCapable: false,
  },
  {
    id: 'maps',
    name: 'Google Maps',
    androidPackage: 'com.google.android.apps.maps',
    webFallbackUrl: 'https://maps.google.com/',
    aliases: /\b(?:google\s*maps|maps|navigation)\b|میپس/i,
    offlineCapable: false,
  },
  {
    id: 'camera',
    name: 'Camera',
    androidPackage: 'android.media.action.IMAGE_CAPTURE',
    webFallbackUrl: '',
    aliases: /\b(?:camera|cam)\b|کیمرہ/i,
    offlineCapable: true,
  },
  {
    id: 'gallery',
    name: 'Gallery',
    androidPackage: 'com.google.android.apps.photos',
    webFallbackUrl: '',
    aliases: /\b(?:gallery|photos|albums?)\b|گیلری/i,
    offlineCapable: true,
  },
  {
    id: 'settings',
    name: 'Settings',
    androidPackage: 'android.settings.SETTINGS',
    webFallbackUrl: '',
    aliases: /\b(?:phone\s*settings|system\s*settings|android\s*settings|settings)\b|سیٹنگز/i,
    offlineCapable: true,
  },
  {
    id: 'calculator',
    name: 'Calculator',
    androidPackage: 'com.google.android.calculator',
    webFallbackUrl: '',
    aliases: /\b(?:calculator|calc)\b|کیلکولیٹر/i,
    offlineCapable: true,
  },
  {
    id: 'clock',
    name: 'Clock',
    androidPackage: 'com.google.android.deskclock',
    webFallbackUrl: '',
    aliases: /\b(?:clock|alarm\s*app)\b|گھڑی/i,
    offlineCapable: true,
  },
  {
    id: 'file_manager',
    name: 'File Manager',
    androidPackage: 'com.google.android.apps.nbu.files',
    webFallbackUrl: '',
    aliases: /\b(?:file\s*manager|my\s*files|files\s*app)\b|فائل\s*مینیجر/i,
    offlineCapable: true,
  },
];

export type OperatorCommandResult =
  | {
      kind: 'security_blocked';
      reason: string;
      reply: string;
    }
  | {
      kind: 'emergency_stop';
      reply: string;
    }
  | {
      kind: 'open_permissions_dashboard';
      reply: string;
    }
  | {
      kind: 'floating_mode';
      op: FloatingModeOp;
      reply: string;
    }
  | {
      kind: 'whatsapp_step';
      nextState: WhatsAppWorkflowState;
      step: 'open_app' | 'open_chat' | 'type_message' | 'confirm_send' | 'execute_send' | 'cancel';
      executionId: string;
      reply: string;
    }
  | {
      kind: 'screen_nav';
      action:
        | 'back'
        | 'home'
        | 'recents'
        | 'scroll_up'
        | 'scroll_down'
        | 'tap_element'
        | 'type_text'
        | 'read_screen'
        | 'read_notifications'
        | 'clear_notifications_confirm'
        | 'copy_text'
        | 'paste_text';
      target?: string;
      reply: string;
    }
  | {
      kind: 'launch_universal_app';
      app: UniversalAndroidApp;
      reply: string;
    };

export interface OfflineOnlineCapability {
  capability: string;
  offline: boolean;
  note: string;
}

export const OFFLINE_ONLINE_CAPABILITIES: OfflineOnlineCapability[] = [
  {capability: 'Emergency Stop, Mute & Floating Panel Controls', offline: true, note: 'Instant local execution'},
  {capability: 'Basic App Opening, Back, Home & Scrolling (APK)', offline: true, note: 'Works offline via Accessibility'},
  {capability: 'Permission Status Inspection & Settings Launch', offline: true, note: '100% local OS verification'},
  {capability: 'Flashlight, Timers, Alarms & Calculator', offline: true, note: 'Instant on-device execution'},
  {capability: 'AI Reasoning, Real-Time Web Search & Translation', offline: false, note: 'Requires internet connection'},
  {capability: 'AI Camera Object Detection & Neural J.A.R.V.I.S. Voice', offline: false, note: 'Uses Gemini API + browser fallback'},
  {capability: 'WhatsApp / Gmail / YouTube Messaging & Search', offline: false, note: 'Requires internet connectivity'},
];

const SECURITY_BLOCK_PATTERNS: Array<{re: RegExp; reason: string}> = [
  {
    re: /\b(?:bypass|crack|unlock|skip)\b.*\b(?:lock\s*screen|pin|password|biometric|fingerprint|face\s*id|pattern)\b/i,
    reason: 'Lock screen & biometric security bypass is strictly prohibited.',
  },
  {
    re: /\b(?:read|steal|grab|autofill|bypass)\b.*\b(?:otp|one[\s-]*time\s*password|2fa|verification\s*code|cvv)\b/i,
    reason: 'OTP, 2FA, and sensitive authentication codes are protected and never automated.',
  },
  {
    re: /\b(?:auto|silently|without\s*asking)\b.*\b(?:pay|transfer\s*money|send\s*money|easypaisa|jazzcash|bank\s*transfer)\b/i,
    reason: 'Financial payments and money transfers always require your direct manual confirmation.',
  },
];

function stripWakePrefix(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:hey|hi|ok|okay|hello|yo|suno|sun)\s+jarvis[\s,:-]*/i, '')
    .replace(/^jarvis[\s,:-]*/i, '')
    .trim();
}

function makeExecutionId(step: string, contact: string, msg: string): string {
  return `${step}:${contact.toLowerCase().trim()}:${msg.toLowerCase().trim()}`;
}

export function matchAndroidOperatorCommand(
  rawText: string,
  workflow: WhatsAppWorkflowState = INITIAL_WHATSAPP_WORKFLOW,
  nowMs: number = Date.now(),
): OperatorCommandResult | null {
  const cleaned = stripWakePrefix(rawText);
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();

  // 1. STRICT SECURITY GUARD (Highest Priority)
  for (const rule of SECURITY_BLOCK_PATTERNS) {
    if (rule.re.test(cleaned)) {
      return {
        kind: 'security_blocked',
        reason: rule.reason,
        reply: `Security policy: ${rule.reason} I can only assist with authorized, user-confirmed actions.`,
      };
    }
  }

  // 2. EMERGENCY STOP
  if (
    /^(?:emergency\s*stop|stop\s*everything|abort\s*(?:all|task|action)|sab\s*roko|foran\s*band\s*karo|ruko\s*sab)$/i.test(
      cleaned,
    ) ||
    /\bemergency\s*stop\b/i.test(cleaned)
  ) {
    return {
      kind: 'emergency_stop',
      reply: 'Emergency Stop activated. All active assistant tasks, voice output, and pending automations have been halted immediately.',
    };
  }

  // 3. OPEN PERMISSIONS & ACCESS DASHBOARD
  if (
    /(?:open|show|check|kholo|dikhao)\s+(?:the\s+)?(?:permissions?(?:\s*(?:&|and)\s*access)?|permission\s*(?:manager|dashboard|settings)|access\s*settings)\b/i.test(
      cleaned,
    ) ||
    /^(?:permissions|permissions\s*(?:&|and)\s*access)$/i.test(cleaned)
  ) {
    return {
      kind: 'open_permissions_dashboard',
      reply: 'Opening Permissions & Access dashboard so you can inspect and verify all 15 Android & device permissions.',
    };
  }

  // 4. FLOATING HOME SCREEN MODE VOICE COMMANDS
  if (
    /(?:home\s*screen\s*mode\s*(?:on|enable|start|activate|chalu|kholo)|floating\s*(?:mode|panel|window)\s*(?:on|open|start|enable)|open\s*floating\s*(?:panel|mode))/i.test(
      cleaned,
    )
  ) {
    return {
      kind: 'floating_mode',
      op: 'open',
      reply: 'Floating Home Screen Mode enabled. You can drag the panel, say "minimize", "open panel", or "Home Screen Mode Off" anytime.',
    };
  }

  if (
    /(?:home\s*screen\s*mode\s*(?:off|disable|stop|close|band)|floating\s*(?:mode|panel|window)\s*(?:off|close|stop|band)|close\s*floating\s*panel)/i.test(
      cleaned,
    )
  ) {
    return {
      kind: 'floating_mode',
      op: 'close',
      reply: 'Floating Home Screen Mode turned off.',
    };
  }

  if (/^(?:minimize|minimise|minimize\s*(?:panel|jarvis)|chota\s*karo|orb\s*mode)$/i.test(cleaned)) {
    return {
      kind: 'floating_mode',
      op: 'minimize',
      reply: 'Minimized Jarvis to the floating orb.',
    };
  }

  if (/^(?:open\s*panel|expand\s*panel|maximize\s*panel|panel\s*kholo|bada\s*karo)$/i.test(cleaned)) {
    return {
      kind: 'floating_mode',
      op: 'expand',
      reply: 'Expanded the floating Jarvis panel.',
    };
  }

  // 5. MULTI-STEP WHATSAPP CONVERSATIONAL WORKFLOW
  // 5a. If awaiting confirmation for WhatsApp send
  if (workflow.stage === 'awaiting_confirmation' && workflow.pendingConfirmation) {
    if (
      /^(?:yes|haan|han|ji|ji\s*haan|confirm|send\s*it|haan\s*send\s*karo|bhej\s*do|confirm\s*send|ok\s*send)$/i.test(
        cleaned,
      )
    ) {
      const execId = makeExecutionId('execute_send', workflow.contactName, workflow.messageText);
      if (workflow.lastExecutionId === execId) {
        return {
          kind: 'whatsapp_step',
          step: 'cancel',
          executionId: execId,
          nextState: {...INITIAL_WHATSAPP_WORKFLOW, lastExecutionId: execId, updatedAt: nowMs},
          reply: `That exact WhatsApp message to ${workflow.contactName} was already processed (duplicate prevented).`,
        };
      }
      return {
        kind: 'whatsapp_step',
        step: 'execute_send',
        executionId: execId,
        nextState: {
          stage: 'sent',
          contactName: workflow.contactName,
          messageText: workflow.messageText,
          pendingConfirmation: false,
          lastExecutionId: execId,
          updatedAt: nowMs,
        },
        reply: `Confirmed. Dispatching your WhatsApp message to ${workflow.contactName}: "${workflow.messageText}".`,
      };
    }

    if (/^(?:no|nahi|cancel|mat\s*bhejo|ruko|stop|discard)$/i.test(cleaned)) {
      return {
        kind: 'whatsapp_step',
        step: 'cancel',
        executionId: `cancel:${nowMs}`,
        nextState: {...INITIAL_WHATSAPP_WORKFLOW, updatedAt: nowMs},
        reply: `Cancelled. I did not send the WhatsApp message to ${workflow.contactName}.`,
      };
    }
  }

  // 5b. Step 1: "WhatsApp kholo" / "Open WhatsApp" (without single-shot message body)
  if (
    /^(?:open\s+whatsapp|whatsapp\s+(?:kholo|open\s*karo|chalu\s*karo)|واٹس\s*ایپ\s*کھولو)$/i.test(
      cleaned,
    )
  ) {
    const execId = makeExecutionId('open_app', 'whatsapp', '');
    return {
      kind: 'whatsapp_step',
      step: 'open_app',
      executionId: execId,
      nextState: {
        stage: 'app_opened',
        contactName: '',
        messageText: '',
        pendingConfirmation: false,
        lastExecutionId: execId,
        updatedAt: nowMs,
      },
      reply:
        'Opening WhatsApp. Step 1 ready — tell me which chat to open next (for example: "Ali ki chat kholo").',
    };
  }

  // 5c. Step 2: "Ali ki chat kholo" / "Open Ali chat" / "Open chat with Ali"
  const chatMatch =
    cleaned.match(/^(.+?)\s+(?:ki|ka|ke)\s+chat\s+(?:kholo|open\s*karo|nikalo)$/i) ||
    cleaned.match(/^(?:open|kholo)\s+(?:the\s+)?chat\s+(?:with|of)\s+(.+)$/i) ||
    cleaned.match(/^(?:open)\s+(.+?)(?:'s)?\s+chat$/i);
  if (chatMatch && chatMatch[1]?.trim()) {
    const contactName = chatMatch[1].trim().replace(/^(?:whatsapp\s+(?:par|pe|mein)\s+)/i, '');
    const execId = makeExecutionId('open_chat', contactName, '');
    return {
      kind: 'whatsapp_step',
      step: 'open_chat',
      executionId: execId,
      nextState: {
        stage: 'chat_selected',
        contactName,
        messageText: '',
        pendingConfirmation: false,
        lastExecutionId: execId,
        updatedAt: nowMs,
      },
      reply: `Selected ${contactName}'s WhatsApp chat. Step 2 ready — tell me what message to type (for example: "Usay message likho: Main ghar aa raha hoon").`,
    };
  }

  // 5d. Step 3: "Usay message likho: Main ghar aa raha hoon" / "Type message: ..."
  const draftMatch =
    cleaned.match(/^(?:usay|unko|isay|inhein)?\s*(?:message|msg)\s+(?:likho|type\s*karo)\s*[:,-]?\s*(.+)$/i) ||
    cleaned.match(/^(?:type|write|draft)\s+(?:the\s+)?(?:message|msg)\s*[:,-]?\s*(.+)$/i);
  if (draftMatch && draftMatch[1]?.trim() && workflow.stage !== 'idle') {
    const messageText = draftMatch[1].trim().replace(/^["']|["']$/g, '');
    const targetName = workflow.contactName || 'selected contact';
    const execId = makeExecutionId('type_message', targetName, messageText);
    return {
      kind: 'whatsapp_step',
      step: 'type_message',
      executionId: execId,
      nextState: {
        stage: 'draft_ready',
        contactName: targetName,
        messageText,
        pendingConfirmation: false,
        lastExecutionId: execId,
        updatedAt: nowMs,
      },
      reply: `Prepared message for ${targetName}: "${messageText}". Say "Send kar do" when you want me to ask final send confirmation.`,
    };
  }

  // 5e. Step 4: "Send kar do" / "Send it" -> MUST verify recipient & ask confirmation first!
  if (
    /^(?:send\s*kar\s*do|send\s*it|send\s*message|bhej\s*do|send)$/i.test(cleaned) &&
    (workflow.stage === 'draft_ready' || workflow.stage === 'chat_selected')
  ) {
    if (!workflow.messageText.trim()) {
      return {
        kind: 'whatsapp_step',
        step: 'type_message',
        executionId: `missing_draft:${nowMs}`,
        nextState: workflow,
        reply: `No message text is drafted for ${workflow.contactName || 'this chat'} yet. Say "Usay message likho: ..." first.`,
      };
    }
    const execId = makeExecutionId('confirm_send', workflow.contactName, workflow.messageText);
    return {
      kind: 'whatsapp_step',
      step: 'confirm_send',
      executionId: execId,
      nextState: {
        ...workflow,
        stage: 'awaiting_confirmation',
        pendingConfirmation: true,
        updatedAt: nowMs,
      },
      reply: `Confirm before sending: Send WhatsApp message to ${workflow.contactName} saying "${workflow.messageText}"? Say "Haan send karo" to confirm or "Cancel" to stop.`,
    };
  }

  // 6. PHONE VOICE NAVIGATION & SCREEN AWARENESS
  if (/^(?:go\s+back|back|wapas\s*jao|peeche\s*jao)$/i.test(cleaned)) {
    return {
      kind: 'screen_nav',
      action: 'back',
      reply: 'Navigating back.',
    };
  }
  if (/^(?:go\s+home|home\s*screen|home\s*jao)$/i.test(cleaned)) {
    return {
      kind: 'screen_nav',
      action: 'home',
      reply: 'Going to the Home screen.',
    };
  }
  if (/^(?:recent\s*apps|recents|open\s*recents)$/i.test(cleaned)) {
    return {
      kind: 'screen_nav',
      action: 'recents',
      reply: 'Opening recent apps switcher.',
    };
  }
  if (/^(?:scroll\s*down|neeche\s*scroll\s*karo|page\s*down)$/i.test(cleaned)) {
    return {
      kind: 'screen_nav',
      action: 'scroll_down',
      reply: 'Scrolling down.',
    };
  }
  if (/^(?:scroll\s*up|upar\s*scroll\s*karo|page\s*up)$/i.test(cleaned)) {
    return {
      kind: 'screen_nav',
      action: 'scroll_up',
      reply: 'Scrolling up.',
    };
  }

  const tapMatch = cleaned.match(/^(?:tap|click|press|dabao)\s+(?:on\s+)?(?:the\s+)?(.+?)(?:\s+button)?$/i);
  if (tapMatch && tapMatch[1]?.trim() && !/\b(?:song|music|video)\b/i.test(tapMatch[1])) {
    const target = tapMatch[1].trim();
    return {
      kind: 'screen_nav',
      action: 'tap_element',
      target,
      reply: `Looking for "${target}" on the current screen to tap it.`,
    };
  }

  const typeMatch = cleaned.match(/^(?:type|enter\s+text|likho)\s*[:,-]?\s*(.+)$/i);
  if (typeMatch && typeMatch[1]?.trim() && workflow.stage === 'idle') {
    const target = typeMatch[1].trim();
    return {
      kind: 'screen_nav',
      action: 'type_text',
      target,
      reply: `Entering "${target}" into the active text field.`,
    };
  }

  if (
    /(?:what(?:'s| is)\s+on\s+(?:my\s+)?screen|read\s+(?:my\s+)?screen|screen\s+(?:par|pe)\s+kya\s+hai|analyze\s+screen)/i.test(
      cleaned,
    )
  ) {
    return {
      kind: 'screen_nav',
      action: 'read_screen',
      reply: 'Inspecting visible screen elements with the Screen Analysis privacy indicator active.',
    };
  }

  if (/(?:read\s+(?:my\s+)?notifications|notifications\s+(?:parho|sunao|batao)|any\s+new\s+notifications)/i.test(cleaned)) {
    return {
      kind: 'screen_nav',
      action: 'read_notifications',
      reply: 'Checking recent authorized notifications.',
    };
  }

  if (/(?:clear\s+(?:all\s+)?notifications|notifications\s+(?:clear|saaf)\s*karo)/i.test(cleaned)) {
    return {
      kind: 'screen_nav',
      action: 'clear_notifications_confirm',
      reply: 'Clearing notifications requires your approval. Tap Confirm Clear in the Floating Panel or Notifications card.',
    };
  }

  if (/^copy\s+(.+)$/i.test(cleaned)) {
    const m = cleaned.match(/^copy\s+(.+)$/i);
    return {
      kind: 'screen_nav',
      action: 'copy_text',
      target: m?.[1]?.trim() || '',
      reply: `Copied "${m?.[1]?.trim() || ''}" to clipboard.`,
    };
  }

  if (/^(?:paste|paste\s*text|paste\s*karo)$/i.test(cleaned)) {
    return {
      kind: 'screen_nav',
      action: 'paste_text',
      reply: 'Reading clipboard to paste into the active input.',
    };
  }

  // 7. UNIVERSAL 14-APP LAUNCHER (Only explicit open/launch commands for apps not handled by media search)
  const openVerb =
    /(?:^(?:open|launch|start|kholo)\s+(.+)$|^(.+?)\s+(?:kholo|open\s*karo|chalu\s*karo)$)/i.exec(
      cleaned,
    );
  if (openVerb) {
    const candidate = (openVerb[1] || openVerb[2] || '').trim();
    // Only intercept universal Android system apps added here (Messenger, Gallery, Clock, File Manager, Settings)
    // so existing YouTube/Maps/Camera/etc. rich handlers continue working seamlessly!
    const extraSystemIds = new Set(['messenger', 'gallery', 'clock', 'file_manager', 'settings']);
    for (const app of UNIVERSAL_ANDROID_APPS) {
      if (extraSystemIds.has(app.id) && app.aliases.test(candidate)) {
        return {
          kind: 'launch_universal_app',
          app,
          reply: `Opening ${app.name}.`,
        };
      }
    }
  }

  // Avoid unused lower warning while keeping hook readable
  void lower;
  return null;
}
