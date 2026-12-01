import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  X,
  AlarmClock,
  Volume2,
  Trash2,
  BellRing,
  Plus,
} from 'lucide-react';
import {
  requestAlarmNotificationPermission,
  triggerProactiveVoiceAlarm,
} from '../lib/alarmEngine';
import type { VoiceAlarm } from '../types';

interface VoiceAlarmsModalProps {
  isOpen: boolean;
  displayMode?: 'modal' | 'screen';
  onClose: () => void;
  voiceLanguage: 'en-IN' | 'hi-IN' | 'hinglish';
  alarms: VoiceAlarm[];
  onAddAlarm: (alarm: {
    title: string;
    spokenMessage: string;
    timeHHMM: string;
    repeatDaily: boolean;
  }) => Promise<void>;
  onToggleAlarm: (id: string, enabled: boolean) => Promise<void>;
  onDeleteAlarm: (id: string) => Promise<void>;
}

export const VoiceAlarmsModal: React.FC<VoiceAlarmsModalProps> = ({
  isOpen,
  displayMode = 'modal',
  onClose,
  voiceLanguage,
  alarms,
  onAddAlarm,
  onToggleAlarm,
  onDeleteAlarm,
}) => {
  const [title, setTitle] = useState('Eat Lunch');
  const [timeHHMM, setTimeHHMM] = useState('12:00');
  const [spokenMessage, setSpokenMessage] = useState(
    'Sir, it is 12:00 PM. Please take a break and eat your lunch.'
  );
  const [repeatDaily, setRepeatDaily] = useState(true);
  const [alarmError, setAlarmError] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [busyAlarmId, setBusyAlarmId] = useState<string | null>(null);
  const safeAlarms = Array.isArray(alarms) ? alarms : [];
  const [notifStatus, setNotifStatus] = useState<string>(
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'default'
  );

  const handleEnableNotifications = async () => {
    try {
      const res = await requestAlarmNotificationPermission();
      setNotifStatus(res);
    } catch {
      setNotifStatus('denied');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isAdding || !title.trim() || !timeHHMM) return;
    setAlarmError('');
    setIsAdding(true);
    try {
      await onAddAlarm({
        title: title.trim(),
        spokenMessage: spokenMessage.trim() || `Reminder: ${title.trim()}`,
        timeHHMM,
        repeatDaily,
      });
      setTitle('');
      setSpokenMessage('');
    } catch (err) {
      setAlarmError(
        err instanceof Error ? err.message : 'Unable to save voice alarm to Firestore.'
      );
    } finally {
      setIsAdding(false);
    }
  };

  const handleToggle = async (id: string, nextEnabled: boolean) => {
    if (busyAlarmId) return;
    setAlarmError('');
    setBusyAlarmId(id);
    try {
      await onToggleAlarm(id, nextEnabled);
    } catch (err) {
      setAlarmError(
        err instanceof Error ? err.message : 'Unable to update alarm in Firestore.'
      );
    } finally {
      setBusyAlarmId(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (busyAlarmId) return;
    setAlarmError('');
    setBusyAlarmId(id);
    try {
      await onDeleteAlarm(id);
    } catch (err) {
      setAlarmError(
        err instanceof Error ? err.message : 'Unable to delete alarm from Firestore.'
      );
    } finally {
      setBusyAlarmId(null);
    }
  };

  const alarmsBody = (
    <div
      className={
        displayMode === 'screen'
          ? 'flex-1 flex flex-col min-h-0 w-full max-w-4xl mx-auto'
          : 'relative z-10 w-full max-w-2xl max-h-[90dvh] flex flex-col cosmic-card cosmic-card-glow rounded-t-3xl sm:rounded-2xl overflow-hidden'
      }
    >
      <div className="px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-blue-400/15 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {displayMode === 'screen' && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Back to Chat"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl cosmic-card text-slate-700 dark:text-slate-200 hover:border-cyan-400/50 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="flex items-center gap-2.5 min-w-0">
            <AlarmClock className="w-5 h-5 text-amber-500 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white truncate">
                Proactive Voice &amp; Lock-Screen Alarms
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Speaks aloud &amp; wakes lock screen automatically on schedule
              </p>
            </div>
          </div>
        </div>
        {displayMode === 'modal' && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Alarms"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
        {alarmError && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200">
            {alarmError}
          </div>
        )}
        {notifStatus !== 'granted' && (
          <div className="rounded-2xl cosmic-card cosmic-gold-glow p-3.5 flex items-center justify-between gap-3">
            <p className="text-xs text-amber-800 dark:text-amber-200">
              Allow background alerts so reminders ring even when your phone screen is locked.
            </p>
            <button
              type="button"
              onClick={handleEnableNotifications}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-semibold shrink-0 cursor-pointer"
            >
              Allow Alerts
            </button>
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="rounded-2xl cosmic-card cosmic-card-glow p-4 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Reminder title (e.g. Eat Lunch)"
              className="sm:col-span-2 rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/20 px-3 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-cyan-400"
            />
            <input
              type="time"
              value={timeHHMM}
              onChange={(e) => setTimeHHMM(e.target.value)}
              className="rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/20 px-3 py-2.5 text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-cyan-400"
            />
          </div>

          <input
            type="text"
            value={spokenMessage}
            onChange={(e) => setSpokenMessage(e.target.value)}
            placeholder="Exact sentence the AI should speak aloud when ringing..."
            className="w-full rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/20 px-3 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-cyan-400"
          />

          <div className="flex items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={repeatDaily}
                onChange={(e) => setRepeatDaily(e.target.checked)}
                className="h-4 w-4 rounded accent-cyan-500"
              />
              <span>Repeat daily</span>
            </label>
            <button
              type="submit"
              disabled={isAdding}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white text-xs font-semibold flex items-center gap-1.5 hover:brightness-110 cursor-pointer disabled:opacity-60"
            >
              <Plus className="w-4 h-4" />
              <span>{isAdding ? 'Saving…' : 'Save Voice Alarm'}</span>
            </button>
          </div>
        </form>

        {safeAlarms.length === 0 ? (
          <div className="rounded-2xl cosmic-card p-8 text-center">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              No proactive alarms yet. Add one above or ask in chat (e.g. &ldquo;Remind me to eat at 12:00 PM&rdquo;).
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {safeAlarms.map((alarm) => (
              <div
                key={alarm.id}
                className="rounded-2xl cosmic-card p-4 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono tabular-nums text-base font-semibold text-amber-600 dark:text-amber-300">
                      {alarm.timeHHMM}
                    </span>
                    <span className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {alarm.title}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 truncate">
                    {alarm.spokenMessage} · {alarm.repeatDaily ? 'Daily' : 'One-time'}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void triggerProactiveVoiceAlarm(alarm, voiceLanguage)}
                    aria-label="Test voice alarm"
                    title="Test audio + voice reminder now"
                    className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl cosmic-card text-slate-600 dark:text-slate-200 hover:border-amber-400/50 hover:text-amber-500 cursor-pointer"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={alarm.enabled}
                    disabled={busyAlarmId === alarm.id}
                    onClick={() => void handleToggle(alarm.id, !alarm.enabled)}
                    className={`w-11 h-6 rounded-full p-0.5 transition-all cursor-pointer disabled:opacity-50 ${
                      alarm.enabled
                        ? 'bg-emerald-500 shadow-[0_0_12px_rgba(16,185,129,0.45)]'
                        : 'bg-slate-300 dark:bg-[#1e293b]'
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                        alarm.enabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    disabled={busyAlarmId === alarm.id}
                    onClick={() => void handleDelete(alarm.id)}
                    aria-label="Delete alarm"
                    className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-500 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  if (displayMode === 'screen') {
    return isOpen ? alarmsBody : null;
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/50 dark:bg-black/75 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            className="contents"
          >
            {alarmsBody}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

interface RingingAlarmOverlayProps {
  alarm: VoiceAlarm | null;
  onDismiss: () => void;
  onSnooze: () => void;
}

export const RingingAlarmOverlay: React.FC<RingingAlarmOverlayProps> = ({
  alarm,
  onDismiss,
  onSnooze,
}) => {
  if (!alarm) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md">
      <div className="w-full max-w-sm rounded-3xl cosmic-card cosmic-gold-glow p-6 text-center shadow-2xl space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center mx-auto">
          <BellRing className="w-7 h-7 text-amber-500 dark:text-amber-300" />
        </div>
        <div>
          <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white">
            {alarm.timeHHMM}
          </p>
          <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white mt-1">
            {alarm.title}
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
            {alarm.spokenMessage}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 pt-2">
          <button
            type="button"
            onClick={onSnooze}
            className="min-h-[46px] rounded-xl cosmic-card text-sm font-medium text-slate-800 dark:text-slate-200 hover:border-cyan-400/50 cursor-pointer"
          >
            Snooze 5m
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="min-h-[46px] rounded-xl bg-gradient-to-r from-amber-400 to-amber-300 text-slate-950 text-sm font-semibold hover:brightness-105 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
};
