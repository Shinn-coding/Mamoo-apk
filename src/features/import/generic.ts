/**
 * Parser cadangan untuk mutasi bank/e-wallet yang tidak punya adapter khusus.
 * Dua jalur:
 * 1. PDF dengan baris header tabel → baca kolom berdasarkan posisi X.
 * 2. Teks/OCR → cari baris yang memuat tanggal + nominal.
 */
import type { PdfPage, PdfTextItem } from '../../utils/pdf/extract';
import type { BankStatement, BankTransaction } from './types';
import {
  cleanNote,
  cleanText,
  detectAccount,
  detectBank,
  findPeriod,
  groupLines,
  guessType,
  hasNegativeSign,
  isAmountToken,
  parseAmount,
  parseDate,
  pdfText,
  sortRows,
  type PdfLine,
} from './util';

type Columns = {
  date: number;
  description: number;
  amount: number | null;
  debit: number | null;
  credit: number | null;
  balance: number | null;
};

const DATE_TOKEN =
  /(\d{1,2}\s+[A-Za-z]{3,9}\.?\s+\d{4}|\d{4}-\d{2}-\d{2}|\b\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?\b)/i;

function xOf(line: PdfLine, pattern: RegExp): number | null {
  return line.items.find((item) => pattern.test(item.text.trim()))?.x ?? null;
}

function findColumns(lines: PdfLine[]): Columns | null {
  for (const line of lines) {
    const date = xOf(line, /^(tanggal|tgl|date|waktu|posting)/i);
    const description = xOf(
      line,
      /^(keterangan|deskripsi|description|rincian|uraian|catatan|note|merchant|sumber|tujuan|transaksi|detail)/i,
    );
    if (date === null || description === null) continue;

    const amount = xOf(line, /^(jumlah|nominal|amount|nilai|total|mutasi)/i);
    const debit = xOf(line, /^(debit|keluar|pengeluaran|out)/i);
    const credit = xOf(line, /^(kredit|masuk|pemasukan|in|deposit)/i);
    const balance = xOf(line, /^(saldo|balance)/i);
    if (amount === null && debit === null && credit === null) continue;
    return { date, description, amount, debit, credit, balance };
  }
  return null;
}

function firstNumberAt(items: PdfTextItem[], x: number, tolerance = 50): PdfTextItem | null {
  return (
    items
      .filter((item) => Math.abs(item.x - x) <= tolerance && isAmountToken(item.text))
      .sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0] ?? null
  );
}

function chooseAmount(
  items: PdfTextItem[],
  columns: Columns,
): { amount: number; type: 'income' | 'expense'; ref?: string } | null {
  if (columns.debit !== null || columns.credit !== null) {
    const debit = columns.debit !== null ? firstNumberAt(items, columns.debit) : null;
    const credit = columns.credit !== null ? firstNumberAt(items, columns.credit) : null;
    if (debit && parseAmount(debit.text)) {
      return { amount: parseAmount(debit.text), type: 'expense' };
    }
    if (credit && parseAmount(credit.text)) {
      return { amount: parseAmount(credit.text), type: 'income' };
    }
  }

  if (columns.amount === null) return null;
  const upperBound = columns.balance ?? columns.amount + 140;
  const candidate = items
    .filter((item) => item.x >= columns.amount! - 60 && item.x < upperBound - 20 && isAmountToken(item.text))
    .sort((a, b) => b.x - a.x)[0];
  if (!candidate) return null;
  const amount = parseAmount(candidate.text);
  if (!amount) return null;
  const type = hasNegativeSign(candidate.text)
    ? 'expense'
    : /^\+/.test(candidate.text)
      ? 'income'
      : guessType(candidate.text);
  return { amount, type };
}

function descriptionFrom(items: PdfTextItem[], columns: Columns): string {
  const right =
    columns.debit ?? columns.credit ?? columns.amount ?? columns.description + 200;
  return cleanNote(
    items
      .filter((item) => item.x >= columns.description - 10 && item.x < right - 10)
      .map((item) => item.text),
  );
}

