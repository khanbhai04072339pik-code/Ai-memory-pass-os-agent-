import { UNIVERSAL_APP_REGISTRY } from './appRegistry';
import type { CrossAppStepType } from './androidBridge';
import type { ActiveDrawerSheet, TargetApp } from '../types';

export interface InAppNavigationIntent {
  sheet?: ActiveDrawerSheet;
  focusSection?: 'voice' | 'android' | 'theme';
  mediaQuery?: string;
  appQuery?: string;
  highlightedApp?: TargetApp;
  toggleApp?: { app: TargetApp; enabled: boolean };
  toggleSetting?: {
    key: 'securityShieldAlwaysOn' | 'callSecretaryEnabled';
    enabled: boolean;
  };
  setTheme?: 'light' | 'dark';
  assistantReply: string;
}

export interface CrossAppStepIntent {
  stepType: CrossAppStepType;
  appName?: TargetApp;
  targetLabel?: string;
  assistantReply: string;
}

const APP_ALIASES: Array<{ keywords: string[]; app: TargetApp }> = [
  { keywords: ['zomato', 'जोमैटो'], app: 'Zomato' },
  { keywords: ['swiggy', 'स्विगी'], app: 'Swiggy' },
  { keywords: ['domino', 'dominos'], app: "Domino's Pizza" },
  { keywords: ['mcdonald', 'mcdonalds'], app: "McDonald's" },
  { keywords: ['blinkit', 'ब्लिंकिट'], app: 'Blinkit' },
  { keywords: ['zepto', 'ज़ेप्टो'], app: 'Zepto' },
  { keywords: ['instamart'], app: 'Instamart (Swiggy)' },
  { keywords: ['bigbasket'], app: 'BigBasket' },
  { keywords: ['ola', 'ओला'], app: 'Ola' },
  { keywords: ['uber', 'उबर'], app: 'Uber' },
  { keywords: ['rapido', 'रैपिडो'], app: 'Rapido' },
  { keywords: ['irctc'], app: 'IRCTC Rail Connect' },
  { keywords: ['makemytrip', 'mmt'], app: 'MakeMyTrip' },
  { keywords: ['amazon', 'अमेज़न'], app: 'Amazon' },
  { keywords: ['flipkart', 'फ्लिपकार्ट'], app: 'Flipkart' },
  { keywords: ['myntra'], app: 'Myntra' },
  { keywords: ['meesho'], app: 'Meesho' },
  { keywords: ['phonepe', 'फोनपे'], app: 'PhonePe' },
  { keywords: ['gpay', 'google pay'], app: 'Google Pay (GPay)' },
  { keywords: ['paytm', 'पेटीएम'], app: 'Paytm' },
  { keywords: ['bhim'], app: 'BHIM UPI' },
  { keywords: ['youtube', 'yt', 'यूट्यूब'], app: 'YouTube' },
  { keywords: ['instagram', 'insta', 'इंस्टाग्राम', 'इंस्टा'], app: 'Instagram' },
  { keywords: ['whatsapp', 'wa', 'व्हाट्सएप'], app: 'WhatsApp' },
  { keywords: ['telegram'], app: 'Telegram' },
  { keywords: ['spotify'], app: 'Spotify' },
  { keywords: ['netflix'], app: 'Netflix' },
  { keywords: ['hotstar'], app: 'Disney+ Hotstar' },
  { keywords: ['truecaller'], app: 'Truecaller' },
  { keywords: ['facebook', 'fb'], app: 'Facebook' },
  { keywords: ['twitter', 'x app'], app: 'Twitter (X)' },
  { keywords: ['chrome'], app: 'Chrome' },
  { keywords: ['gmail'], app: 'Gmail' },
  { keywords: ['google maps', 'maps'], app: 'Google Maps' },
  { keywords: ['calendar'], app: 'Google Calendar' },
  { keywords: ['chatgpt'], app: 'ChatGPT' },
  { keywords: ['gemini'], app: 'Gemini' },
  { keywords: ['lovable'], app: 'Lovable' },
];

