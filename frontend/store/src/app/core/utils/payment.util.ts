export interface PaymentEntry {
  payment_mode: string;
  amount: number;
}

export function formatCompactPaymentAmount(value: number): string {
  const num = Math.round((Number(value) || 0) * 100) / 100;
  if (Math.abs(num - Math.round(num)) < 1e-9) {
    return String(Math.round(num));
  }
  return num.toFixed(2);
}

export function normalizePaymentModeLabel(mode: string): string {
  const raw = String(mode || '').trim();
  const lower = raw.toLowerCase();
  if (!lower || lower === 'ca' || lower === 'cash') return 'Cash';
  if (lower === 'up' || lower === 'upi') return 'UPI';
  if (lower === 'cd' || lower === 'card') return 'Card';
  if (lower === 'ch' || lower === 'cheque') return 'Cheque';
  return raw;
}

export function parsePaymentEntries(source: any, fallbackAmount = 0): PaymentEntry[] {
  const arr = Array.isArray(source?.payments)
    ? source.payments
    : Array.isArray(source?.header?.payments)
      ? source.header.payments
      : null;

  if (arr && arr.length > 0) {
    return arr
      .map((p: any) => ({
        payment_mode: normalizePaymentModeLabel(p?.payment_mode || 'Cash'),
        amount: Math.round((Number(p?.amount) || 0) * 100) / 100,
      }))
      .filter((p: PaymentEntry) => p.payment_mode && p.amount > 0);
  }

  const modeStr =
    typeof source === 'string'
      ? source
      : String(source?.payment_mode || source?.header?.payment_mode || 'Cash');

  const trimmed = modeStr.trim();
  if (!trimmed) {
    return [{ payment_mode: 'Cash', amount: Number(fallbackAmount || 0) }];
  }

  // Parse formatted split string such as "Cash - 20, UPI - 30"
  if (trimmed.includes(',') || /\s*-\s*\d/.test(trimmed)) {
    const parts = trimmed
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    const parsed: PaymentEntry[] = [];
    for (const part of parts) {
      const m = part.match(/^(.+?)\s*-\s*([0-9]+(?:\.[0-9]+)?)$/);
      if (m) {
        parsed.push({
          payment_mode: normalizePaymentModeLabel(m[1]),
          amount: Math.round(parseFloat(m[2]) * 100) / 100,
        });
      }
    }
    if (parsed.length > 0) {
      return parsed;
    }
  }

  return [
    {
      payment_mode: normalizePaymentModeLabel(trimmed),
      amount: Number(fallbackAmount || 0),
    },
  ];
}

export function formatPaymentSummary(
  payments: PaymentEntry[] | undefined | null,
  fallbackMode = 'Cash',
): string {
  const valid = (payments || []).filter((p) => p?.payment_mode && Number(p?.amount) > 0);
  if (valid.length === 0) {
    return fallbackMode || 'Cash';
  }
  if (valid.length === 1) {
    return normalizePaymentModeLabel(valid[0].payment_mode);
  }
  return valid
    .map((p) => `${normalizePaymentModeLabel(p.payment_mode)} - ${formatCompactPaymentAmount(p.amount)}`)
    .join(', ');
}

export function getDisplayPaymentMode(record: any): string {
  const payments = Array.isArray(record?.payments)
    ? record.payments
    : Array.isArray(record?.header?.payments)
      ? record.header.payments
      : null;

  if (payments && payments.length > 0) {
    return formatPaymentSummary(payments, record?.payment_mode || 'Cash');
  }
  return record?.payment_mode || record?.header?.payment_mode || 'Cash';
}

function modeMatches(mode: string, target: string): boolean {
  const m = String(mode || '').trim().toLowerCase();
  const t = String(target || '').trim().toLowerCase();
  if (!t || t === 'all') return true;
  if (t === 'ca' || t === 'cash') return m === 'ca' || m.includes('cash');
  if (t === 'up' || t === 'upi') return m === 'up' || m.includes('upi');
  if (t === 'cd' || t === 'card' || t === 'debit') return m === 'cd' || m.includes('card') || m.includes('debit');
  if (t === 'ch' || t === 'cheque') return m === 'ch' || m.includes('cheque') || m.includes('chq');
  return m.includes(t);
}

export function matchesPaymentFilter(recordOrMode: any, selectedMode: string): boolean {
  if (!selectedMode || selectedMode.toLowerCase() === 'all') return true;
  const entries = parsePaymentEntries(recordOrMode);
  if (entries.some((e) => modeMatches(e.payment_mode, selectedMode))) {
    return true;
  }
  const rawMode =
    typeof recordOrMode === 'string'
      ? recordOrMode
      : String(recordOrMode?.payment_mode || '');
  return modeMatches(rawMode, selectedMode);
}

export function getModeAmountFromRecord(
  row: any,
  mode: 'CASH' | 'UPI' | 'CHEQUE' | 'CARD',
): number {
  const entries = parsePaymentEntries(row);
  if (Array.isArray(row?.payments) && row.payments.length > 0) {
    return entries
      .filter((e) => modeMatches(e.payment_mode, mode))
      .reduce((sum, e) => sum + Number(e.amount || 0), 0);
  }

  if (entries.length > 1) {
    return entries
      .filter((e) => modeMatches(e.payment_mode, mode))
      .reduce((sum, e) => sum + Number(e.amount || 0), 0);
  }

  const total = Number(row?.total_amount ?? row?.bill_amount ?? 0);
  const pMode = String(row?.payment_mode || 'Cash').toUpperCase();

  switch (mode) {
    case 'CASH':
      return row?.cash_amount !== undefined
        ? Number(row.cash_amount)
        : (pMode.includes('CASH') || pMode === 'CA' ? total : 0);
    case 'UPI':
      return row?.upi_amount !== undefined
        ? Number(row.upi_amount)
        : (pMode.includes('UPI') || pMode === 'UP' ? total : 0);
    case 'CHEQUE':
      return row?.cheque_amount !== undefined
        ? Number(row.cheque_amount)
        : (pMode.includes('CHEQUE') || pMode.includes('CHQ') || pMode === 'CH' ? total : 0);
    case 'CARD':
      return row?.debit_amount !== undefined
        ? Number(row.debit_amount)
        : (pMode.includes('CARD') || pMode.includes('DEBIT') || pMode === 'CD' ? total : 0);
    default:
      return 0;
  }
}
