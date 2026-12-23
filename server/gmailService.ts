import type { GmailMessagePreview, GmailTodaySummary } from '../src/types.ts';

export function maskSensitiveServerText(input: string): string {
  if (!input) return '';
  let text = String(input);

  // 1. Aadhaar (12 digits with optional space/hyphen -> XXXX-XXXX-1234)
  text = text.replace(
    /\b(\d{4})[\s-]?(\d{4})[\s-]?(\d{4})\b/g,
    (_m, _a, _b, last4: string) => `XXXX-XXXX-${last4}`
  );

  // 2. 16-digit card numbers
  text = text.replace(
    /\b(?:\d{4}[\s-]?){3}(\d{4})\b/g,
    (_m, last4: string) => `XXXX-XXXX-XXXX-${last4}`
  );

  // 3. PAN card numbers
  text = text.replace(
    /\b([A-Z]{5})(\d{4})([A-Z])\b/g,
    (_m, _p1, _digits, tail: string) => `XXXXX****${tail}`
  );

  // 4. OTP / Verification codes
  text = text.replace(
    /(\b(?:otp|one[\s-]?time[\s-]?password|verification\s*code|auth\s*code|secret\s*code|security\s*code|ओटीपी)\b[^\d\n]{0,24})(\d{4,8})\b/gi,
    (_m, prefix: string) => `${prefix}******`
  );

  // 5. Passwords / PIN / CVV
  text = text.replace(
    /(\b(?:password|pass\s*code|pwd|upi\s*pin|atm\s*pin|mpin|pin\s*number|cvv|पासवर्ड|पिन)\b[\s:=is-]+)([^\s,;."'<>]{3,28})/gi,
    (_m, prefix: string) => `${prefix}******`
  );

  return text;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseFromHeader(rawFrom: string): { name: string; email: string } {
  const clean = rawFrom.trim();
  const angleMatch = /^(.*?)<([^>]+)>$/.exec(clean);
  if (angleMatch) {
    const name = angleMatch[1].replace(/^["']|["']$/g, '').trim();
    const email = angleMatch[2].trim();
    return {
      name: name || email,
      email,
    };
  }
  if (clean.includes('@')) {
    return { name: clean, email: clean };
  }
  return { name: clean || 'Unknown Sender', email: '' };
}

function computeLocalStartOfTodayMs(nowMs: number, tzOffsetMinutes: number): number {
  const safeOffset = Number.isFinite(tzOffsetMinutes)
    ? Math.max(-840, Math.min(840, Math.round(tzOffsetMinutes)))
    : -330;
  const shiftedMs = nowMs - safeOffset * 60_000;
  const shiftedDate = new Date(shiftedMs);
  const startOfShiftedDay = Date.UTC(
    shiftedDate.getUTCFullYear(),
    shiftedDate.getUTCMonth(),
    shiftedDate.getUTCDate(),
    0,
    0,
    0,
    0
  );
  return startOfShiftedDay + safeOffset * 60_000;
}

function formatLocalTimeLabel(tsMs: number, tzOffsetMinutes: number): string {
  const safeOffset = Number.isFinite(tzOffsetMinutes) ? tzOffsetMinutes : -330;
  const shifted = new Date(tsMs - safeOffset * 60_000);
  const hh = shifted.getUTCHours();
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  const ampm = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}:${mm} ${ampm}`;
}

function formatLocalDateLabel(nowMs: number, tzOffsetMinutes: number): string {
  const safeOffset = Number.isFinite(tzOffsetMinutes) ? tzOffsetMinutes : -330;
  const shifted = new Date(nowMs - safeOffset * 60_000);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return `${days[shifted.getUTCDay()]}, ${shifted.getUTCDate()} ${months[shifted.getUTCMonth()]} ${shifted.getUTCFullYear()}`;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchTodayGmailViaRest(params: {
  gmailAccessToken: string;
  tzOffsetMinutes: number;
  filterImportantOnly?: boolean;
}): Promise<
  | { ok: true; summary: GmailTodaySummary }
  | { ok: false; needsGmailAuth?: boolean; error: string }
> {
  const { gmailAccessToken, tzOffsetMinutes, filterImportantOnly } = params;
  const headers = {
    Authorization: `Bearer ${gmailAccessToken}`,
    Accept: 'application/json',
  };

  try {
    const [profileRes, listRes] = await Promise.all([
      fetchWithTimeout(
        'https://gmail.googleapis.com/gmail/v1/users/me/profile',
        { method: 'GET', headers },
        3500
      ),
      fetchWithTimeout(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(
          'newer_than:2d -in:spam -in:trash'
        )}&maxResults=25`,
        { method: 'GET', headers },
        3800
      ),
    ]);

    if (profileRes.status === 401 || profileRes.status === 403 || listRes.status === 401 || listRes.status === 403) {
      return {
        ok: false,
        needsGmailAuth: true,
        error: 'Gmail की अनुमति समाप्त हो गई है या Gmail scope स्वीकृत नहीं है। कृपया दोबारा "Connect Gmail" करें।',
      };
    }

    if (!listRes.ok) {
      return {
        ok: false,
        error: `Gmail inbox लोड करने में त्रुटि (HTTP ${listRes.status})।`,
      };
    }

    const profileData = profileRes.ok
      ? ((await profileRes.json()) as { emailAddress?: string })
      : {};
    const listData = (await listRes.json()) as {
      messages?: Array<{ id?: string; threadId?: string }>;
    };

    const rawList = Array.isArray(listData.messages) ? listData.messages.slice(0, 20) : [];
    const nowMs = Date.now();
    const startOfTodayMs = computeLocalStartOfTodayMs(nowMs, tzOffsetMinutes);
    const dateLabel = formatLocalDateLabel(nowMs, tzOffsetMinutes);

    if (rawList.length === 0) {
      return {
        ok: true,
        summary: {
          dateLabel,
          totalTodayCount: 0,
          unreadCount: 0,
          importantCount: 0,
          overallSummaryHindi: 'आज अभी तक आपके Gmail इनबॉक्स में कोई नया ईमेल नहीं आया है।',
          messages: [],
          source: 'live_gmail',
          fetchedAt: nowMs,
          connectedEmail: profileData.emailAddress || undefined,
        },
      };
    }

    const detailsSettled = await Promise.allSettled(
      rawList
        .filter((m) => typeof m.id === 'string' && m.id.trim())
        .map(async (m) => {
          const msgUrl = `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(
            m.id!
          )}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date&metadataHeaders=Message-ID`;
          const r = await fetchWithTimeout(msgUrl, { method: 'GET', headers }, 3500);
          if (!r.ok) return null;
          return (await r.json()) as {
            id?: string;
            threadId?: string;
            internalDate?: string;
            labelIds?: string[];
            snippet?: string;
            payload?: {
              headers?: Array<{ name?: string; value?: string }>;
            };
          };
        })
    );

    const todayMessages: GmailMessagePreview[] = [];
    for (const item of detailsSettled) {
      if (item.status !== 'fulfilled' || !item.value || !item.value.id) continue;
      const msg = item.value;
      const internalMs = Number(msg.internalDate || 0);
      if (!Number.isFinite(internalMs) || internalMs < startOfTodayMs) {
        continue;
      }

      const msgHeaders = Array.isArray(msg.payload?.headers) ? msg.payload!.headers! : [];
      const getHeader = (target: string) =>
        msgHeaders.find((h) => (h.name || '').toLowerCase() === target.toLowerCase())?.value || '';

      const fromParsed = parseFromHeader(getHeader('From'));
      const rawSubject = getHeader('Subject').trim() || '(No Subject)';
      const rawSnippet = decodeHtmlEntities(String(msg.snippet || ''));
      const labelIds = Array.isArray(msg.labelIds) ? msg.labelIds : [];
      const isUnread = labelIds.includes('UNREAD');
      const isImportant =
        labelIds.includes('IMPORTANT') ||
        /\b(urgent|important|otp|alert|security|payment|invoice|booking|flight|train|ticket|meeting|interview|salary|bank)\b/i.test(
          `${rawSubject} ${rawSnippet}`
        );

      todayMessages.push({
        id: String(msg.id),
        threadId: msg.threadId || undefined,
        messageIdHeader: getHeader('Message-ID') || undefined,
        from: maskSensitiveServerText(fromParsed.name),
        fromEmail: fromParsed.email,
        subject: maskSensitiveServerText(rawSubject),
        snippetMasked: maskSensitiveServerText(rawSnippet),
        receivedAtLabel: formatLocalTimeLabel(internalMs, tzOffsetMinutes),
        receivedAtMs: internalMs,
        isUnread,
        isImportant,
      });
    }

    todayMessages.sort((a, b) => b.receivedAtMs - a.receivedAtMs);
    const filteredList = filterImportantOnly
      ? todayMessages.filter((m) => m.isImportant || m.isUnread)
      : todayMessages;

    const totalTodayCount = todayMessages.length;
    const unreadCount = todayMessages.filter((m) => m.isUnread).length;
    const importantCount = todayMessages.filter((m) => m.isImportant).length;

    const fallbackSummaryHindi =
      totalTodayCount === 0
        ? `आज (${dateLabel}) आपके इनबॉक्स में कोई नया ईमेल नहीं आया है।`
        : `आज (${dateLabel}) कुल ${totalTodayCount} ईमेल आए हैं — ${unreadCount} अनरीड और ${importantCount} ज़रूरी ईमेल हैं।`;

    return {
      ok: true,
      summary: {
        dateLabel,
        totalTodayCount,
        unreadCount,
        importantCount,
        overallSummaryHindi: fallbackSummaryHindi,
        messages: filteredList.slice(0, 15),
        source: 'live_gmail',
        fetchedAt: nowMs,
        connectedEmail: profileData.emailAddress || undefined,
      },
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      error: isAbort
        ? 'Gmail से संपर्क करने में समय सीमा समाप्त हुई। कृपया नेटवर्क जांचकर दोबारा प्रयास करें।'
        : err instanceof Error
          ? err.message
          : 'Gmail inbox पढ़ने में त्रुटि हुई।',
    };
  }
}

