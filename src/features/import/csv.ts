/** Parser CSV/TSV + peta kolom manual (tanpa ketergantungan bank tertentu). */
import type { BankStatement, BankTransaction, ColumnMapping, ColumnRole, ParsedTable } from './types';
import {
  cleanText,
  detectAccount,
  detectBank,
  findPeriod,
  guessType,
  hasNegativeSign,
  parseAmount,
  parseDate,
  sortRows,
} from './util';

function countOutsideQuotes(value: string, delimiter: string): number {
  let quoted = false;
  let count = 0;
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (char === '"') {
      if (quoted && value[index + 1] === '"') {
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (!quoted && char === delimiter) {
      count += 1;
    }
  }
  return count;
}

export function parseDelimited(text: string): { delimiter: string; rows: string[][] } {
  const clean = text.replace(/^\uFEFF/, '');
  const sample = clean.split(/\r?\n/).filter(Boolean).slice(0, 6).join('\n');
  const delimiters = [',', ';', '\t', '|'];
  const delimiter =
    delimiters
      .map((candidate) => ({
        candidate,
        count: countOutsideQuotes(sample, candidate),
      }))
      .sort((a, b) => b.count - a.count)[0]?.candidate ?? ',';

  const rows: string[][] = [[]];
  let field = '';
  let quoted = false;

  for (let index = 0; index < clean.length; index += 1) {
    const char = clean[index];
    if (quoted) {
      if (char === '"' && clean[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && field.trim() === '') {
      quoted = true;
    } else if (char === delimiter) {
      rows[rows.length - 1].push(field.trim());
      field = '';
    } else if (char === '\n') {
      rows[rows.length - 1].push(field.trim());
      rows.push([]);
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }
  rows[rows.length - 1].push(field.trim());

  const nonEmpty = rows.filter((row) => row.some((cell) => cell.length > 0));
  const width = Math.max(0, ...nonEmpty.map((row) => row.length));
  return {
    delimiter,
    rows: nonEmpty.map((row) => [...row, ...Array(Math.max(0, width - row.length)).fill('')]),
  };
}

const HEADER_PATTERNS: [ColumnRole, RegExp][] = [
  ['date', /tanggal|tgl|date|waktu|posting/i],
  ['description', /keterangan|deskripsi|description|rincian|uraian|catatan|note|merchant|sumber|tujuan|transaksi|detail/i],
  ['debit', /debit|keluar|pengeluaran|out|withdraw/i],
  ['credit', /kredit|masuk|pemasukan|in\b|deposit/i],
  ['amount', /jumlah|nominal|amount|nilai|total|mutasi/i],
  ['type', /tipe|type|jenis|arah|d\/c|dc\b/i],
  ['balance', /saldo|balance/i],
];

function headerScore(row: string[]): number {
  const line = row.join(' ');
  return HEADER_PATTERNS.reduce(
    (score, [, pattern]) => score + (pattern.test(line) ? 1 : 0),
    0,
  );
}

export function buildTable(text: string): ParsedTable {
  const { delimiter, rows } = parseDelimited(text);
  if (!rows.length) throw new Error('File kosong atau tidak bisa dibaca.');

  let headerIndex = 0;
  let bestScore = -1;
  for (let index = 0; index < Math.min(rows.length, 12); index += 1) {
    // Baris data tidak boleh dianggap header hanya karena catatan memuat
    // kata seperti "masuk" atau "debit".
    if (parseDate(rows[index]?.[0] ?? '')) continue;
    const score = headerScore(rows[index]);
    if (score > bestScore) {
      bestScore = score;
      headerIndex = index;
    }
  }

  const width = Math.max(...rows.map((row) => row.length));
  const hasHeader = bestScore >= 2;
  const headers = Array.from({ length: width }, (_, index) => {
    const value = hasHeader ? rows[headerIndex]?.[index]?.trim() : '';
    return value || `Kolom ${index + 1}`;
  });
  const data = (hasHeader ? rows.slice(headerIndex + 1) : rows).filter((row) =>
    row.some((cell) => cell.trim()),
  );
  const fingerprint = `delim:${delimiter === '\t' ? 'tab' : delimiter}:${headers
    .join('|')
    .toLowerCase()}`;
  return { headers, rows: data, fingerprint };
}

export function autoMap(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const used = new Set<number>();
  for (const [role, pattern] of HEADER_PATTERNS) {
    const index = headers.findIndex(
      (header, candidate) => !used.has(candidate) && pattern.test(header),
    );
    if (index >= 0) {
      mapping[role] = index;
      used.add(index);
    }
  }
  return mapping;
}

export function missingRoles(mapping: ColumnMapping): ColumnRole[] {
  const missing: ColumnRole[] = [];
  if (mapping.date === undefined) missing.push('date');
  if (mapping.description === undefined) missing.push('description');
  if (
    mapping.amount === undefined &&
    mapping.debit === undefined &&
    mapping.credit === undefined
  ) {
    missing.push('amount');
  }
  return missing;
}

function cell(row: string[], index: number | undefined): string {
  return index === undefined ? '' : (row[index] ?? '').trim();
}

function parseType(value: string): 'income' | 'expense' | null {
  if (/masuk|kredit|credit|\bin\b|income|\bcr\b/i.test(value)) return 'income';
  if (/keluar|debit|\bout\b|expense|\bdb\b/i.test(value)) return 'expense';
  return null;
}

export function parseTable(
  table: ParsedTable,
  mapping: ColumnMapping,
  fallbackBank = 'CSV',
): BankStatement {
  const rows: BankTransaction[] = [];
  const year = new Date().getFullYear();
  const allText = `${table.headers.join(' ')}\n${table.rows
    .slice(0, 20)
    .map((row) => row.join(' '))
    .join('\n')}`;
  const bankName = detectBank(allText);
  const bank = bankName === 'Bank' ? fallbackBank : bankName;

  for (const row of table.rows) {
    const dateText = cell(row, mapping.date);
    const date = parseDate(dateText, year);
    if (!date) continue;

    const description = cleanText(cell(row, mapping.description));

    let amount = 0;
    let type: 'income' | 'expense' = guessType(description);
    let explicitType = false;

    if (mapping.debit !== undefined || mapping.credit !== undefined) {
      const debitText = cell(row, mapping.debit);
      const creditText = cell(row, mapping.credit);
      const debit = parseAmount(debitText);
      const credit = parseAmount(creditText);
      if (debit) {
        amount = debit;
        type = 'expense';
        explicitType = true;
      } else if (credit) {
        amount = credit;
        type = 'income';
        explicitType = true;
      }
    } else {
      const amountText = cell(row, mapping.amount);
      amount = parseAmount(amountText);
      if (amount) {
        const fromColumn = mapping.type !== undefined ? parseType(cell(row, mapping.type)) : null;
        if (fromColumn) {
          type = fromColumn;
          explicitType = true;
        } else if (hasNegativeSign(amountText)) {
          type = 'expense';
          explicitType = true;
        } else if (/^\s*\+/.test(amountText)) {
          type = 'income';
          explicitType = true;
        }
      }
    }

    if (!amount) continue;
    if (!explicitType) type = guessType(description);

    rows.push({
      date,
      note: description || 'Transaksi',
      amount,
      type,
    });
  }

  if (!rows.length) {
    throw new Error(
      'Tidak ada baris valid. Periksa peta kolom: tanggal, keterangan, dan nominal/debit/kredit.',
    );
  }

  const period = findPeriod(allText, rows);
  return {
    bank,
    account: detectAccount(allText),
    periodStart: period.start,
    periodEnd: period.end,
    rows: sortRows(rows),
  };
}
