/**
 * Helper bersama parser impor. Semua fungsi murni (tanpa DB/UI) supaya bisa
 * diuji lewat Node tanpa device.
 */
import type { PdfPage, PdfTextItem } from '../../utils/pdf/extract';
import { todayLocal } from '../../utils/date';
import type { BankStatement, BankTransaction } from './types';

export type PdfLine = { y: number; items: PdfTextItem[] };

const MONTHS: Record<string, number> = {
  jan: 1,
  januari: 1,
  january: 1,
  feb: 2,
  februari: 2,
  february: 2,
  mar: 3,
  maret: 3,
  march: 3,
  apr: 4,
  april: 4,
  mei: 5,
  may: 5,
  jun: 6,
  juni: 6,
  june: 6,
  jul: 7,
  juli: 7,
  july: 7,
  agu: 8,
  ags: 8,
  agustus: 8,
  aug: 8,
  august: 8,
  sep: 9,
  september: 9,
  okt: 10,
  oktober: 10,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  des: 12,
  desember: 12,
  dec: 12,
  december: 12,
};

export function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Urutkan potongan teks jadi baris berdasarkan baseline Y. */
export function groupLines(items: PdfTextItem[], tolerance = 2): PdfLine[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: PdfLine[] = [];
  for (const item of sorted) {
    let line = lines.find((candidate) => Math.abs(candidate.y - item.y) <= tolerance);
    if (!line) {
      line = { y: item.y, items: [] };
      lines.push(line);
    }
    line.items.push(item);
  }
  for (const line of lines) line.items.sort((a, b) => a.x - b.x);
  return lines.sort((a, b) => b.y - a.y);
}

export function isAmountToken(text: string): boolean {
  const value = text.replace(/\s+/g, '');
  if (!/^[+\-(]*(?:rp\.?|idr)?[\d.,]+\)?$/i.test(value)) return false;
  if (/^\d{1,2}[.:]\d{2}$/.test(value)) return false;
  return (value.match(/\d/g)?.length ?? 0) >= 3;
}

/** Nominal Indonesia/internasional → bilangan bulat positif. */
export function parseAmount(text: string): number {
  let raw = text.replace(/[^\d,.\-+()]/g, '').trim();
  if (!raw) return 0;
  raw = raw.replace(/[()+\-]/g, '');
  if (!raw) return 0;

  const lastComma = raw.lastIndexOf(',');
  const lastDot = raw.lastIndexOf('.');
  const lastSeparator = Math.max(lastComma, lastDot);
  let normalized = raw;

  if (lastSeparator >= 0) {
    const decimals = raw.length - lastSeparator - 1;
    if (decimals === 3) {
      normalized = raw.replace(/[.,]/g, '');
    } else if (decimals <= 2) {
      const whole = raw.slice(0, lastSeparator).replace(/[.,]/g, '');
      const fraction = raw.slice(lastSeparator + 1);
      normalized = `${whole || '0'}.${fraction}`;
    } else {
      normalized = raw.replace(/[.,]/g, '');
    }
  }

  const value = Number(normalized);
  return Number.isFinite(value) ? Math.round(value) : 0;
}

export function hasNegativeSign(text: string): boolean {
  return /^\s*-/.test(text) || /^\s*\(.*\)\s*$/.test(text);
}

function toIso(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Ambil tanggal pertama dari teks; format Indonesia diutamakan. */
export function parseDate(text: string, baseYear?: number): string | null {
  const textual = /(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4}|\d{2})/.exec(text);
  if (textual) {
    const month = MONTHS[textual[2].toLowerCase()];
    let year = Number(textual[3]);
    if (year < 100) year += 2000;
    if (month) {
      const iso = toIso(year, month, Number(textual[1]));
      if (iso) return iso;
    }
  }

  const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) {
    const value = toIso(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    if (value) return value;
  }

  const numeric = /(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}|\d{2}))?/.exec(text);
  if (numeric) {
    let day = Number(numeric[1]);
    let month = Number(numeric[2]);
    let year = numeric[3] ? Number(numeric[3]) : (baseYear ?? new Date().getFullYear());
    if (year < 100) year += 2000;
    if (month > 12 && day <= 12) [day, month] = [month, day];
    const value = toIso(year, month, day);
    if (value) return value;
  }

  return null;
}

