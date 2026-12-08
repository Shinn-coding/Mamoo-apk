/**
 * Parser Rekening Koran SeaBank (PDF digital).
 * Input: hasil extractPdfText(); output: baris transaksi siap impor.
 */
import type { PdfPage, PdfTextItem } from '../../utils/pdf/extract';

export type BankTransaction = {
  date: string;
  note: string;
  amount: number;
  type: 'income' | 'expense';
};

export type BankStatement = {
  account: string | null;
  periodStart: string;
  periodEnd: string;
  rows: BankTransaction[];
};

type PdfLine = { y: number; items: PdfTextItem[] };
type Column = { keluar: number; masuk: number; transaksi: number };

const MONTHS: Record<string, number> = {
  JAN: 1,
  FEB: 2,
  MAR: 3,
  APR: 4,
  MAY: 5,
  JUN: 6,
  JUL: 7,
  AUG: 8,
  SEP: 9,
  OCT: 10,
  NOV: 11,
  DEC: 12,
};

/** Perkiraan lebar karakter (pt) untuk kolom angka rata kanan. */
const CHAR_WIDTH = 6;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function parseAmount(text: string): number {
  const digits = text.replace(/[^\d]/g, '');
  return digits ? Number(digits) : 0;
}

function resolveDate(day: string, monthName: string, start: string, end: string): string {
  const month = MONTHS[monthName.toUpperCase()];
  if (!month) return start;
  const baseYear = Number(start.slice(0, 4));
  for (const year of [baseYear - 1, baseYear, baseYear + 1]) {
    const candidate = `${year}-${pad(month)}-${day.padStart(2, '0')}`;
    if (candidate >= start && candidate <= end) return candidate;
  }
  return `${baseYear}-${pad(month)}-${day.padStart(2, '0')}`;
}

function cleanNote(lines: string[]): string {
  const unique: string[] = [];
  for (const line of lines) {
    const value = line.replace(/\s+/g, ' ').trim();
    if (value && !unique.includes(value)) unique.push(value);
  }
  // "Bunga Tabungan" + "Bunga" → cukup "Bunga Tabungan".
  const filtered = unique.filter((line) => !(line === 'Bunga' && unique.length > 1));
  return filtered.join(' · ') || 'Transaksi';
}

function rightEdge(item: { x: number; text: string }): number {
  return item.x + item.text.length * CHAR_WIDTH;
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

function findColumn(lines: PdfLine[]): Column | null {
  for (const line of lines) {
    const keluar = line.items.find((item) => /^KELUAR\b/.test(item.text));
    const masuk = line.items.find((item) => /^MASUK\b/.test(item.text));
    const transaksi = line.items.find((item) => /^TRANSAKSI\b/.test(item.text));
    if (keluar && masuk && transaksi) {
      return { keluar: keluar.x, masuk: masuk.x, transaksi: transaksi.x };
    }
  }
  return null;
}

export function parseSeabankStatement(pages: PdfPage[]): BankStatement {
  const pageLines = pages.map((page) => groupLines(page.items));
  const allText = pageLines
    .flat()
    .map((line) => line.items.map((item) => item.text).join(' '))
    .join('\n');

  const period = /(\d{1,2})\s+([A-Z]{3})\s+(\d{4})\s+sampai\s+(\d{1,2})\s+([A-Z]{3})\s+(\d{4})/i.exec(allText);
  if (!period) throw new Error('Periode rekening koran tidak ditemukan.');
  const periodStart = `${period[3]}-${pad(MONTHS[period[2].toUpperCase()] ?? 1)}-${period[1].padStart(2, '0')}`;
  const periodEnd = `${period[6]}-${pad(MONTHS[period[5].toUpperCase()] ?? 1)}-${period[4].padStart(2, '0')}`;

  const accountMatch = /REKENING SEABANK:\s*(\d{6,})/i.exec(allText);
  const account = accountMatch ? accountMatch[1] : null;

  const column = findColumn(pageLines.flat());
  if (!column) throw new Error('Kolom transaksi tidak ditemukan.');
  const keluarEdge = column.keluar + 6 * CHAR_WIDTH;
  const masukEdge = column.masuk + 5 * CHAR_WIDTH;

  const rows: BankTransaction[] = [];

  // Halaman diproses terpisah: koordinat Y tiap halaman berulang.
  for (const lines of pageLines) {
    const dateRows: { line: PdfLine; item: PdfTextItem }[] = [];
    for (const line of lines) {
      const item = line.items.find(
        (candidate) =>
          /^\d{2}\s+[A-Z]{3}$/.test(candidate.text) && candidate.x < column.transaksi - 10,
      );
      if (item) dateRows.push({ line, item });
    }
    if (!dateRows.length) continue;

    // Tiap baris deskripsi milik tanggal terdekat (merchant di atas, tipe di bawah).
    const descriptions = new Map<number, string[]>();
    for (const line of lines) {
      let owner = -1;
      let best = 20;
      for (let index = 0; index < dateRows.length; index += 1) {
        const distance = Math.abs(dateRows[index].line.y - line.y);
        if (distance < best) {
          best = distance;
          owner = index;
        }
      }
      if (owner < 0) continue;
      const items = line.items
        .filter((item) => item.x >= column.transaksi - 20 && item.x < column.keluar - 5)
        .sort((a, b) => a.x - b.x);
      if (!items.length) continue;
      const list = descriptions.get(owner) ?? [];
      list.push(...items.map((item) => item.text));
      descriptions.set(owner, list);
    }

    for (let index = 0; index < dateRows.length; index += 1) {
      const { line, item: dateItem } = dateRows[index];
      const [day, monthName] = dateItem.text.split(/\s+/);

      const amounts = line.items.filter(
        (item) => item.x >= column.keluar - 5 && /\d/.test(item.text) && /^[\d.,-]+$/.test(item.text),
      );
      if (amounts.length < 2) continue;
      const transaction = amounts[0];
      const amount = parseAmount(transaction.text);
      if (!amount) continue;

      const isExpense =
        Math.abs(rightEdge(transaction) - keluarEdge) <= Math.abs(rightEdge(transaction) - masukEdge);

      rows.push({
        date: resolveDate(day, monthName, periodStart, periodEnd),
        note: cleanNote(descriptions.get(index) ?? []),
        amount,
        type: isExpense ? 'expense' : 'income',
      });
    }
  }

  rows.sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? -1 : 1));
  return { account, periodStart, periodEnd, rows };
}

/**
 * Kunci anti-duplikat: stabil untuk impor ulang, tapi tetap membedakan
 * transaksi sah yang kebetulan identik (lewat nomor urut kemunculan).
 */
export function buildSourceRefs(statement: BankStatement): string[] {
  const occurrences = new Map<string, number>();
  return statement.rows.map((row) => {
    const slug = row.note
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    const base = `seabank:${statement.account ?? 'tanpa-rekening'}:${row.date}:${row.type}:${row.amount}:${slug}`;
    const count = (occurrences.get(base) ?? 0) + 1;
    occurrences.set(base, count);
    return `${base}:${count}`;
  });
}

export function isSeabankStatement(pages: PdfPage[]): boolean {  const text = pages
    .slice(0, 1)
    .flatMap((page) => page.items.map((item) => item.text))
    .join(' ');
  return /REKENING KORAN/i.test(text) && /SEABANK/i.test(text);
}

/** Gabungkan semua teks (untuk deteksi/fallback). */
export function pdfPlainText(pages: PdfPage[]): string {
  return pages.flatMap((page) => page.items.map((item) => item.text)).join('\n');
}
