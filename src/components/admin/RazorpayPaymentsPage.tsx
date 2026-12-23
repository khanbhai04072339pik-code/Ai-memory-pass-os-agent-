import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Download,
  FlaskConical,
  IndianRupee,
  Loader2,
  Power,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Webhook,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AdminRazorpaySummary,
} from '../../lib/razorpayCheckout';
import type {
  PaymentGatewayMode,
  RazorpayOrderRecord,
  RazorpayOrderStatus,
  RazorpayPublicConfig,
  RazorpayWebhookEventRecord,
} from '../../types';

interface RazorpayPaymentsPageProps {
  config: RazorpayPublicConfig | null;
  summary: AdminRazorpaySummary;
  orders: RazorpayOrderRecord[];
  webhookEvents: RazorpayWebhookEventRecord[];
  isLoading: boolean;
  canManageFinance: boolean;
  searchQuery: string;
  setSearchQuery: (v: string) => void;
  statusFilter: RazorpayOrderStatus | 'all';
  setStatusFilter: (v: RazorpayOrderStatus | 'all') => void;
  planFilter: 'all' | 'pro' | 'ultra';
  setPlanFilter: (v: 'all' | 'pro' | 'ultra') => void;
  modeFilter: 'all' | PaymentGatewayMode;
  setModeFilter: (v: 'all' | PaymentGatewayMode) => void;
  dateFrom: string;
  setDateFrom: (v: string) => void;
  dateTo: string;
  setDateTo: (v: string) => void;
  onRefreshDashboard: () => Promise<void>;
  onSaveGatewaySettings: (patch: {
    gatewayMode?: PaymentGatewayMode;
    paymentsEnabled?: boolean;
    merchantName?: string;
  }) => Promise<void>;
  onRefreshOrder: (orderId: string) => Promise<void>;
  onRefundOrder: (orderId: string, reason: string) => Promise<void>;
  onExportCsv: () => void;
}

function formatInr(amount: number): string {
  return `₹${Number(amount || 0).toLocaleString('en-IN')}`;
}

