import type { TransactionRecord } from '../types/paguei';

export const PAGUEI_FEE_RATE = 0.04;
export const PAGUEI_FEE_PERCENT = 4;

export function calculateFeeBreakdown(grossAmount: number, feeRate = PAGUEI_FEE_RATE) {
  const safeGross = Math.max(0, Math.round(grossAmount));
  const safeRate = Math.min(0.5, Math.max(0, feeRate));
  const feeAmount = Math.round(safeGross * safeRate);
  const netAmount = safeGross - feeAmount;
  return {
    grossAmount: safeGross,
    feeAmount,
    netAmount,
  };
}

export function formatFeePercentLabel(feePercent = PAGUEI_FEE_PERCENT): string {
  return Number.isInteger(feePercent)
    ? `${feePercent}%`
    : `${feePercent.toFixed(1).replace('.', ',')}%`;
}

export function formatKwanza(value: number, showDecimals = false): string {
  const formatted = new Intl.NumberFormat('pt-AO', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(value);
  return `${formatted} Kz`;
}

/**
 * Formats Angolan mobile phone (9 digits starting with 9): "923 456 789"
 */
export function formatAngolanPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 9);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
}

export function isValidAngolanPhone(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  return /^9[1-9]\d{7}$/.test(digits);
}

/**
 * Enforces Angolan Bilhete de Identidade format: 9 digits + 2 uppercase province letters + 3 digits (e.g. 004512890LA042)
 */
export function formatAngolanBI(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^0-9A-Z]/g, '');
  let out = '';
  for (let i = 0; i < cleaned.length && out.length < 14; i++) {
    const ch = cleaned[i];
    const pos = out.length;
    if (pos < 9) {
      if (/\d/.test(ch)) out += ch;
    } else if (pos < 11) {
      if (/[A-Z]/.test(ch)) out += ch;
    } else {
      if (/\d/.test(ch)) out += ch;
    }
  }
  return out;
}

export function isValidAngolanBI(raw: string): boolean {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  return /^\d{9}[A-Z]{2}\d{3}$/.test(cleaned);
}

/**
 * Enforces Angolan IBAN format: AO06 + 21 digits, grouped in blocks of 4 (e.g. AO06 0040 0000 1234 5678 9012 3)
 */
export function formatAngolanIBAN(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleaned) return '';

  let bodyDigits = '';
  if (cleaned.startsWith('AO06')) {
    bodyDigits = cleaned.slice(4).replace(/\D/g, '').slice(0, 21);
  } else if (cleaned.startsWith('AO')) {
    bodyDigits = cleaned.replace(/^AO0?6?/, '').replace(/\D/g, '').slice(0, 21);
  } else {
    bodyDigits = cleaned.replace(/\D/g, '').slice(0, 21);
  }

  const full = `AO06${bodyDigits}`;
  return full.replace(/(.{4})(?=.)/g, '$1 ').trim();
}

export function isValidAngolanIBAN(raw: string): boolean {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  return /^AO06\d{21}$/.test(cleaned);
}

export function slugifyProductName(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  return base || 'produto-express';
}

/**
 * Formats any Date, ISO string, or timestamp into a full Angolan date + time string:
 * "DD/MM/YYYY · HH:mm:ss" (or "DD/MM/YYYY · HH:mm" when includeSeconds is false).
 */
export function formatEventDateTime(
  input: Date | string | number = new Date(),
  options: { includeSeconds?: boolean } = {},
): string {
  const { includeSeconds = true } = options;
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    return formatEventDateTime(new Date(), options);
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = pad(date.getDate());
  const month = pad(date.getMonth() + 1);
  const year = date.getFullYear();
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  const seconds = pad(date.getSeconds());
  return includeSeconds
    ? `${day}/${month}/${year} · ${hours}:${minutes}:${seconds}`
    : `${day}/${month}/${year} · ${hours}:${minutes}`;
}

/**
 * Ensures any persisted record label always displays a full date + time.
 * If the stored label is vague (e.g. "Hoje", "Agora · Produção", or time-only),
 * it prefers the real ISO timestamp from the database (e.g. created_at / updated_at).
 */
export function formatRecordDateTime(
  preferredLabel?: string | null,
  isoFallback?: string | number | Date | null,
  options: { includeSeconds?: boolean } = {},
): string {
  const cleanLabel = typeof preferredLabel === 'string' ? preferredLabel.trim() : '';
  const hasFullDateAndTime = /\d{2}\/\d{2}\/\d{4}/.test(cleanLabel) && /\d{2}:\d{2}/.test(cleanLabel);
  if (hasFullDateAndTime) {
    return cleanLabel;
  }
  if (isoFallback) {
    const parsed = isoFallback instanceof Date ? isoFallback : new Date(isoFallback);
    if (!Number.isNaN(parsed.getTime())) {
      return formatEventDateTime(parsed, options);
    }
  }
  if (cleanLabel) {
    const parsedFromLabel = new Date(cleanLabel);
    if (!Number.isNaN(parsedFromLabel.getTime()) && /\d{4}-\d{2}-\d{2}/.test(cleanLabel)) {
      return formatEventDateTime(parsedFromLabel, options);
    }
  }
  return formatEventDateTime(new Date(), options);
}

export function downloadTransactionsCsv(
  transactions: TransactionRecord[],
  feePercent = PAGUEI_FEE_PERCENT,
) {
  const feeLabel = formatFeePercentLabel(feePercent);
  const headers = [
    'Referencia',
    'Cliente',
    'Telemovel',
    'Produto',
    'Canal',
    'Valor Bruto (AOA)',
    `Taxa PAGUEI ${feeLabel} (AOA)`,
    'Lucro Liquido (AOA)',
    'Estado',
    'Data e Hora',
  ];

  const rows = transactions.map((tx) => [
    tx.reference,
    `"${tx.customer.replace(/"/g, '""')}"`,
    tx.phone,
    `"${tx.product.replace(/"/g, '""')}"`,
    tx.channel,
    tx.grossAmount,
    tx.feeAmount,
    tx.netAmount,
    tx.status,
    `"${tx.timestampLabel.replace(/"/g, '""')}"`,
  ]);

  const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  document.body.appendChild(link);
  link.setAttribute('download', 'paguei-relatorio-transacoes.csv');
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
