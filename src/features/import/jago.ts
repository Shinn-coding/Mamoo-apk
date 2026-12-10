/** Parser riwayat transaksi Bank Jago (PDF digital). */
import type { PdfPage } from '../../utils/pdf/extract';
import type { BankStatement, BankTransaction } from './types';
import {
  cleanNote,
  cleanText,
  detectAccount,
  findPeriod,
  groupLines,
  isAmountToken,
  parseAmount,
  parseDate,
  pdfText,
  sortRows,
  type PdfLine,
} from './util';

type Columns = {
  source: number;
  detail: number;
  note: number;
  amount: number;
  balance: number;
};

const DATE_PATTERN = /^\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}$/;

function findColumns(lines: PdfLine[]): Columns | null {
  for (const line of lines) {
    const hasDate = line.items.some((item) => /tanggal\s*&\s*waktu/i.test(item.text));
    const hasAmount = line.items.some((item) => /^jumlah$/i.test(item.text.trim()));
    if (!hasDate || !hasAmount) continue;

    const xOf = (pattern: RegExp) =>
      line.items.find((item) => pattern.test(item.text.trim()))?.x ?? null;
    const source = xOf(/^sumber\s*\/?\s*tujuan$/i) ?? xOf(/^sumber/i);
    const detail = xOf(/^rincian/i);
    const note = xOf(/^catatan$/i);
    const amount = xOf(/^jumlah$/i);
    const balance = xOf(/^saldo$/i);
    if (source === null || detail === null || note === null || amount === null || balance === null) {
      continue;
    }
    return { source, detail, note, amount, balance };
  }
  return null;
}

function isIncome(text: string): boolean {
  return /^\+/.test(text) || /transfer masuk|dana masuk|kredit|credit|\bmasuk\b/i.test(text);
}

export function isJagoStatement(pages: PdfPage[]): boolean {
  const text = pdfText(pages.slice(0, 1));
  return (
    /pocket transactions history|kantong utama/i.test(text) ||
    (/tanggal\s*&\s*waktu/i.test(text) && /saldo/i.test(text) && /\bjago\b/i.test(text))
  );
}

export function parseJagoStatement(pages: PdfPage[]): BankStatement {
  const pageLines = pages.map((page) => groupLines(page.items));
  const text = pdfText(pages);
  const period = findPeriod(text, []);
  const account = detectAccount(text);
  const columns = findColumns(pageLines.flat()) ?? {
    source: 86,
    detail: 186,
    note: 290,
    amount: 457,
    balance: 551,
  };

  const rows: BankTransaction[] = [];

  for (const lines of pageLines) {
    const dateRows: { line: PdfLine; item: { x: number; y: number; text: string } }[] = [];
    for (const line of lines) {
      const item = line.items.find(
        (candidate) => candidate.x < columns.source - 10 && DATE_PATTERN.test(candidate.text.trim()),
      );
      if (item) dateRows.push({ line, item });
    }
    if (!dateRows.length) continue;

    for (let index = 0; index < dateRows.length; index += 1) {
      const dateY = dateRows[index].line.y;
      const nextY =
        index + 1 < dateRows.length ? dateRows[index + 1].line.y : dateY - 140;
      const items = lines
        .filter((line) => line.y <= dateY + 1 && line.y > nextY)
        .flatMap((line) => line.items);

      const amountItem = items
        .filter(
          (item) =>
            item.x < columns.balance - 20 &&
            isAmountToken(item.text) &&
            item.x >= columns.amount - 50,
        )
        .sort((a, b) => b.x - a.x)[0];
      if (!amountItem) continue;

      const amount = parseAmount(amountItem.text);
      if (!amount) continue;

      const sourceParts = items
        .filter((item) => item.x >= columns.source - 5 && item.x < columns.detail - 10)
        .map((item) => item.text);
      const detailParts = items
        .filter((item) => item.x >= columns.detail - 10 && item.x < columns.note - 10)
        .map((item) => item.text);
      const noteParts = items
        .filter((item) => item.x >= columns.note - 5 && item.x < columns.amount - 40)
        .map((item) => item.text);

      const detail = cleanText(detailParts.filter((part) => !/^ID#/i.test(part)).join(' '));
      const ref = detailParts.find((part) => /ID#/i.test(part))?.trim();
      const source = cleanText(sourceParts.join(' '));
      const noteText = cleanNote(noteParts.filter((part) => !/^ID#/i.test(part)));
      const note =
        [source, noteText === 'Transaksi' ? detail : noteText].filter(Boolean).join(' · ') ||
        detail ||
        'Transaksi Jago';

      rows.push({
        date: parseDate(dateRows[index].item.text) ?? period.start,
        note,
        amount,
        type: isIncome(`${amountItem.text} ${detail}`) ? 'income' : 'expense',
        ...(ref ? { ref } : {}),
      });
    }
  }

  if (!rows.length) throw new Error('Tidak ada transaksi Jago yang bisa dibaca di PDF ini.');
  return {
    bank: 'Jago',
    account,
    periodStart: period.start,
    periodEnd: period.end,
    rows: sortRows(rows),
  };
}
