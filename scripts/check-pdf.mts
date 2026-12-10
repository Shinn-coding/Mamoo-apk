/**
 * Validasi cepat PDF Rekening Koran SeaBank tanpa device.
 * Jalankan: npx tsx scripts/check-pdf.mts /path/ke/rekening-koran.pdf
 *
 * Skrip hanya memeriksa struktur hasil parser. Tidak ada nomor rekening,
 * nominal, atau data transaksi yang disimpan/dicetak.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import { isSeabankStatement, parseSeabankStatement } from '../src/features/import/seabank.ts';
import { extractPdfText } from '../src/utils/pdf/extract.ts';

const file = process.argv[2] ?? process.env.SEABANK_PDF;
if (!file || !existsSync(file)) {
  console.log('SKIP check-pdf: beri path PDF Rekening Koran SeaBank sebagai argumen.');
  process.exit(0);
}

const pages = extractPdfText(new Uint8Array(readFileSync(file)));
assert.ok(pages.length > 0, 'PDF punya halaman teks');
assert.equal(isSeabankStatement(pages), true, 'deteksi SeaBank');

const statement = parseSeabankStatement(pages);
assert.equal(statement.bank, 'SeaBank', 'nama bank');
assert.ok(statement.rows.length > 0, 'ada baris transaksi');
assert.ok(
  statement.rows.every(
    (row) => /^\d{4}-\d{2}-\d{2}$/.test(row.date) && row.amount > 0 && !!row.type,
  ),
  'semua baris valid',
);

console.log(`OK check-pdf: ${statement.rows.length} baris valid.`);