export function findPeriod(
  text: string,
  rows: BankTransaction[],
): { start: string; end: string } {
  const textual =
    /(\d{1,2})\s+([A-Za-z]{3,9})\.?\s+(\d{4})\s*(?:-|–|—|sampai|s\.d\.?|s\/d)\s*(\d{1,2})\s+([A-Za-z]{3,9})\.?\s+(\d{4})/i.exec(
      text,
    );
  if (textual) {
    const startMonth = MONTHS[textual[2].toLowerCase()];
    const endMonth = MONTHS[textual[5].toLowerCase()];
    if (startMonth && endMonth) {
      const start = toIso(Number(textual[3]), startMonth, Number(textual[1]));
      const end = toIso(Number(textual[6]), endMonth, Number(textual[4]));
      if (start && end) return { start, end };
    }
  }

  const numeric =
    /(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s*(?:-|–|—|sampai|s\.d\.?|s\/d)\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(
      text,
    );
  if (numeric) {
    const start = parseDate(`${numeric[1]}/${numeric[2]}/${numeric[3]}`);
    const end = parseDate(`${numeric[4]}/${numeric[5]}/${numeric[6]}`);
    if (start && end) return { start, end };
  }

  if (rows.length) {
    const dates = rows.map((row) => row.date).sort();
    return { start: dates[0], end: dates[dates.length - 1] };
  }
  const today = todayLocal();
  return { start: today, end: today };
}

const BANKS: [RegExp, string][] = [
  [/bank jago|\bjago\b|kantong utama|pocket transactions history/i, 'Jago'],
  [/seabank|rekening koran/i, 'SeaBank'],
  [/\bbca\b|klikbca/i, 'BCA'],
  [/\bbri\b|brimo/i, 'BRI'],
  [/\bbni\b|bni mobile/i, 'BNI'],
  [/mandiri|livin/i, 'Mandiri'],
  [/\bbsi\b|bank syariah indonesia/i, 'BSI'],
  [/cimb|octo/i, 'CIMB Niaga'],
  [/permata/i, 'Permata'],
  [/danamon/i, 'Danamon'],
  [/\bbtn\b/i, 'BTN'],
  [/\bblu\b|blubybcadigital/i, 'blu'],
  [/jenius/i, 'Jenius'],
  [/allo bank/i, 'Allo'],
  [/gopay|gojek/i, 'GoPay'],
  [/\bdana\b/i, 'DANA'],
  [/\bovo\b/i, 'OVO'],
  [/shopeepay|shopee/i, 'ShopeePay'],
  [/linkaja/i, 'LinkAja'],
];

export function detectBank(text: string): string {
  for (const [pattern, name] of BANKS) {
    if (pattern.test(text)) return name;
  }
  return 'Bank';
}

export function detectAccount(text: string): string | null {
  const patterns = [
    /kantong utama\s*[:.]?\s*(\d{6,})/i,
    /rekening(?:\s+\w+)?\s*[:.]?\s*(\d{6,})/i,
    /(?:no\.?\s*)?akun(?:\s+\w+)?\s*[:.]?\s*(\d{6,})/i,
    /account(?:\s+number)?\s*[:.]?\s*(\d{6,})/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match) return match[1];
  }
  return null;
}

export function cleanText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

export function cleanNote(lines: string[]): string {
  const unique: string[] = [];
  for (const line of lines) {
    const value = cleanText(line);
    if (value && !unique.includes(value)) unique.push(value);
  }
  const filtered = unique.filter((line) => !(line === 'Bunga' && unique.length > 1));
  return filtered.join(' · ') || 'Transaksi';
}

export function guessType(note: string): 'income' | 'expense' {
  if (
    /transfer masuk|dana masuk|uang masuk|penerimaan|pengembalian dana|refund|cashback|\bkredit\b|\bcredit\b|\bmasuk\b|\bdeposit\b/i.test(
      note,
    )
  ) {
    return 'income';
  }
  return 'expense';
}

export function pdfText(pages: PdfPage[]): string {
  return pages.flatMap((page) => page.items.map((item) => item.text)).join('\n');
}

export function sortRows(rows: BankTransaction[]): BankTransaction[] {
  return [...rows].sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? -1 : 1));
}

/**
 * Kunci anti-duplikat. Format SeaBank dipertahankan persis supaya transaksi
 * hasil impor versi lama tidak masuk dua kali.
 */
export function buildSourceRefs(statement: BankStatement): string[] {
  const bank =
    statement.bank
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'bank';
  const occurrences = new Map<string, number>();
  return statement.rows.map((row) => {
    const slug = (row.ref ?? row.note)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    const base = `${bank}:${statement.account ?? 'tanpa-rekening'}:${row.date}:${row.type}:${row.amount}:${slug}`;
    const count = (occurrences.get(base) ?? 0) + 1;
    occurrences.set(base, count);
    return `${base}:${count}`;
  });
}