function sanitizeHeaderValue(value: string): string {
  return String(value || '').replace(/[\r\n]+/g, ' ').trim();
}

export function buildRfc2822Base64UrlMessage(params: {
  to: string;
  subject: string;
  body: string;
  replyToMessageId?: string;
}): string {
  const safeTo = sanitizeHeaderValue(params.to);
  const safeSubject = sanitizeHeaderValue(params.subject) || '(No Subject)';
  const encodedSubject = `=?UTF-8?B?${Buffer.from(safeSubject, 'utf8').toString('base64')}?=`;
  const safeBody = String(params.body || '').replace(/\r?\n/g, '\r\n');

  const headerLines = [
    `To: ${safeTo}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
  ];

  const cleanReplyId = sanitizeHeaderValue(params.replyToMessageId || '');
  if (cleanReplyId && cleanReplyId.startsWith('<') && cleanReplyId.endsWith('>')) {
    headerLines.push(`In-Reply-To: ${cleanReplyId}`);
    headerLines.push(`References: ${cleanReplyId}`);
  }

  const mimeMessage = `${headerLines.join('\r\n')}\r\n\r\n${safeBody}`;
  return Buffer.from(mimeMessage, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export async function sendGmailViaRest(params: {
  gmailAccessToken: string;
  to: string;
  subject: string;
  body: string;
  threadId?: string;
  replyToMessageId?: string;
}): Promise<
  | { ok: true; sentMessageId: string }
  | { ok: false; needsGmailAuth?: boolean; error: string }
> {
  const raw = buildRfc2822Base64UrlMessage({
    to: params.to,
    subject: params.subject,
    body: params.body,
    replyToMessageId: params.replyToMessageId,
  });

  const payload: { raw: string; threadId?: string } = { raw };
  if (params.threadId && /^[a-zA-Z0-9_-]{3,128}$/.test(params.threadId.trim())) {
    payload.threadId = params.threadId.trim();
  }

  try {
    const res = await fetchWithTimeout(
      'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.gmailAccessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      },
      4500
    );

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        needsGmailAuth: true,
        error: 'Gmail send अनुमति समाप्त हो गई है या स्वीकृत नहीं है। कृपया दोबारा "Connect Gmail" करें।',
      };
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        error: `Gmail भेजने में त्रुटि (HTTP ${res.status})${errText ? ': कृपया ईमेल पता जांचें।' : '।'}`,
      };
    }

    const data = (await res.json()) as { id?: string };
    return {
      ok: true,
      sentMessageId: data.id || `gmail_${Date.now()}`,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      error: isAbort
        ? 'Gmail भेजने में समय सीमा समाप्त हुई।'
        : err instanceof Error
          ? err.message
          : 'Gmail भेजने में समस्या आई।',
    };
  }
}
