import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, Download, Play, X } from 'lucide-react';
import type { AgentPausePrompt } from '../types';

interface AgentPauseModalProps {
  pausePrompt: AgentPausePrompt | null;
  onUpdateApp: () => void;
  onHandleMyself: () => void;
  onCancel: () => void;
}

export const AgentPauseModal: React.FC<AgentPauseModalProps> = ({
  pausePrompt,
  onUpdateApp,
  onHandleMyself,
  onCancel,
}) => {
  return (
    <AnimatePresence>
      {pausePrompt && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onCancel}
            className="fixed inset-0 bg-black/55 dark:bg-black/75 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            role="dialog"
            aria-modal="true"
            className="relative z-10 w-full sm:max-w-md bg-white dark:bg-[#13161B] border border-amber-300 dark:border-amber-400/30 rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-500/20 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-300" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                  Autonomous Controller Paused Safely
                </p>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-[#F4F5F7] mt-0.5">
                  {pausePrompt.app} Needs Your Attention
                </h2>
              </div>
            </div>

            <p className="text-sm text-slate-800 dark:text-[#E5E7EB] leading-relaxed bg-slate-50 dark:bg-[#0B0D10] border border-slate-200 dark:border-white/[0.08] rounded-xl p-3.5">
              &ldquo;{pausePrompt.spokenPrompt}&rdquo;
            </p>

            <div className="grid grid-cols-1 gap-2.5">
              <button
                type="button"
                onClick={onUpdateApp}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-400 text-slate-950 text-sm font-semibold hover:bg-amber-300 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Update {pausePrompt.app} Now</span>
              </button>
              <button
                type="button"
                onClick={onHandleMyself}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-[#F4F5F7] text-white dark:text-[#0B0D10] text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4" />
                <span>I&apos;ll Handle It &amp; Resume</span>
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-[#1A1E25] text-sm font-medium text-slate-700 dark:text-[#D1D5DB] flex items-center justify-center gap-2 cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>Cancel Workflow</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
