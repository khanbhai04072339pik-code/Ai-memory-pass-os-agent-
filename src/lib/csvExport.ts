import type { RazorpayOrderRecord, UserProfile } from '../types';

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function triggerCsvDownload(filename: string, headers: string[], rows: unknown[][]): void {
  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  // UTF-8 BOM ensures Excel opens INR symbols and Hindi/UTF-8 names cleanly
  const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function todayStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

export function downloadUsersCsv(users: UserProfile[]): void {
  const headers = [
    'UID',
    'Name',
    'Email',
    'Phone',
    'Auth Provider',
    'Active Plan',
    'Subscription Status',
    'Subscription Expires At',
    'Daily Messages Used',
    'Monthly Messages Used',
    'Active Model',
    'Suspended',
    'Total Tokens Used',
    'Estimated Cost (INR)',
    'Wallet Credits Remaining',
    'Wallet Token Bonus',
    'Joined At',
  ];
  const safeUsers = Array.isArray(users) ? users : [];
  const rows = safeUsers.map((u) => {
    const remainingCredits = Math.max(
      0,
      Number(u?.walletMessageCredits ?? 0) - Number(u?.walletMessagesConsumed ?? 0)
    );
    const plan = u?.activePlan || 'free';
    const expiresLabel =
      plan === 'free'
        ? 'No Expiry'
        : u?.subscriptionExpiresAt
          ? new Date(u.subscriptionExpiresAt).toISOString()
          : '—';
    return [
      u?.uid || '',
      u?.name || '',
      u?.email || '',
      u?.phone || '',
      u?.authProvider || 'password',
      plan.toUpperCase(),
      (u?.subscriptionStatus || 'active').toUpperCase(),
      expiresLabel,
      u?.dailyMessagesUsed ?? 0,
      u?.monthlyMessagesUsed ?? 0,
      u?.activeModel || '',
      u?.isSuspended ? 'YES' : 'NO',
      u?.totalTokensUsed ?? 0,
      Number(u?.estimatedTokenCostInr ?? 0).toFixed(4),
      remainingCredits,
      u?.walletTokenBonus ?? 0,
      new Date(Number(u?.createdAt || Date.now())).toISOString(),
    ];
  });
  triggerCsvDownload(`ai_memory_pass_users_${todayStamp()}.csv`, headers, rows);
}

export function downloadRazorpayPaymentsCsv(orders: RazorpayOrderRecord[]): void {
  const headers = [
    'Order ID',
    'Payment ID',
    'Gateway Mode',
    'Status',
    'User Name',
    'User Email',
    'User UID',
    'Requested Plan',
    'Base Amount (INR)',
    'Discount %',
    'Final Amount (INR)',
    'Promo Code',
    'Signature Verified',
    'Method',
    'Webhook Confirmed',
    'Refund ID',
    'Refund Amount (INR)',
    'Failure / Cancel Reason',
    'Created At',
    'Paid At',
  ];
  const safeOrders = Array.isArray(orders) ? orders : [];
  const rows = safeOrders.map((o) => [
    o?.orderId || '',
    o?.paymentId || '',
    (o?.mode || 'sandbox').toUpperCase(),
    (o?.status || 'created').toUpperCase(),
    o?.userName || '',
    o?.userEmail || '',
    o?.uid || '',
    (o?.requestedPlan || 'pro').toUpperCase(),
    o?.baseAmountInr ?? 0,
    o?.discountPercent ?? 0,
    o?.finalAmountInr ?? 0,
    o?.promoCode || '',
    o?.signatureVerified ? 'YES' : 'NO',
    o?.paymentMethod || '',
    o?.webhookConfirmed ? 'YES' : 'NO',
    o?.refundId || '',
    o?.refundAmountInr ?? '',
    o?.failureReason || o?.cancellationReason || '',
    new Date(Number(o?.createdAt || Date.now())).toISOString(),
    o?.paidAt ? new Date(Number(o.paidAt)).toISOString() : '',
  ]);
  triggerCsvDownload(`ai_memory_pass_razorpay_payments_${todayStamp()}.csv`, headers, rows);
}

export function downloadTokenLeaderboardCsv(users: UserProfile[]): void {
  const safeUsers = Array.isArray(users) ? users : [];
  const ranked = [...safeUsers].sort(
    (a, b) => Number(b?.totalTokensUsed ?? 0) - Number(a?.totalTokensUsed ?? 0)
  );
  const headers = [
    'Rank',
    'User Name',
    'Email / Contact',
    'Plan',
    'Prompt Tokens',
    'Completion Tokens',
    'Total Tokens',
    'Estimated Cost (INR)',
    'Wallet Bonus Tokens',
  ];
  const rows = ranked.map((u, idx) => [
    idx + 1,
    u?.name || '',
    u?.email || u?.phone || u?.uid || '',
    (u?.activePlan || 'free').toUpperCase(),
    u?.totalPromptTokens ?? 0,
    u?.totalCompletionTokens ?? 0,
    u?.totalTokensUsed ?? 0,
    Number(u?.estimatedTokenCostInr ?? 0).toFixed(4),
    u?.walletTokenBonus ?? 0,
  ]);
  triggerCsvDownload(
    `ai_memory_pass_token_leaderboard_${todayStamp()}.csv`,
    headers,
    rows
  );
}