export function matchRegistryAppName(text: string): TargetApp | null {
  const lower = text.toLowerCase();
  for (const alias of APP_ALIASES) {
    for (const kw of alias.keywords) {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`(^|\\s)${escaped}(\\s|$|[,.!?])`, 'i').test(lower)) {
        return alias.app;
      }
    }
  }
  for (const entry of UNIVERSAL_APP_REGISTRY) {
    const clean = entry.name.toLowerCase();
    if (lower.includes(clean)) return entry.name;
  }
  return null;
}

const NAV_WORDS_RE =
  /(khol|khul|open|dikha|le\s*chalo|le\s*jao|bhej|chalo|jao|paas|pas|setting|settings|change|badal|badalni|nikal|nikalo|switch|toggle|turn|kar\s*do|kro|karo|on\b|off\b|band|chalu|disable|enable|सैटिंग|सेटिंग|खोल|ले\s*चलो|दिखा|निकाल|बदल|बंद|चालू)/i;

const TOGGLE_OFF_RE = /\b(off|band|disable|mute|roko|band\s*kar|hatado|बंद)\b/i;
const TOGGLE_ON_RE = /\b(on|chalu|enable|start|shuru|activate|चालू)\b/i;

/**
 * Instant zero-latency detector for clear Hindi / Hinglish / English UI navigation,
 * switch toggles, and live cross-app step controls.
 */
