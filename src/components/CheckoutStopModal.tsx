import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ShieldAlert, CreditCard, Hand, X, ShoppingBag } from 'lucide-react';
import type { AgentAction } from '../types';

interface CheckoutStopModalProps {
  action: AgentAction | null;
  onProceedToPayment: () => void;
  onHandleMyself: () => void;
  onCancelOrder: () => void;
}

export const CheckoutStopModal: React.FC<CheckoutStopModalProps> = ({
  action,
  onProceedToPayment,
  onHandleMyself,
  onCancelOrder,
}) => {
  return (
    <AnimatePresence>
      {action && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onHandleMyself}
            className="fixed inset-0 bg-black/55 dark:bg-black/75 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            role="dialog"
            aria-modal="true"
            className="relative z-10 w-full sm:max-w-md bg-white dark:bg-[#13161B] border border-amber-300 dark:border-amber-400/35 rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-500/20 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-300" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                  Pre-Payment Safety Stop · {action.category || action.app}
                </p>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-[#F4F5F7] mt-0.5">
                  Sir, order is ready in {action.app}. Shall I proceed to payment or do you want to handle it?
                </h2>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-[#0B0D10] border border-slate-200 dark:border-white/[0.08] p-3.5 space-y-2 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-[#F4F5F7]">
                <ShoppingBag className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Prepared Summary</span>
              </div>
              <div className="flex justify-between gap-2 text-slate-600 dark:text-[#9CA3AF]">
                <span>Item / Route:</span>
                <span className="font-medium text-slate-900 dark:text-[#F4F5F7] text-right">
                  {action.orderSummary?.itemOrRoute || action.payload}
                </span>
              </div>
              <div className="flex justify-between gap-2 text-slate-600 dark:text-[#9CA3AF]">
                <span>Destination / Target:</span>
                <span className="font-medium text-slate-900 dark:text-[#F4F5F7] text-right">
                  {action.orderSummary?.destinationOrAddress || action.target}
                </span>
              </div>
              {action.orderSummary?.estimatedAmount && (
                <div className="flex justify-between gap-2 text-slate-600 dark:text-[#9CA3AF]">
                  <span>Estimated Fare / Total:</span>
                  <span className="font-mono font-semibold text-amber-700 dark:text-amber-300">
                    {action.orderSummary.estimatedAmount}
                  </span>
                </div>
              )}
              <p className="pt-1 border-t border-slate-200 dark:border-white/[0.06] text-[11px] text-slate-500 dark:text-[#9CA3AF]">
                Zero blind payments: Money/booking is never finalized without your explicit action.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              <button
                type="button"
                onClick={onProceedToPayment}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 dark:bg-emerald-500 text-white dark:text-[#06120D] text-sm font-semibold hover:bg-emerald-500 flex items-center justify-center gap-2 cursor-pointer"
              >
                <CreditCard className="w-4 h-4" />
                <span>Proceed to Checkout in {action.app}</span>
              </button>
              <button
                type="button"
                onClick={onHandleMyself}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-[#F4F5F7] text-white dark:text-[#0B0D10] text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
              >
                <Hand className="w-4 h-4" />
                <span>I&apos;ll Handle Payment Myself</span>
              </button>
              <button
                type="button"
                onClick={onCancelOrder}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-[#1A1E25] text-sm font-medium text-slate-700 dark:text-[#D1D5DB] flex items-center justify-center gap-2 cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>Cancel Order</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
