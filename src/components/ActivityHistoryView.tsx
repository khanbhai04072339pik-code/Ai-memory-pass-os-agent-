import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CalendarCheck2,
  Car,
  CheckCircle2,
  Clock,
  CreditCard,
  History,
  Loader2,
  Plane,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  TrainFront,
  Trash2,
  WalletCards,
  X,
  XCircle,
} from 'lucide-react';
import type {
  ActivityHistoryCategory,
  ActivityHistoryEntry,
  ActivityHistoryInput,
  ActivityHistoryStatus,
  ActivityPaymentMethod,
} from '../types';

interface ActivityHistoryViewProps {
  entries: ActivityHistoryEntry[];
  isLoading: boolean;
  errorMessage?: string | null;
  onRetrySync?: () => void;
  onAddEntry: (
    input: ActivityHistoryInput,
    options?: { syncToHisab?: boolean }
  ) => Promise<void>;
  onUpdateStatus: (
    activityId: string,
    status: ActivityHistoryStatus
  ) => Promise<void>;
  onDeleteEntry: (activityId: string) => Promise<void>;
  onOpenHisabNotes?: () => void;
  onBack: () => void;
}

type HistoryFilterTab = 'all' | 'travel' | 'booking' | 'payment' | 'actions';

const FILTER_TABS: Array<{ id: HistoryFilterTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'travel', label: 'Travel' },
  { id: 'booking', label: 'Bookings' },
  { id: 'payment', label: 'Payments' },
  { id: 'actions', label: 'Actions' },
];

const CATEGORY_OPTIONS: Array<{
  value: ActivityHistoryCategory;
  label: string;
}> = [
  { value: 'travel_flight', label: 'Flight / Air Travel' },
  { value: 'travel_train', label: 'Train / Rail' },
  { value: 'travel_cab', label: 'Cab / Auto / Ride' },
  { value: 'booking', label: 'Hotel / Event Booking' },
  { value: 'payment', label: 'UPI / Plan Payment' },
  { value: 'app_action', label: 'AI / System Action' },
  { value: 'other', label: 'Other Activity' },
];

const STATUS_OPTIONS: Array<{
  value: ActivityHistoryStatus;
  label: string;
}> = [
  { value: 'completed', label: 'Completed' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'pending_approval', label: 'Pending Approval' },
  { value: 'cancelled', label: 'Cancelled' },
];

const PAYMENT_METHODS: ActivityPaymentMethod[] = [
  'UPI',
  'Card',
  'Wallet',
  'Cash',
  'N/A',
];

const APP_PRESETS = [
  'MakeMyTrip',
  'IRCTC Rail Connect',
  'Ola',
  'Uber',
  'Rapido',
  'Zomato',
  'Swiggy',
  'Google Pay (GPay)',
  'PhonePe',
  'Razorpay',
  'Booking.com',
  'RedBus',
  'Amazon',
  'Flipkart',
  'System',
];

