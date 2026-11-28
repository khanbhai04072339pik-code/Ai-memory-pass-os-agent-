// Proactive Voice & Smart Lock-Screen Alarm Engine
// Synthesizes pleasant chime audio via Web Audio API, speaks reminders aloud,
// triggers Notifications + MediaSession + WakeLock for locked/backgrounded screens,
// and delegates exact alarms to AndroidOSBridge when running inside the APK.

import { speakNarration } from './narrationEngine';
import type { VoiceAlarm } from '../types';

export function playAlarmChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99, 1046.5];
    const now = ctx.currentTime;

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);

      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.14 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.38);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.4);
    });
  } catch {
    // Web Audio may require prior interaction
  }
}

export async function requestAlarmNotificationPermission(): Promise<NotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'denied';
  }
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export async function triggerProactiveVoiceAlarm(
  alarm: VoiceAlarm,
  voiceLanguage: 'en-IN' | 'hi-IN' | 'hinglish'
): Promise<void> {
  playAlarmChime();

  const spoken = alarm.spokenMessage.trim() || `Reminder: ${alarm.title}`;
  setTimeout(() => {
    speakNarration(spoken, voiceLanguage, true);
  }, 650);

  // Lock-screen / background notification
  if (typeof window !== 'undefined' && 'Notification' in window) {
    if (Notification.permission === 'granted') {
      try {
        new Notification(`AI Memory Pass · ${alarm.timeHHMM}`, {
          body: spoken,
          tag: `alarm-${alarm.id}`,
          requireInteraction: true,
        });
      } catch {
        // Notification API restriction in some webviews
      }
    }
  }

  // Lock-screen MediaSession card
  if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: alarm.title,
        artist: 'AI Memory Pass · Proactive Alarm',
        album: alarm.timeHHMM,
      });
    } catch {
      // Ignore
    }
  }

  // Screen WakeLock while alarm speaks
  if (typeof navigator !== 'undefined' && 'wakeLock' in navigator) {
    try {
      const lock = await (
        navigator as unknown as {
          wakeLock: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        }
      ).wakeLock.request('screen');
      setTimeout(() => {
        void lock.release().catch(() => undefined);
      }, 15000);
    } catch {
      // WakeLock unavailable
    }
  }
}

export function scheduleNativeAndroidAlarm(alarm: VoiceAlarm): void {
  const bridge = (
    window as unknown as {
      AndroidOSBridge?: {
        scheduleVoiceAlarm?: (payloadJson: string) => void;
      };
    }
  )?.AndroidOSBridge;

  if (bridge?.scheduleVoiceAlarm) {
    try {
      bridge.scheduleVoiceAlarm(
        JSON.stringify({
          id: alarm.id,
          title: alarm.title,
          spokenMessage: alarm.spokenMessage,
          timeHHMM: alarm.timeHHMM,
          repeatDaily: alarm.repeatDaily,
          enabled: alarm.enabled,
        })
      );
    } catch {
      // Non-fatal
    }
  }
}
