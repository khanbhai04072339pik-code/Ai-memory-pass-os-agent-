import type { ActiveDrawerSheet } from '../types';

export interface InAppNavigationIntent {
  sheet?: ActiveDrawerSheet;
  focusSection?: 'voice' | 'theme';
  setTheme?: 'light' | 'dark';
  assistantReply: string;
}

const NAV_WORDS_RE =
  /(khol|khul|open|dikha|le\s*chalo|le\s*jao|chalo|jao|paas|pas|setting|settings|change|badal|badalni|nikal|nikalo|switch|kar\s*do|kro|karo|सैटिंग|सेटिंग|खोल|ले\s*चलो|दिखा|निकाल|बदल)/i;

/**
 * Instant zero-latency detector for clear Hindi / Hinglish / English UI navigation
 * and theme switches inside the focused MVP.
 */
export function detectDirectInAppOrStepCommand(
  rawText: string
): { kind: 'in_app'; intent: InAppNavigationIntent } | null {
  const text = rawText.trim();
  if (!text) return null;
  const lower = text.toLowerCase();

  if (!NAV_WORDS_RE.test(lower)) {
    return null;
  }

  // 1. Voice / TTS Settings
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

  // 2. Theme toggle / Settings
  if (
    /(dark\s*mode|dark\s*theme|light\s*mode|white\s*mode|white\s*screen|theme\s*badal)/i.test(
      lower
    )
  ) {
    const wantLight = /(light|white|safed)/i.test(lower);
    const wantDark = /(dark|kala|black|night)/i.test(lower);
    if (wantLight || wantDark) {
      const mode = wantLight ? 'light' : 'dark';
      return {
        kind: 'in_app',
        intent: {
          setTheme: mode,
          assistantReply: `Screen theme **${mode === 'light' ? 'Light' : 'Dark'}** mode mein badal di hai.`,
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

  // 3. Auto-Hisab & Personal Notes
  if (
    /(hisab|khata|expense|kharch|notes\s*vault|personal\s*notes|हिसाब|खाता|नोट्स)/i.test(
      lower
    ) &&
    /(khol|dikha|le\s*chalo|open|खोल|दिखा|ले\s*चलो)/i.test(lower)
  ) {
    return {
      kind: 'in_app',
      intent: {
        sheet: 'hisab-notes',
        assistantReply: '**Auto-Hisab & Personal Notes** khol diya hai.',
      },
    };
  }

  // 4. Code Vault
  if (
    /(code\s*vault|code\s*snippet\s*vault|कोड\s*वॉल्ट)/i.test(lower) &&
    /(khol|open|nikal|dikha|le\s*chalo|jao|खोल|निकाल)/i.test(lower)
  ) {
    return {
      kind: 'in_app',
      intent: {
        sheet: 'code-vault',
        assistantReply: '**Code Vault** khol diya hai. Yahan aapke saved code snippets hain.',
      },
    };
  }

  // 5. Voice Alarms
  if (
    /(alarm|alarms|reminder|अलार्म)/i.test(lower) &&
    /(khol|dikha|le\s*chalo|list|page|खोल|दिखा)/i.test(lower)
  ) {
    return {
      kind: 'in_app',
      intent: {
        sheet: 'alarms',
        assistantReply: '**Voice Alarms & Reminders** khol diya hai.',
      },
    };
  }

  // 6. Activity History
  if (
    /(activity\s*history|ledger|kharch\s*history|हिस्ट्री)/i.test(lower) &&
    /(khol|dikha|le\s*chalo|open|खोल|दिखा)/i.test(lower)
  ) {
    return {
      kind: 'in_app',
      intent: {
        sheet: 'activity-history',
        assistantReply: '**Activity & Expense History** khol di hai.',
      },
    };
  }

  // 7. Upgrade / Pricing
  if (
    /(upgrade|pro\s*plan|ultra\s*plan|pricing|subscription)/i.test(lower) &&
    /(khol|dikha|le\s*chalo|open|karao)/i.test(lower)
  ) {
    return {
      kind: 'in_app',
      intent: {
        sheet: 'upgrade',
        assistantReply: '**Plans & Subscription** screen khol di hai.',
      },
    };
  }

  // 8. General Settings
  if (/^(settings?|सेटिंग)\s*(khol|open|dikha|खोल)?/i.test(lower)) {
    return {
      kind: 'in_app',
      intent: {
        sheet: 'agent-settings',
        assistantReply: '**Settings** khol di hain.',
      },
    };
  }

  return null;
}