function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatDateTimeShort(ms: number): string {
  if (!ms || ms <= 0) return 'Just now';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

function getCategoryMeta(category: ActivityHistoryCategory): {
  label: string;
  icon: React.FC<{ className?: string }>;
  iconBoxClass: string;
} {
  switch (category) {
    case 'travel_flight':
      return {
        label: 'Flight',
        icon: Plane,
        iconBoxClass:
          'text-sky-600 dark:text-sky-300 bg-sky-500/12 border-sky-400/25',
      };
    case 'travel_train':
      return {
        label: 'Train',
        icon: TrainFront,
        iconBoxClass:
          'text-indigo-600 dark:text-indigo-300 bg-indigo-500/12 border-indigo-400/25',
      };
    case 'travel_cab':
      return {
        label: 'Cab',
        icon: Car,
        iconBoxClass:
          'text-amber-600 dark:text-amber-300 bg-amber-500/12 border-amber-400/25',
      };
    case 'booking':
      return {
        label: 'Booking',
        icon: CalendarCheck2,
        iconBoxClass:
          'text-violet-600 dark:text-violet-300 bg-violet-500/12 border-violet-400/25',
      };
    case 'payment':
      return {
        label: 'Payment',
        icon: CreditCard,
        iconBoxClass:
          'text-emerald-600 dark:text-emerald-300 bg-emerald-500/12 border-emerald-400/25',
      };
    case 'app_action':
      return {
        label: 'System Action',
        icon: Sparkles,
        iconBoxClass:
          'text-blue-600 dark:text-cyan-300 bg-blue-500/12 border-blue-400/25',
      };
    default:
      return {
        label: 'Activity',
        icon: Sparkles,
        iconBoxClass:
          'text-slate-600 dark:text-slate-300 bg-slate-500/12 border-slate-400/25',
      };
  }
}

function getStatusMeta(status: ActivityHistoryStatus): {
  label: string;
  icon: React.FC<{ className?: string }>;
  badgeClass: string;
} {
  switch (status) {
    case 'completed':
      return {
        label: 'Completed',
        icon: CheckCircle2,
        badgeClass:
          'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
      };
    case 'scheduled':
      return {
        label: 'Scheduled',
        icon: Clock,
        badgeClass:
          'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25',
      };
    case 'pending_approval':
      return {
        label: 'Pending',
        icon: AlertCircle,
        badgeClass:
          'bg-amber-500/14 text-amber-700 dark:text-amber-300 border-amber-500/30',
      };
    case 'cancelled':
      return {
        label: 'Cancelled',
        icon: XCircle,
        badgeClass:
          'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25',
      };
  }
}

export const ActivityHistoryView: React.FC<ActivityHistoryViewProps> = ({
  entries,
  isLoading,
  errorMessage,
  onRetrySync,
  onAddEntry,
  onUpdateStatus,
  onDeleteEntry,
  onOpenHisabNotes,
  onBack,
}) => {
  const safeEntries = Array.isArray(entries) ? entries : [];

  const [filterTab, setFilterTab] = useState<HistoryFilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);

  // Add Entry form state
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ActivityHistoryCategory>('travel_flight');
  const [appName, setAppName] = useState('MakeMyTrip');
  const [destinationOrRoute, setDestinationOrRoute] = useState('');
  const [status, setStatus] = useState<ActivityHistoryStatus>('completed');
  const [amountInr, setAmountInr] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<ActivityPaymentMethod>('UPI');
  const [notes, setNotes] = useState('');
  const [syncToHisab, setSyncToHisab] = useState(true);

  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const metrics = useMemo(() => {
    let tripsAndBookingsCount = 0;
    let totalSpendInr = 0;
    let completedCount = 0;
    let upcomingCount = 0;
    let paidCount = 0;

    for (const item of safeEntries) {
      if (
        item.category === 'travel_flight' ||
        item.category === 'travel_train' ||
        item.category === 'travel_cab' ||
        item.category === 'booking'
      ) {
        tripsAndBookingsCount += 1;
      }
      if (item.status === 'completed') completedCount += 1;
      if (item.status === 'scheduled' || item.status === 'pending_approval') {
        upcomingCount += 1;
      }
      if (item.amountInr > 0 && item.status !== 'cancelled') {
        totalSpendInr += item.amountInr;
        paidCount += 1;
      }
    }

    return {
      totalCount: safeEntries.length,
      tripsAndBookingsCount,
      totalSpendInr,
      completedCount,
      upcomingCount,
      paidCount,
    };
  }, [safeEntries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return safeEntries.filter((entry) => {
      if (filterTab === 'travel') {
        if (
          entry.category !== 'travel_flight' &&
          entry.category !== 'travel_train' &&
          entry.category !== 'travel_cab'
        ) {
          return false;
        }
      } else if (filterTab === 'booking') {
        if (entry.category !== 'booking') return false;
      } else if (filterTab === 'payment') {
        if (entry.category !== 'payment') return false;
      } else if (filterTab === 'actions') {
        if (entry.category !== 'app_action' && entry.category !== 'other') {
          return false;
        }
      }

      if (!q) return true;
      const haystack = [
        entry.title,
        entry.appName,
        entry.destinationOrRoute || '',
        entry.notes || '',
        entry.metaSummary || '',
        entry.paymentMethod || '',
        entry.status,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [safeEntries, filterTab, searchQuery]);

  const parsedAmount = Number(amountInr || 0);
  const canSyncHisab = Number.isFinite(parsedAmount) && parsedAmount > 0;

  const resetForm = () => {
    setTitle('');
    setDestinationOrRoute('');
    setAmountInr('');
    setNotes('');
    setFormError(null);
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanApp = appName.trim() || 'System';
    if (!cleanTitle) {
      setFormError('Please enter an activity or trip title.');
      return;
    }
    if (Number.isNaN(parsedAmount) || parsedAmount < 0) {
      setFormError('Amount must be 0 or a positive ₹ value.');
      return;
    }

    setFormError(null);
    setIsSaving(true);
    try {
      await onAddEntry(
        {
          title: cleanTitle,
          category,
          appName: cleanApp,
          destinationOrRoute: destinationOrRoute.trim() || undefined,
          status,
          amountInr: parsedAmount,
          paymentMethod,
          notes: notes.trim() || undefined,
        },
        { syncToHisab: syncToHisab && canSyncHisab }
      );
      resetForm();
      setShowAddForm(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to save activity entry.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleChangeStatus = async (
    entry: ActivityHistoryEntry,
    nextStatus: ActivityHistoryStatus
  ) => {
    if (entry.status === nextStatus || busyRowId) return;
    setBusyRowId(entry.id);
    try {
      await onUpdateStatus(entry.id, nextStatus);
    } catch {
      // Handled by listener/error boundary cleanly
    } finally {
      setBusyRowId(null);
    }
  };

  const handleConfirmDelete = async (entryId: string) => {
    if (busyRowId) return;
    setBusyRowId(entryId);
    try {
      await onDeleteEntry(entryId);
      setConfirmDeleteId(null);
    } catch {
      // Non-fatal
    } finally {
      setBusyRowId(null);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 w-full overflow-y-auto px-4 sm:px-6 py-5">
      <div className="max-w-5xl mx-auto w-full space-y-5 pb-4">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to Chat"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl cosmic-card text-slate-700 dark:text-slate-200 hover:border-cyan-400/50 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1
                className="font-display text-lg sm:text-xl font-semibold text-slate-900 dark:text-white truncate"
                style={{ textWrap: 'balance' }}
              >
                Activity &amp; Expense History
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Expenses, trips, Razorpay payments &amp; personal activity logs
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenHisabNotes && (
              <button
                type="button"
                onClick={onOpenHisabNotes}
                className="min-h-[44px] px-3.5 py-2 rounded-xl cosmic-card text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-emerald-400/50 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <WalletCards className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span className="hidden sm:inline">Auto-Hisab</span>
                <span className="sm:hidden">Hisab</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowAddForm((prev) => !prev)}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-[0_4px_16px_rgba(37,99,235,0.28)] hover:brightness-105 cursor-pointer whitespace-nowrap"
            >
              {showAddForm ? (
                <>
                  <X className="w-4 h-4" />
                  <span>Close</span>
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4" />
                  <span>Add Entry</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Summary KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-2xl cosmic-card p-4 space-y-1">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Total Actions
            </p>
            <p className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {metrics.totalCount}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {metrics.completedCount} completed · {metrics.upcomingCount} upcoming
            </p>
          </div>

          <div className="rounded-2xl cosmic-card p-4 space-y-1">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Trips &amp; Bookings
            </p>
            <p className="font-mono text-2xl font-bold tabular-nums text-sky-600 dark:text-cyan-300">
              {metrics.tripsAndBookingsCount}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Flights · Trains · Cabs · Hotels
            </p>
          </div>

          <div className="rounded-2xl cosmic-card p-4 space-y-1">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Total Spend
            </p>
            <p className="font-mono text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
              {formatINR(metrics.totalSpendInr)}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {metrics.paidCount} paid records
            </p>
          </div>
        </div>

        {/* Collapsible Add Entry Form */}
        {showAddForm && (
          <form
            onSubmit={handleSaveEntry}
            className="rounded-2xl cosmic-card cosmic-card-glow p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
                Log Trip, Booking, Payment or App Action
              </h2>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                aria-label="Close add entry form"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="rounded-xl bg-rose-500/12 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Title *
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Dubai 1-Month Tour Flight"
                  className="w-full min-h-[42px] rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/20 px-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) =>
                    setCategory(e.target.value as ActivityHistoryCategory)
                  }
                  className="w-full min-h-[42px] rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/20 px-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-cyan-400"
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Service / Source Name
                </label>
                <input
                  type="text"
                  maxLength={64}
                  list="activity-app-presets"
                  value={appName}
                  onChange={(e) => setAppName(e.target.value)}
                  placeholder="e.g. Razorpay, IRCTC, MakeMyTrip, Cash"
                  className="w-full min-h-[42px] rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/20 px-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-cyan-400"
                />
                <datalist id="activity-app-presets">
                  {APP_PRESETS.map((preset) => (
                    <option key={preset} value={preset} />
                  ))}
                </datalist>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Route / Destination / Details
                </label>
                <input
                  type="text"
                  maxLength={160}
                  value={destinationOrRoute}
                  onChange={(e) => setDestinationOrRoute(e.target.value)}
                  placeholder="e.g. Delhi → Dubai · 30 Days"
                  className="w-full min-h-[42px] rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/20 px-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Status
                </label>
                <select
                  value={status}
                  onChange={(e) =>
                    setStatus(e.target.value as ActivityHistoryStatus)
                  }
                  className="w-full min-h-[42px] rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/20 px-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-cyan-400"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Amount (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={amountInr}
                    onChange={(e) => setAmountInr(e.target.value)}
                    placeholder="0"
                    className="w-full min-h-[42px] rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/20 px-3 text-sm font-mono tabular-nums text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-cyan-400"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Payment Mode
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) =>
                      setPaymentMethod(e.target.value as ActivityPaymentMethod)
                    }
                    className="w-full min-h-[42px] rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/20 px-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-cyan-400"
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Notes (Optional)
              </label>
              <input
                type="text"
                maxLength={600}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="PNR, booking reference, return date, or extra details…"
                className="w-full min-h-[42px] rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/20 px-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label
                className={`inline-flex items-center gap-2 text-xs cursor-pointer select-none ${
                  canSyncHisab
                    ? 'text-slate-700 dark:text-slate-200'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={!canSyncHisab}
                  checked={syncToHisab && canSyncHisab}
                  onChange={(e) => setSyncToHisab(e.target.checked)}
                  className="w-4 h-4 rounded accent-emerald-500 cursor-pointer"
                />
                <span>Also add this ₹ spend to Auto-Hisab ledger</span>
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    resetForm();
                    setShowAddForm(false);
                  }}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-blue-400/20 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                >
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isSaving ? 'Saving…' : 'Save Record'}</span>
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Filter Tabs & Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl cosmic-card overflow-x-auto max-w-full">
            {FILTER_TABS.map((tab) => {
              const active = filterTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 rounded-xl cosmic-card px-3 min-h-[42px] sm:w-72">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search app, route, city…"
              className="w-full bg-transparent text-xs sm:text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="min-h-[32px] min-w-[32px] flex items-center justify-center text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Non-blocking Error Banner with Retry */}
        {errorMessage && (
          <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-800 dark:text-amber-200">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
              <span>{errorMessage}</span>
            </div>
            {onRetrySync && (
              <button
                type="button"
                onClick={onRetrySync}
                className="min-h-[36px] px-3 py-1 rounded-xl bg-amber-500 text-slate-950 font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}

        {/* Loading Skeleton / Empty / Ledger List */}
        {isLoading && safeEntries.length === 0 ? (
          <div className="rounded-2xl cosmic-card divide-y divide-slate-200/75 dark:divide-blue-400/12">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="p-4 flex items-center gap-3.5 animate-pulse">
                <div className="w-10 h-10 rounded-xl bg-slate-200 dark:bg-white/10 shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-48 rounded bg-slate-200 dark:bg-white/10" />
                  <div className="h-3 w-32 rounded bg-slate-200 dark:bg-white/10" />
                </div>
                <div className="h-5 w-16 rounded bg-slate-200 dark:bg-white/10 shrink-0" />
              </div>
            ))}
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="rounded-2xl cosmic-card p-8 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-blue-500/12 border border-blue-400/25 flex items-center justify-center mx-auto">
              <History className="w-6 h-6 text-blue-600 dark:text-cyan-400" />
            </div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              {safeEntries.length === 0
                ? 'No Activity, Trips or Payments Yet'
                : 'No Matching Records'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {safeEntries.length === 0
                ? 'Your Razorpay upgrades, trips, bookings, and logged expenses appear here automatically.'
                : 'Try switching your category filter or clearing the search query.'}
            </p>
            <div className="pt-1 flex items-center justify-center gap-2.5">
              {safeEntries.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setFilterTab('all');
                    setSearchQuery('');
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-xl cosmic-card text-xs font-semibold text-slate-800 dark:text-slate-100 hover:border-cyan-400/50 cursor-pointer"
                >
                  Reset Filters
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowAddForm(true)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Log First Entry</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="rounded-2xl cosmic-card divide-y divide-slate-200/75 dark:divide-blue-400/12 overflow-hidden">
            {filteredEntries.map((entry) => {
              const catMeta = getCategoryMeta(entry.category);
              const CatIcon = catMeta.icon;
              const statusMeta = getStatusMeta(entry.status);
              const StatusIcon = statusMeta.icon;
              const isBusy = busyRowId === entry.id;
              const isConfirmingDelete = confirmDeleteId === entry.id;

              return (
                <div
                  key={entry.id}
                  className="p-4 hover:bg-slate-900/[0.02] dark:hover:bg-white/[0.02] transition-colors space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${catMeta.iconBoxClass}`}
                      >
                        <CatIcon className="w-4 h-4" />
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-white break-words">
                            {entry.title}
                          </h3>
                          {entry.destinationOrRoute && (
                            <span className="text-xs font-medium text-blue-600 dark:text-cyan-300">
                              {entry.destinationOrRoute}
                            </span>
                          )}
                        </div>

                        <p className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {entry.appName}
                          </span>
                          <span>·</span>
                          <span>{catMeta.label}</span>
                          <span>·</span>
                          <span>{formatDateTimeShort(entry.createdAt)}</span>
                          {entry.paymentMethod && entry.paymentMethod !== 'N/A' && (
                            <>
                              <span>·</span>
                              <span>{entry.paymentMethod}</span>
                            </>
                          )}
                          {entry.hisabEntryId && (
                            <>
                              <span>·</span>
                              <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                                Hisab Synced
                              </span>
                            </>
                          )}
                        </p>

                        {(entry.notes || entry.metaSummary) && (
                          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed break-words">
                            {entry.notes || entry.metaSummary}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <span className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                        {entry.amountInr > 0 ? formatINR(entry.amountInr) : '—'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-semibold ${statusMeta.badgeClass}`}
                      >
                        <StatusIcon className="w-3 h-3 shrink-0" />
                        <span>{statusMeta.label}</span>
                      </span>
                    </div>
                  </div>

                  {/* Row Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pl-13 pt-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {entry.status !== 'completed' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleChangeStatus(entry, 'completed')}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 cursor-pointer"
                        >
                          Mark Completed
                        </button>
                      )}
                      {entry.status === 'pending_approval' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleChangeStatus(entry, 'scheduled')}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg border border-sky-500/30 bg-sky-500/10 text-[11px] font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 disabled:opacity-50 cursor-pointer"
                        >
                          Mark Scheduled
                        </button>
                      )}
                      {entry.status !== 'cancelled' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleChangeStatus(entry, 'cancelled')}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-blue-400/20 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:border-rose-400/50 hover:text-rose-600 dark:hover:text-rose-300 disabled:opacity-50 cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                    </div>

                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleConfirmDelete(entry.id)}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {isBusy ? 'Deleting…' : 'Confirm Delete'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-blue-400/20 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          Keep
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(entry.id)}
                        aria-label={`Delete ${entry.title}`}
                        className="min-h-[34px] min-w-[34px] px-2 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 inline-flex items-center justify-center gap-1 text-[11px] cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span className="sr-only sm:not-sr-only">Delete</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
