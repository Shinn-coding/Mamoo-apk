/**
 * Validasi parser PDF + Rekening Koran SeaBank tanpa device.
 * Jalankan: node scripts/check-pdf.mts /path/ke/rekening-koran.pdf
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
assert.equal(pages.length, 3, 'jumlah halaman');
assert.equal(isSeabankStatement(pages), true, 'deteksi SeaBank');

const statement = parseSeabankStatement(pages);
assert.equal(statement.account, '901668090091', 'nomor rekening');
assert.equal(statement.periodStart, '2026-11-01', 'awal periode');
assert.equal(statement.periodEnd, '2026-11-30', 'akhir periode');
assert.equal(statement.rows.length, 25, 'jumlah baris');

const expense = statement.rows.filter((row) => row.type === 'expense');
const income = statement.rows.filter((row) => row.type === 'income');
const sum = (rows: typeof statement.rows) => rows.reduce((total, row) => total + row.amount, 0);
assert.equal(sum(expense), 243820, 'total keluar');
assert.equal(sum(income), 276023, 'total masuk');

assert.deepEqual(
  { date: statement.rows[0].date, amount: statement.rows[0].amount, type: statement.rows[0].type },
  { date: '2026-11-08', amount: 1, type: 'income' },
  'baris pertama',
);

const transfer = statement.rows.find((row) => row.note.includes('WAN FEONY ZANGITA'));
assert.ok(transfer, 'transfer WAN FEONY ada');
assert.equal(transfer.amount, 100000);
assert.equal(transfer.type, 'income');

const shopee = statement.rows.find(
  (row) => row.date === '2026-11-11' && row.note.startsWith('Shopee · Pembayaran'),
);
assert.ok(shopee, 'pembayaran Shopee ada');
assert.equal(shopee.amount, 45000);
assert.equal(shopee.type, 'expense');

console.log(`OK check-pdf: ${statement.rows.length} baris, keluar ${sum(expense)}, masuk ${sum(income)}`);
