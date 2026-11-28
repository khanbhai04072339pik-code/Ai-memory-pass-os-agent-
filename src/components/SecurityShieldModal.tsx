import React, { useState, useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ShieldAlert,
  Check,
  X,
  ArrowUpRight,
  LockOpen,
  Smartphone,
} from 'lucide-react';
import {
  buildDefaultPermissions,
  getBridgeCapabilities,
  openAndroidAccessibilitySettings,
} from '../lib/androidBridge';
import type { AgentAction, AgentPermissionRequest } from '../types';

interface SecurityShieldModalProps {
  action: AgentAction | null;
  onApprove: (
    editedPayload: string,
    grantedPermissions: Record<string, boolean>
  ) => void;
  onCancel: () => void;
}

export const SecurityShieldModal: React.FC<SecurityShieldModalProps> = ({
  action,
  onApprove,
  onCancel,
}) => {
  const [payloadText, setPayloadText] = useState('');
  const [permissions, setPermissions] = useState<AgentPermissionRequest[]>([]);
  const bridge = getBridgeCapabilities();

  useEffect(() => {
    if (action) {
      setPayloadText(action.payload);
      setPermissions(
        action.requestedPermissions && action.requestedPermissions.length > 0
          ? action.requestedPermissions
          : buildDefaultPermissions(action)
      );
    }
  }, [action]);

  const togglePermission = (id: AgentPermissionRequest['id']) => {
    setPermissions((prev) =>
      prev.map((p) => (p.id === id ? { ...p, granted: !p.granted } : p))
    );
  };

  const handleConfirm = () => {
    const permMap: Record<string, boolean> = {};
    for (const p of permissions) {
      permMap[p.id] = p.granted;
    }
    onApprove(payloadText, permMap);
  };

  return (
    <AnimatePresence>
      {action && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onCancel}
            className="fixed inset-0 bg-black/50 dark:bg-black/75 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="security-shield-title"
            className="relative z-10 w-full sm:max-w-lg max-h-[90dvh] flex flex-col bg-white dark:bg-[#13161B] border border-slate-200 dark:border-white/10 rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 shadow-2xl overflow-y-auto"
          >
            <div className="w-10 h-1 bg-slate-300 dark:bg-white/15 rounded-full mx-auto mb-4 sm:hidden shrink-0" />

            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-400/30 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                  Permission &amp; Security Shield ·{' '}
                  {bridge.isNativeApk
                    ? 'Android Accessibility Bridge (API-Free)'
                    : 'Universal Deep Link & Intent Bridge (API-Free)'}
                </p>
                <h2
                  id="security-shield-title"
                  className="font-display text-lg font-semibold text-slate-900 dark:text-[#F4F5F7] mt-0.5"
                >
                  Shall I proceed inside {action.app}?
                </h2>
              </div>
            </div>

            {bridge.hasNativeWebViewBridge && !bridge.accessibilityEnabled && (
              <div className="mt-3.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-400/30 p-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Smartphone className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0" />
                  <p className="text-xs text-amber-800 dark:text-amber-200">
                    Enable Android Accessibility so the agent can type &amp; click inside {action.app}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openAndroidAccessibilitySettings()}
                  className="min-h-[34px] px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 text-xs font-semibold shrink-0 cursor-pointer"
                >
                  Grant
                </button>
              </div>
            )}

            <div className="mt-4 rounded-xl bg-slate-50 dark:bg-[#0B0D10] border border-slate-200 dark:border-white/[0.08] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[#9CA3AF]">
                <span>Target App</span>
                <span className="font-medium text-slate-900 dark:text-[#F4F5F7] flex items-center gap-1">
                  {action.app}
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-500 dark:text-[#9CA3AF]" />
                </span>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[#9CA3AF]">
                <span>Workflow</span>
                <span className="font-medium text-slate-800 dark:text-[#E5E7EB]">
                  {action.actionType}
                </span>
              </div>
              <div className="pt-2 border-t border-slate-200 dark:border-white/[0.06]">
                <label
                  htmlFor="shield-payload-editor"
                  className="block text-xs text-slate-600 dark:text-[#9CA3AF] mb-1.5"
                >
                  Prompt / Payload to execute inside {action.app}
                </label>
                <textarea
                  id="shield-payload-editor"
                  rows={3}
                  value={payloadText}
                  onChange={(e) => setPayloadText(e.target.value)}
                  className="w-full rounded-lg bg-white dark:bg-[#13161B] border border-slate-300 dark:border-white/10 px-3 py-2 text-sm text-slate-900 dark:text-[#F4F5F7] focus:outline-none focus:border-amber-500 dark:focus:border-amber-400/60 resize-none"
                />
              </div>
            </div>

            {/* Granular App Permissions Checklist */}
            <div className="mt-3.5 rounded-xl bg-slate-50 dark:bg-[#0B0D10] border border-slate-200 dark:border-white/[0.08] p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-[#D1D5DB]">
                <LockOpen className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Grant Permissions for Autonomous Work</span>
              </div>
              <div className="space-y-1.5">
                {permissions.map((perm) => (
                  <label
                    key={perm.id}
                    className="flex items-start justify-between gap-3 rounded-lg px-2.5 py-2 bg-white dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.06] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 dark:text-[#F4F5F7]">
                        {perm.label}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-[#9CA3AF]">
                        {perm.description}
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={perm.granted}
                      onChange={() => togglePermission(perm.id)}
                      className="mt-0.5 h-4 w-4 rounded accent-emerald-600 shrink-0 cursor-pointer"
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="mt-3.5 space-y-1.5">
              <p className="text-xs text-slate-500 dark:text-[#9CA3AF]">
                Planned steps inside {action.app}:
              </p>
              <ol className="space-y-1">
                {action.steps.map((step, idx) => (
                  <li
                    key={idx}
                    className="text-xs text-slate-700 dark:text-[#D1D5DB] flex items-start gap-2"
                  >
                    <span className="font-mono text-slate-400 dark:text-[#6B7280] shrink-0">
                      0{idx + 1}.
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3 shrink-0">
              <button
                type="button"
                onClick={onCancel}
                className="min-h-[46px] px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-[#1A1E25] border border-slate-200 dark:border-white/10 text-sm font-medium text-slate-800 dark:text-[#E5E7EB] hover:bg-slate-200 dark:hover:bg-[#222731] flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>Cancel</span>
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                className="min-h-[46px] px-4 py-2.5 rounded-xl bg-emerald-600 dark:bg-emerald-500 text-white dark:text-[#06120D] text-sm font-semibold hover:bg-emerald-500 dark:hover:bg-emerald-400 flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Check className="w-4 h-4 stroke-[2.5]" />
                <span>Approve &amp; Run</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
