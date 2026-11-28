import type { PaymentVerificationRequest, UserProfile } from '../types';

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
    'Active Model',
    'Suspended',
    'Total Tokens Used',
    'Estimated Cost (INR)',
    'Wallet Credits Remaining',
    'Wallet Token Bonus',
    'Joined At',
  ];
  const rows = users.map((u) => {
    const remainingCredits = Math.max(
      0,
      (u.walletMessageCredits ?? 0) - (u.walletMessagesConsumed ?? 0)
    );
    return [
      u.uid,
      u.name,
      u.email || '',
      u.phone || '',
      u.authProvider,
      u.activePlan.toUpperCase(),
      u.activeModel,
      u.isSuspended ? 'YES' : 'NO',
      u.totalTokensUsed ?? 0,
      (u.estimatedTokenCostInr ?? 0).toFixed(4),
      remainingCredits,
      u.walletTokenBonus ?? 0,
      new Date(u.createdAt).toISOString(),
    ];
  });
  triggerCsvDownload(`ai_memory_pass_users_${todayStamp()}.csv`, headers, rows);
}

export function downloadPaymentsCsv(requests: PaymentVerificationRequest[]): void {
  const headers = [
    'Request ID',
    'User Name',
    'User Email',
    'User UID',
    'Current Plan',
    'Requested Plan',
    'Amount (INR)',
    'UTR Number',
    'Transaction Ref',
    'Promo Code',
    'Discount %',
    'Status',
    'Admin Note',
    'Created At',
  ];
  const rows = requests.map((r) => [
    r.id,
    r.userName,
    r.userEmail,
    r.uid,
    r.currentPlan.toUpperCase(),
    r.requestedPlan.toUpperCase(),
    r.amountInr,
    r.utrNumber || '',
    r.transactionRef,
    r.promoCode || '',
    r.discountPercent ?? 0,
    r.status.toUpperCase(),
    r.adminNote || '',
    new Date(r.createdAt).toISOString(),
  ]);
  triggerCsvDownload(`ai_memory_pass_payments_utr_${todayStamp()}.csv`, headers, rows);
}

export function downloadTokenLeaderboardCsv(users: UserProfile[]): void {
  const ranked = [...users].sort(
    (a, b) => (b.totalTokensUsed ?? 0) - (a.totalTokensUsed ?? 0)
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
    u.name,
    u.email || u.phone || u.uid,
    u.activePlan.toUpperCase(),
    u.totalPromptTokens ?? 0,
    u.totalCompletionTokens ?? 0,
    u.totalTokensUsed ?? 0,
    (u.estimatedTokenCostInr ?? 0).toFixed(4),
    u.walletTokenBonus ?? 0,
  ]);
  triggerCsvDownload(
    `ai_memory_pass_token_leaderboard_${todayStamp()}.csv`,
    headers,
    rows
  );
}