export function detectDirectInAppOrStepCommand(
  rawText: string
):
  | { kind: 'in_app'; intent: InAppNavigationIntent }
  | { kind: 'cross_app_step'; step: CrossAppStepIntent }
  | null {
  const text = rawText.trim();
  if (!text) return null;
  const lower = text.toLowerCase();

  // 1. Live Cross-App Controls across all 58 apps (search, tap/click, scroll, go back, seek +10s/-10s, reels, read screen)
  const mentionedApp = matchRegistryAppName(text) || undefined;

  if (
    /((10\s*(sec|second|seconds|सेकंड|सेकेंड))|(aage|age|आगे)\s*(badh|badho|badhao|badha|kar|karo|kro|jao)|(forward|skip)\s*(10|kar|karo)?)/i.test(
      lower
    ) &&
    !/(peeche|piche|back|rewind|पीछे)/i.test(lower)
  ) {
    return {
      kind: 'cross_app_step',
      step: {
        stepType: 'seek_forward_10s',
        ...(mentionedApp ? { appName: mentionedApp } : {}),
        assistantReply: 'मैं 10 सेकंड आगे बढ़ा रहा हूँ।',
      },
    };
  }

  if (
    /(10\s*(sec|second|seconds|सेकंड|सेकेंड)|peeche|piche|rewind|back\s*10|पीछे)/i.test(lower) &&
    /(peeche|piche|back|rewind|पीछे)/i.test(lower) &&
    !/\b(back\s*(jao|karo|kar|button|chalo)|go\s*back|peeche\s*jao|piche\s*jao|वापस\s*जाओ)\b/i.test(lower)
  ) {
    return {
      kind: 'cross_app_step',
      step: {
        stepType: 'seek_backward_10s',
        ...(mentionedApp ? { appName: mentionedApp } : {}),
        assistantReply: 'मैं 10 सेकंड पीछे कर रहा हूँ।',
      },
    };
  }

  if (
    /^(back\s*(jao|karo|kar|ho|chalo)?|go\s*back|peeche\s*jao|piche\s*jao|वापस\s*(जाओ|चलो)|पीछे\s*जाओ)$/i.test(
      lower
    )
  ) {
    return {
      kind: 'cross_app_step',
      step: {
        stepType: 'go_back',
        ...(mentionedApp ? { appName: mentionedApp } : {}),
        assistantReply: 'मैं वापस बैक कर रहा हूँ।',
      },
    };
  }

  if (
    /^((isko|ise|ye|yeh|video|episode|pehla|first|serial|show)\s*)?(chalu|chalao|play|start|laga)\s*(kar|karo|kro|do|de)?$/i.test(
      lower
    ) ||
    /\b(episode|chalu\s*karo?|chalao|play\s*karo?|first\s*video)\b/i.test(lower)
  ) {
    return {
      kind: 'cross_app_step',
      step: {
        stepType: 'tap_target',
        ...(mentionedApp ? { appName: mentionedApp } : {}),
        targetLabel: text,
        assistantReply: 'मैं यह चालू करने की कोशिश कर रहा हूँ।',
      },
    };
  }

  if (/(instagram|insta).*reel|reel.*(khol|open|chala|dikha)/i.test(lower)) {
    return {
      kind: 'cross_app_step',
      step: {
        stepType: 'open_reels',
        appName: 'Instagram',
        assistantReply: 'मैं Instagram Reels खोल रहा हूँ।',
      },
    };
  }

  if (
    /(neeche|niche|down|नीचे)\s*(thoda\s*)?scroll(\s*(kar|karo|kro|kar\s*do|करो))?|^scroll\s*(down|neeche|niche)$/i.test(
      lower
    )
  ) {
    return {
      kind: 'cross_app_step',
      step: {
        stepType: 'scroll_down',
        ...(mentionedApp ? { appName: mentionedApp } : {}),
        assistantReply: 'मैं नीचे स्क्रॉल कर रहा हूँ।',
      },
    };
  }

  if (
    /(oopar|upar|up|ऊपर)\s*(thoda\s*)?scroll(\s*(kar|karo|kro|kar\s*do|करो))?|^scroll\s*(up|oopar|upar)$/i.test(
      lower
    )
  ) {
    return {
      kind: 'cross_app_step',
      step: {
        stepType: 'scroll_up',
        ...(mentionedApp ? { appName: mentionedApp } : {}),
        assistantReply: 'मैं ऊपर स्क्रॉल कर रहा हूँ।',
      },
    };
  }

  if (/(screen\s*(padh|read|batao)|screen\s*par\s*kya|स्क्रीन\s*पढ़ो)/i.test(lower)) {
    return {
      kind: 'cross_app_step',
      step: {
        stepType: 'read_screen',
        ...(mentionedApp ? { appName: mentionedApp } : {}),
        assistantReply: 'मैं स्क्रीन पढ़कर बता रहा हूँ।',
      },
    };
  }

  const tapMatch = /^(?:click|tap|dabao|दबाओ|क्लिक\s*करो?)\s+(?:on\s+|par\s+|pe\s+)?(.+)$/i.exec(
    text
  );
  if (tapMatch?.[1]?.trim()) {
    const cleanTarget = tapMatch[1]
      .replace(/\b(button|par|pe|karo|kro|kar\s*do|please|बटन|पर|करो)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleanTarget) {
      return {
        kind: 'cross_app_step',
        step: {
          stepType: 'tap_target',
          ...(mentionedApp ? { appName: mentionedApp } : {}),
          targetLabel: cleanTarget,
          assistantReply: `मैं "${cleanTarget}" पर क्लिक करने की कोशिश कर रहा हूँ।`,
        },
      };
    }
  }

  if (
    /\b(search|सर्च)\b/i.test(lower) &&
    !/\b(web|google\s*search|ai\s*search)\b/i.test(lower) &&
    !(mentionedApp && /\b(khol|open|khul)\b/i.test(lower))
  ) {
    const cleanQuery = text
      .replace(/\b(search|karo|kro|kar\s*do|for|in|on|par|pe|mein|me|please|सर्च|करो|में|पर)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleanQuery && cleanQuery.length >= 2) {
      return {
        kind: 'cross_app_step',
        step: {
          stepType: 'search_query',
          ...(mentionedApp ? { appName: mentionedApp } : {}),
          targetLabel: cleanQuery,
          assistantReply: `मैं "${cleanQuery}" सर्च कर रहा हूँ।`,
        },
      };
    }
  }

  if (!NAV_WORDS_RE.test(lower)) {
    return null;
  }

  // 2. Voice / TTS Settings
  if (
    /(voice|awaz|aawaz|tts|speaker|आवाज़|आवाज|वॉइस)/i.test(lower) &&
    /(badal|change|setting|settings|ke\s*paas|le\s*chalo|khol|select|choose|test|बदल|सेटिंग|खोल)/i.test(
      lower
    )
  ) {
    return {
      kind: 'in_app',
      intent: {
        sheet: 'agent-settings',
        focusSection: 'voice',
        assistantReply:
          'Aapko **Voice Settings** par le gaya hoon. Yahan se aap language aur apni pasand ki AI voice choose aur test kar sakte hain.',
      },
    };
  }

  // 3. Code Vault / API Key Vault (user scope)
  if (
    /(code\s*vault|key\s*vault|code\s*value|api\s*key\s*vault|code\s*snippet\s*vault|कोड\s*वॉल्ट|की\s*वॉल्ट)/i.test(
      lower
    ) &&
    /(khol|open|nikal|dikha|le\s*chalo|jao|value|खोल|निकाल)/i.test(lower)
  ) {
    return {
      kind: 'in_app',
      intent: {
        sheet: 'code-vault',
        assistantReply:
          '**Code Vault** khol diya hai. Yahan aapke saved code snippets dikhenge (Super-Admin API Key Vault sirf Founder Admin Dashboard mein available hota hai).',
      },
    };
  }

  // 4. Saved Photos / Media Vault (Avoid hijacking "photo banao" AI image generation prompts!)
  const isImageGenPrompt = /(banao|banado|bana\s*do|generate|create|draw|design|paint|बनाओ|बना\s*दो)/i.test(
    lower
  );
  if (
    !isImageGenPrompt &&
    /(photo|photos|tasveer|image|media|video|gallery|फोटो|तस्वीर|मीडिया)/i.test(lower) &&
    /(nikal|nikalo|meri|saved|purani|vault|dikha|ke\s*paas|le\s*chalo|khol|खोल|निकाल|ले\s*चलो)/i.test(
      lower
    )
  ) {
    const cleaned = text
      .replace(
        /\b(meri|mera|ye|yeh|woh|wo|saved|purani|photo|photos|tasveer|image|media|vault|nikal|nikalo|dikhao|dikha|do|khol|kholo|open|ke|paas|pas|le|chalo|jao|please)\b/gi,
        ' '
      )
      .replace(/\s+/g, ' ')
      .trim();
    return {
      kind: 'in_app',
      intent: {
        sheet: 'media-vault',
        mediaQuery: cleaned,
        assistantReply: cleaned
          ? `**Media Vault** khol diya hai aur "${cleaned}" se related saved media filter kar diya hai.`
          : '**Media Vault** khol diya hai. Yahan aapki sabhi saved photos aur media files hain.',
      },
    };
  }

  // 5. 58-App Hub Navigation & Per-App Toggle
  const matchedApp = matchRegistryAppName(text);
  const mentionsAppsHub =
    /(58\s*app|app\s*hub|app\s*control|control\s*center|apps\s*(mein|me|list|page)|इस\s*ऐप\s*के\s*पास|is\s*app\s*ke\s*paas)/i.test(
      lower
    );

  if (matchedApp && (TOGGLE_OFF_RE.test(lower) || TOGGLE_ON_RE.test(lower))) {
    // Only intercept if it's clearly an enable/disable command rather than "Zomato par biryani order kar do"
    const isOrderOrAction =
      /(order|book|search|bhej|send|message|msg|call|play|chala|bata|puch|recipe)/i.test(
        lower
      );
    if (!isOrderOrAction || mentionsAppsHub) {
      const enable = !TOGGLE_OFF_RE.test(lower);
      return {
        kind: 'in_app',
        intent: {
          sheet: 'app-control',
          appQuery: matchedApp,
          highlightedApp: matchedApp,
          toggleApp: { app: matchedApp, enabled: enable },
          assistantReply: `**${matchedApp}** ko 58-App Control Hub mein **${enable ? 'ON' : 'OFF'}** kar diya hai aur aapko wahan le gaya hoon.`,
        },
      };
    }
  }

  if (mentionsAppsHub) {
    return {
      kind: 'in_app',
      intent: {
        sheet: 'app-control',
        appQuery: matchedApp || '',
        highlightedApp: matchedApp || undefined,
        assistantReply: matchedApp
          ? `**58-App Control Center** khol diya hai aur **${matchedApp}** ko highlight kar diya hai.`
          : '**58-App Control Center** khol diya hai. Yahan se aap kisi bhi app ko ON/OFF kar sakte hain.',
      },
    };
  }

  // 6. Theme / Alarms / Call Shield / Hisab / Notes / Android Settings / Upgrade
  if (/(dark\s*mode|dark\s*theme|light\s*mode|white\s*mode|white\s*screen|theme\s*badal)/i.test(lower)) {
    const wantLight = /(light|white|safed)/i.test(lower);
    const wantDark = /(dark|kala|black|night)/i.test(lower);
    if (wantLight || wantDark) {
      const mode = wantLight ? 'light' : 'dark';
      return {
        kind: 'in_app',
        intent: {
          setTheme: mode,
          assistantReply: `Screen theme **${mode === 'light' ? 'White (Light)' : 'Dark'}** mode mein badal di hai.`,
        },
      };
    }
    return {
      kind: 'in_app',
      intent: {
        sheet: 'agent-settings',
        focusSection: 'theme',
        assistantReply: 'Theme settings khol di hain.',
      },
    };
  }

  if (
    /(accessibility|android\s*(bridge|setting|permission)|battery\s*setting|vivo|samsung\s*setup)/i.test(
      lower
    ) &&
    /(khol|open|setting|le\s*chalo|dikha|enable)/i.test(lower)
  ) {
    return {
      kind: 'in_app',
      intent: {
        sheet: 'agent-settings',
        focusSection: 'android',
        assistantReply:
          '**Android Phone Bridge & Permissions** section khol diya hai. Yahan se Accessibility, Call Screening aur Battery settings open kar sakte hain.',
      },
    };
  }

  if (/(call\s*shield|call\s*secretary|scam\s*log|call\s*log)/i.test(lower)) {
    return {
      kind: 'in_app',
      intent: {
        sheet: 'call-shield',
        assistantReply: '**AI Call Secretary & Fraud Shield** panel khol diya hai.',
      },
    };
  }

  if (/(alarm|alarms)/i.test(lower) && /(khol|dikha|le\s*chalo|list|page)/i.test(lower)) {
    return {
      kind: 'in_app',
      intent: {
        sheet: 'alarms',
        assistantReply: '**Voice Alarms** panel khol diya hai.',
      },
    };
  }

  if (/(hisab|khata|notes\s*vault|personal\s*notes)/i.test(lower) && /(khol|dikha|le\s*chalo|open)/i.test(lower)) {
    return {
      kind: 'in_app',
      intent: {
        sheet: 'hisab-notes',
        assistantReply: '**Auto-Hisab & Personal Notes** khol diya hai.',
      },
    };
  }

  if (/(upgrade|pro\s*plan|ultra\s*plan|pricing|subscription)/i.test(lower) && /(khol|dikha|le\s*chalo|open|karao)/i.test(lower)) {
    return {
      kind: 'in_app',
      intent: {
        sheet: 'upgrade',
        assistantReply: '**Plan Upgrade & UPI Payment** screen khol di hai.',
      },
    };
  }

  return null;
}