function formatDateTime(ms?: number | null): string {
  if (!ms || ms <= 0) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

function statusTextClass(status: RazorpayOrderStatus): string {
  switch (status) {
    case 'paid':
      return 'text-emerald-700 dark:text-emerald-300';
    case 'refunded':
      return 'text-violet-700 dark:text-violet-300';
    case 'failed':
      return 'text-rose-700 dark:text-rose-300';
    case 'cancelled':
      return 'text-slate-600 dark:text-slate-300';
    default:
      return 'text-amber-700 dark:text-amber-300';
  }
}

function statusDotClass(status: RazorpayOrderStatus): string {
  switch (status) {
    case 'paid':
      return 'bg-emerald-500';
    case 'refunded':
      return 'bg-violet-500';
    case 'failed':
      return 'bg-rose-500';
    case 'cancelled':
      return 'bg-slate-400';
    default:
      return 'bg-amber-500';
  }
}

export const RazorpayPaymentsPage: React.FC<RazorpayPaymentsPageProps> = ({
  config,
  summary,
  orders = [],
  webhookEvents = [],
  isLoading,
  canManageFinance,
  searchQuery,
  setSearchQuery,
  statusFilter,
  setStatusFilter,
  planFilter,
  setPlanFilter,
  modeFilter,
  setModeFilter,
  dateFrom,
  setDateFrom,
  dateTo,
  setDateTo,
  onRefreshDashboard,
  onSaveGatewaySettings,
  onRefreshOrder,
  onRefundOrder,
  onExportCsv,
}) => {
  const [subTab, setSubTab] = useState<'orders' | 'webhooks'>('orders');
  const [merchantInput, setMerchantInput] = useState(
    config?.merchantName || 'AI Memory Pass'
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [refreshingOrderId, setRefreshingOrderId] = useState<string | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<RazorpayOrderRecord | null>(null);
  const [refundTarget, setRefundTarget] = useState<RazorpayOrderRecord | null>(null);
  const [refundReason, setRefundReason] = useState('Customer requested full refund');
  const [isRefunding, setIsRefunding] = useState(false);

  React.useEffect(() => {
    if (config?.merchantName) {
      setMerchantInput(config.merchantName);
    }
  }, [config?.merchantName]);

  const activeSelectedOrder = useMemo(() => {
    if (!selectedOrder) return null;
    return orders.find((o) => o.orderId === selectedOrder.orderId) || selectedOrder;
  }, [orders, selectedOrder]);

  const currentMode: PaymentGatewayMode = config?.mode || 'sandbox';
  const paymentsEnabled = config?.paymentsEnabled ?? true;

  const handleToggleEnabled = async () => {
    if (!canManageFinance || savingSettings) return;
    setSavingSettings(true);
    try {
      await onSaveGatewaySettings({ paymentsEnabled: !paymentsEnabled });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSwitchMode = async (nextMode: PaymentGatewayMode) => {
    if (!canManageFinance || savingSettings || nextMode === currentMode) return;
    setSavingSettings(true);
    try {
      await onSaveGatewaySettings({ gatewayMode: nextMode });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveMerchant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageFinance || savingSettings) return;
    setSavingSettings(true);
    try {
      await onSaveGatewaySettings({ merchantName: merchantInput.trim() || 'AI Memory Pass' });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleRefreshSingle = async (orderId: string) => {
    if (refreshingOrderId) return;
    setRefreshingOrderId(orderId);
    try {
      await onRefreshOrder(orderId);
    } finally {
      setRefreshingOrderId(null);
    }
  };

  const handleConfirmRefund = async () => {
    if (!refundTarget || isRefunding) return;
    setIsRefunding(true);
    try {
      await onRefundOrder(
        refundTarget.orderId,
        refundReason.trim() || 'Admin full refund issued'
      );
      setRefundTarget(null);
    } finally {
      setIsRefunding(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Gateway Control & Environment Banner */}
      <div className="cosmic-card rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-700/80">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-blue-600 dark:text-sky-400" />
                <span>Razorpay Payment Gateway &amp; Transactions</span>
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold ${
                  currentMode === 'live'
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-amber-700 dark:text-amber-300'
                }`}
              >
                {currentMode === 'live' ? (
                  <>
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>LIVE MODE</span>
                  </>
                ) : (
                  <>
                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                    <FlaskConical className="w-3.5 h-3.5" />
                    <span>SANDBOX / TEST MODE</span>
                  </>
                )}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Secrets are strictly stored in backend environment variables (never exposed to APK or client). Key:{' '}
              <span className="font-mono">{config?.keyPreview || 'Not configured'}</span> · Webhook:{' '}
              <span className="font-mono">
                {config?.webhookConfigured ? 'Configured' : 'Missing Secret'}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                disabled={!canManageFinance || savingSettings}
                onClick={() => void handleSwitchMode('sandbox')}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  currentMode === 'sandbox'
                    ? 'bg-blue-600 text-white dark:bg-sky-500 dark:text-slate-950'
                    : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                Sandbox Test
              </button>
              <button
                type="button"
                disabled={!canManageFinance || savingSettings || !config?.liveConfigured}
                title={
                  config?.liveConfigured
                    ? 'Switch to Razorpay Live Mode'
                    : 'Set RAZORPAY_LIVE_KEY_ID, RAZORPAY_LIVE_KEY_SECRET & RAZORPAY_LIVE_WEBHOOK_SECRET on backend to unlock'
                }
                onClick={() => void handleSwitchMode('live')}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  currentMode === 'live'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                Live Mode
              </button>
            </div>

            <button
              type="button"
              disabled={!canManageFinance || savingSettings}
              onClick={() => void handleToggleEnabled()}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                paymentsEnabled
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-rose-600 hover:bg-rose-700 text-white'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>{paymentsEnabled ? 'Checkout ON' : 'Paused'}</span>
            </button>

            <button
              type="button"
              disabled={isLoading}
              onClick={() => void onRefreshDashboard()}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {config?.configWarning && (
          <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-400/30 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <span>{config.configWarning}</span>
          </div>
        )}

        <form
          onSubmit={handleSaveMerchant}
          className="flex flex-col sm:flex-row sm:items-end justify-between gap-3"
        >
          <label className="flex-1 max-w-sm text-xs font-medium text-slate-700 dark:text-slate-200">
            Checkout Merchant Display Name
            <input
              type="text"
              disabled={!canManageFinance}
              value={merchantInput}
              onChange={(e) => setMerchantInput(e.target.value)}
              placeholder="AI Memory Pass"
              className="mt-1.5 w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-sky-400 disabled:opacity-60"
            />
          </label>
          <div className="flex items-center gap-3">
            {config?.starterTierNote && (
              <span className="text-[11px] text-slate-500 dark:text-slate-400 hidden md:inline">
                {config.starterTierNote}
              </span>
            )}
            <button
              type="submit"
              disabled={!canManageFinance || savingSettings}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {savingSettings ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>Save Gateway Settings</span>
            </button>
          </div>
        </form>
      </div>

      {/* KPI Metrics Row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        <div className="cosmic-card cosmic-card-glow rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
            <span>Net Revenue</span>
            <IndianRupee className="w-4 h-4 text-emerald-500" />
          </div>
          <p className="mt-2 font-mono tabular-nums text-2xl font-bold text-emerald-700 dark:text-emerald-400">
            {formatInr(summary.netRevenueInr)}
          </p>
          <p className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Gross {formatInr(summary.totalRevenueInr)} · Ref {formatInr(summary.refundedAmountInr)}
          </p>
        </div>

        <div className="cosmic-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
            <span>Successful Paid</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <p className="mt-2 font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white">
            {summary.successfulCount}
          </p>
          <p className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Pro ({summary.proPaidCount}) · Ultra ({summary.ultraPaidCount})
          </p>
        </div>

        <div className="cosmic-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
            <span>Failed</span>
            <XCircle className="w-4 h-4 text-rose-500" />
          </div>
          <p className="mt-2 font-mono tabular-nums text-2xl font-bold text-rose-700 dark:text-rose-400">
            {summary.failedCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Declined or signature failed
          </p>
        </div>

        <div className="cosmic-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
            <span>Pending / Created</span>
            <CreditCard className="w-4 h-4 text-amber-500" />
          </div>
          <p className="mt-2 font-mono tabular-nums text-2xl font-bold text-amber-700 dark:text-amber-300">
            {summary.pendingCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Awaiting checkout/webhook
          </p>
        </div>

        <div className="col-span-2 sm:col-span-1 cosmic-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
            <span>Cancelled / Refunded</span>
            <RotateCcw className="w-4 h-4 text-violet-500" />
          </div>
          <p className="mt-2 font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white">
            {summary.cancelledCount} / {summary.refundedCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Total orders: {summary.totalOrders}
          </p>
        </div>
      </div>

      {/* Sub-navigation + Orders / Webhooks Container */}
      <div className="cosmic-card rounded-2xl overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-700/80 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 w-fit">
              <button
                type="button"
                onClick={() => setSubTab('orders')}
                className={`min-h-[34px] px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  subTab === 'orders'
                    ? 'bg-blue-600 text-white dark:bg-sky-500 dark:text-slate-950'
                    : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>Orders Ledger ({orders.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setSubTab('webhooks')}
                className={`min-h-[34px] px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  subTab === 'webhooks'
                    ? 'bg-blue-600 text-white dark:bg-sky-500 dark:text-slate-950'
                    : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                <Webhook className="w-3.5 h-3.5" />
                <span>Webhook Events ({webhookEvents.length})</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onExportCsv}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer w-fit"
            >
              <Download className="w-3.5 h-3.5 text-emerald-500" />
              <span>Export Razorpay CSV</span>
            </button>
          </div>

          {subTab === 'orders' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
              <div className="relative lg:col-span-2">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search order_..., pay_..., email, promo…"
                  className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-sky-400"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as RazorpayOrderStatus | 'all')
                }
                aria-label="Filter by order status"
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
              >
                <option value="all">All Statuses</option>
                <option value="paid">Paid</option>
                <option value="created">Created</option>
                <option value="attempted">Attempted</option>
                <option value="failed">Failed</option>
                <option value="cancelled">Cancelled</option>
                <option value="refunded">Refunded</option>
              </select>

              <select
                value={planFilter}
                onChange={(e) =>
                  setPlanFilter(e.target.value as 'all' | 'pro' | 'ultra')
                }
                aria-label="Filter by plan"
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
              >
                <option value="all">All Plans</option>
                <option value="pro">Pro (₹399)</option>
                <option value="ultra">Ultra Pro (₹599)</option>
              </select>

              <select
                value={modeFilter}
                onChange={(e) =>
                  setModeFilter(e.target.value as 'all' | PaymentGatewayMode)
                }
                aria-label="Filter by gateway mode"
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
              >
                <option value="all">All Modes</option>
                <option value="sandbox">Sandbox</option>
                <option value="live">Live</option>
              </select>

              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  aria-label="From date"
                  className="w-full min-h-[38px] px-2 py-1.5 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-[11px] font-mono text-slate-900 dark:text-white"
                />
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  aria-label="To date"
                  className="w-full min-h-[38px] px-2 py-1.5 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-[11px] font-mono text-slate-900 dark:text-white"
                />
              </div>
            </div>
          )}
        </div>

        {subTab === 'orders' ? (
          orders.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-600 dark:text-slate-300">
              {isLoading
                ? 'Loading Razorpay orders ledger…'
                : 'No Razorpay orders match the current filters.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-700/80 text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#0F1520]">
                    <th className="py-3 px-4">Order &amp; Payment ID</th>
                    <th className="py-3 px-4">User</th>
                    <th className="py-3 px-4">Plan &amp; Amount</th>
                    <th className="py-3 px-4">Status &amp; Proof</th>
                    <th className="py-3 px-4">Created</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs">
                  {orders.map((ord) => {
                    const isBusy = refreshingOrderId === ord.orderId;
                    return (
                      <tr
                        key={ord.orderId}
                        onClick={() => setSelectedOrder(ord)}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 align-middle cursor-pointer"
                      >
                        <td className="py-3.5 px-4 min-w-[210px]">
                          <p className="font-mono font-semibold text-slate-900 dark:text-white">
                            {ord.orderId}
                          </p>
                          <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {ord.paymentId || 'No payment captured yet'}
                            {ord.paymentMethod ? ` · ${ord.paymentMethod}` : ''}
                          </p>
                        </td>

                        <td className="py-3.5 px-4 min-w-[180px]">
                          <p className="font-semibold text-slate-900 dark:text-white truncate max-w-[200px]">
                            {ord.userEmail || ord.userName || ord.uid}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {ord.userName} · {ord.mode.toUpperCase()}
                          </p>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="font-semibold uppercase text-slate-900 dark:text-white">
                            {ord.requestedPlan}
                          </span>{' '}
                          <span className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                            {formatInr(ord.finalAmountInr)}
                          </span>
                          {ord.promoCode && (
                            <p className="mt-0.5 font-mono text-[11px] text-amber-600 dark:text-amber-300">
                              {ord.promoCode} (-{ord.discountPercent}%)
                            </p>
                          )}
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 text-[11px] font-mono uppercase font-semibold ${statusTextClass(
                              ord.status
                            )}`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${statusDotClass(ord.status)}`}
                            />
                            {ord.status}
                          </span>
                          <p className="mt-1 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                            Sig: {ord.signatureVerified ? 'OK' : 'No'} · WH:{' '}
                            {ord.webhookConfirmed ? 'Yes' : 'No'}
                          </p>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300">
                          {formatDateTime(ord.createdAt)}
                        </td>

                        <td
                          className="py-3.5 px-4 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy || !canManageFinance}
                              onClick={() => void handleRefreshSingle(ord.orderId)}
                              className="min-h-[32px] px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-[11px] font-semibold text-slate-800 dark:text-slate-100 cursor-pointer disabled:opacity-50"
                            >
                              {isBusy ? 'Syncing…' : 'Sync'}
                            </button>
                            {ord.status === 'paid' && ord.paymentId && (
                              <button
                                type="button"
                                disabled={!canManageFinance}
                                onClick={() => {
                                  setRefundTarget(ord);
                                  setRefundReason('Customer requested full refund');
                                }}
                                className="min-h-[32px] px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                              >
                                Refund
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : webhookEvents.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-600 dark:text-slate-300">
            No Razorpay webhook events recorded yet. Configure{' '}
            <code className="font-mono text-xs">/api/payments/razorpay/webhook</code> in Razorpay Dashboard.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700/80 text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#0F1520]">
                  <th className="py-3 px-4">Event ID &amp; Type</th>
                  <th className="py-3 px-4">Order / Payment</th>
                  <th className="py-3 px-4">Signature</th>
                  <th className="py-3 px-4">Outcome</th>
                  <th className="py-3 px-4">Received</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs">
                {webhookEvents.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <p className="font-mono font-semibold text-slate-900 dark:text-white">
                        {ev.eventType}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {ev.eventId} · {ev.mode.toUpperCase()}
                      </p>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-700 dark:text-slate-200">
                      <div>{ev.orderId || '—'}</div>
                      <div className="text-slate-500 dark:text-slate-400">
                        {ev.paymentId || ev.refundId || '—'}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold ${
                          ev.signatureValid
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            ev.signatureValid ? 'bg-emerald-500' : 'bg-rose-500'
                          }`}
                        />
                        {ev.signatureValid ? 'VALID' : 'INVALID'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-200 max-w-xs">
                      <p className="truncate">
                        {ev.outcome}
                        {ev.duplicateIgnored ? ' (Idempotent Skip)' : ''}
                      </p>
                      {ev.errorMessage && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400 truncate">
                          {ev.errorMessage}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                      {formatDateTime(ev.receivedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Order Inspector Modal */}
      {activeSelectedOrder && (
        <div
          onClick={() => setSelectedOrder(null)}
          className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700 overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Razorpay Order Inspector
                </h3>
                <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {activeSelectedOrder.orderId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                aria-label="Close order details"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-3">
                  <span className="text-[11px] text-slate-500">Customer</span>
                  <p className="mt-1 font-semibold text-slate-900 dark:text-white truncate">
                    {activeSelectedOrder.userEmail || activeSelectedOrder.userName}
                  </p>
                  <p className="font-mono text-[10px] text-slate-500 truncate">
                    {activeSelectedOrder.uid}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-3">
                  <span className="text-[11px] text-slate-500">Amount &amp; Plan</span>
                  <p className="mt-1 font-semibold uppercase text-slate-900 dark:text-white">
                    {activeSelectedOrder.requestedPlan} ·{' '}
                    {formatInr(activeSelectedOrder.finalAmountInr)}
                  </p>
                  <p className="font-mono text-[10px] text-slate-500">
                    Mode: {activeSelectedOrder.mode.toUpperCase()}
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-3 space-y-1 font-mono text-[11px]">
                <p>Status: {activeSelectedOrder.status.toUpperCase()}</p>
                <p>Payment ID: {activeSelectedOrder.paymentId || '—'}</p>
                <p>Method: {activeSelectedOrder.paymentMethod || '—'}</p>
                <p>
                  Signature Verified: {activeSelectedOrder.signatureVerified ? 'YES' : 'NO'}
                </p>
                <p>
                  Webhook Confirmed: {activeSelectedOrder.webhookConfirmed ? 'YES' : 'NO'}
                </p>
                {activeSelectedOrder.failureReason && (
                  <p className="text-rose-600 dark:text-rose-400">
                    Failure: {activeSelectedOrder.failureReason}
                  </p>
                )}
                {activeSelectedOrder.cancellationReason && (
                  <p className="text-slate-600 dark:text-slate-300">
                    Cancel Reason: {activeSelectedOrder.cancellationReason}
                  </p>
                )}
                {activeSelectedOrder.refundId && (
                  <p className="text-violet-600 dark:text-violet-300">
                    Refund ID: {activeSelectedOrder.refundId} (
                    {formatInr(activeSelectedOrder.refundAmountInr || 0)})
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Refund Modal */}
      {refundTarget && (
        <div
          onClick={() => setRefundTarget(null)}
          className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-2xl"
          >
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Issue Full Razorpay Refund
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Refund {formatInr(refundTarget.finalAmountInr)} to{' '}
              <span className="font-semibold">
                {refundTarget.userEmail || refundTarget.userName}
              </span>{' '}
              for payment <code className="font-mono">{refundTarget.paymentId}</code>? This will revert their active subscription to Free.
            </p>
            <input
              type="text"
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="Refund reason"
              className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isRefunding}
                onClick={() => void handleConfirmRefund()}
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isRefunding && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Confirm Full Refund</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