export function parseGenericPdf(pages: PdfPage[]): BankStatement {
  const pageLines = pages.map((page) => groupLines(page.items));
  const text = pdfText(pages);
  const period = findPeriod(text, []);
  const columns = findColumns(pageLines.flat());
  const rows: BankTransaction[] = [];

  if (columns) {
    for (const lines of pageLines) {
      const dateRows: { line: PdfLine; item: PdfTextItem }[] = [];
      for (const line of lines) {
        const item = line.items.find(
          (candidate) =>
            candidate.x <= columns.description && parseDate(candidate.text, Number(period.start.slice(0, 4))),
        );
        if (item) dateRows.push({ line, item });
      }

      for (let index = 0; index < dateRows.length; index += 1) {
        const dateY = dateRows[index].line.y;
        const nextY = index + 1 < dateRows.length ? dateRows[index + 1].line.y : dateY - 140;
        const block = lines.filter((line) => line.y <= dateY + 1 && line.y > nextY);
        const items = block.flatMap((line) => line.items);
        const amount = chooseAmount(items, columns);
        if (!amount) continue;
        const date =
          parseDate(dateRows[index].item.text, Number(period.start.slice(0, 4))) ??
          period.start;
        const note = descriptionFrom(items, columns);
        rows.push({
          date,
          note: note === 'Transaksi' ? 'Transaksi' : note,
          amount: amount.amount,
          type: amount.type,
        });
      }
    }
  }

  if (!rows.length) {
    const fallback = parseGenericTextRows(text, period.start);
    rows.push(...fallback);
  }

  if (!rows.length) {
    throw new Error(
      'Tabel transaksi tidak dikenali. Coba ekspor mutasi sebagai CSV/TSV, atau gunakan CSV dengan peta kolom manual.',
    );
  }

  const finalPeriod = findPeriod(text, rows);
  return {
    bank: detectBank(text),
    account: detectAccount(text),
    periodStart: finalPeriod.start,
    periodEnd: finalPeriod.end,
    rows: sortRows(rows),
  };
}

function stripDateAndAmount(line: string): { date: string | null; rest: string } {
  const match = DATE_TOKEN.exec(line);
  if (!match) return { date: null, rest: line };
  const date = parseDate(match[0]);
  const rest = `${line.slice(0, match.index)} ${line.slice(match.index + match[0].length)}`;
  return { date, rest: rest.replace(/\b\d{1,2}[.:]\d{2}\b/g, ' ') };
}

function amountTokens(rest: string): string[] {
  return rest
    .replace(/\b(?:rp|idr)\.?\s*/gi, 'Rp')
    .split(/\s+/)
    .filter((token) => isAmountToken(token.replace(/^Rp/i, '')));
}

/** Parser baris untuk teks OCR / mutasi berbentuk daftar. */
export function parseGenericTextRows(text: string, fallbackDate?: string): BankTransaction[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const rows: BankTransaction[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (/^(saldo|total|mutasi|periode|halaman|info penting|dokumen ini|ringkasan)\b/i.test(line)) {
      continue;
    }
    const stripped = stripDateAndAmount(line);
    if (!stripped.date) continue;

    const tokens = amountTokens(stripped.rest);
    // Baris mutasi sering memuat nominal + saldo. Nominal bertanda (+/-)
    // adalah yang paling aman; kalau tidak ada, ambil nominal pertama.
    let amountText =
      tokens.find((token) => /^[+-]/.test(token)) ?? tokens[0] ?? null;
    const noteParts: string[] = [];

    if (!amountText) {
      for (let look = 1; look <= 3 && index + look < lines.length; look += 1) {
        const next = stripDateAndAmount(lines[index + look]);
        const nextTokens = amountTokens(next.rest);
        if (nextTokens.length) {
          amountText =
            nextTokens.find((token) => /^[+-]/.test(token)) ?? nextTokens[0];
          noteParts.push(next.rest);
          break;
        }
        noteParts.push(next.rest);
      }
    }

    if (!amountText) continue;
    const amount = parseAmount(amountText);
    if (!amount) continue;

    const removeAmounts = (part: string) =>
      part
        .split(/\s+/)
        .filter((token) => !isAmountToken(token.replace(/^Rp/i, '')))
        .join(' ')
        .replace(/\brp\b/gi, ' ');
    const note = cleanNote(
      [stripped.rest, ...noteParts]
        .map((part) => cleanText(removeAmounts(part).replace(/^[-–—:.\s]+/, '')))
        .filter(Boolean),
    );
    const type = /^\s*-/.test(amountText)
      ? 'expense'
      : /^\s*\+/.test(amountText)
        ? 'income'
        : /masuk|kredit|credit|deposit/i.test(`${line} ${note}`)
          ? 'income'
          : 'expense';

    rows.push({
      date: stripped.date ?? fallbackDate ?? '',
      note: note === 'Transaksi' ? 'Transaksi' : note,
      amount,
      type,
    });
  }

  return rows.filter((row) => row.date);
}

export function parseGenericText(text: string): BankStatement {
  const rows = parseGenericTextRows(text);
  if (!rows.length) {
    throw new Error(
      'Tidak ada transaksi yang terbaca. Pastikan gambar memuat tanggal dan nominal, atau catat manual.',
    );
  }
  const period = findPeriod(text, rows);
  return {
    bank: detectBank(text),
    account: detectAccount(text),
    periodStart: period.start,
    periodEnd: period.end,
    rows: sortRows(rows),
  };
}
