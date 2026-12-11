/**
 * Validasi parser impor tanpa device dan tanpa data rekening asli.
 * Jalankan: npm run check:import
 */
import assert from 'node:assert/strict';

import { parsePdfStatement } from '../src/features/import/index.ts';
import { parseGenericPdf, parseGenericText } from '../src/features/import/generic.ts';
import {
  autoMap,
  buildTable,
  missingRoles,
  parseTable,
} from '../src/features/import/csv.ts';
import { buildSourceRefs, parseAmount } from '../src/features/import/util.ts';
import {
  csvText,
  genericPdfPages,
  headerlessCsv,
  jagoPages,
  textStatement,
  typeCsv,
} from './fixtures/import-fixtures.mts';

let passed = 0;

function test(name: string, run: () => void) {
  try {
    run();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (error) {
    console.error(`FAIL  ${name}`);
    throw error;
  }
}

const sum = (rows: { amount: number }[]) => rows.reduce((total, row) => total + row.amount, 0);

test('parseAmount: format Indonesia & internasional', () => {
  const cases: Array<[string, number]> = [
    ['1.500.000,00', 1500000],
    ['1,500,000.00', 1500000],
    ['1.500.000', 1500000],
    ['1,500,000', 1500000],
    ['Rp 1.500.000,00', 1500000],
    ['1.234.567,89', 1234568],
    ['1,234,567.89', 1234568],
    ['-1.500.000,00', 1500000],
    ['(1.500.000,00)', 1500000],
    ['1.500.000,0', 1500000],
  ];
  for (const [input, expected] of cases) {
    assert.equal(parseAmount(input), expected, input);
  }
});

test('Jago: deteksi + nominal + tipe', () => {
  const statement = parsePdfStatement(jagoPages);
  assert.equal(statement.bank, 'Jago');
  assert.equal(statement.account, '900000000001');
  assert.equal(statement.periodStart, '2027-02-01');
  assert.equal(statement.periodEnd, '2027-02-28');
  assert.equal(statement.rows.length, 2);
  assert.deepEqual(
    statement.rows.map((row) => ({
      date: row.date,
      amount: row.amount,
      type: row.type,
    })),
    [
      { date: '2027-02-05', amount: 125000, type: 'income' },
      { date: '2027-02-09', amount: 35000, type: 'expense' },
    ],
  );
  assert.equal(statement.rows[0].note, 'Toko Contoh · Gaji contoh');
  assert.equal(statement.rows[1].note, 'Warung Fiktif · Pembayaran QRIS');
});

test('PDF generik: kolom Debit/Kredit', () => {
  const statement = parseGenericPdf(genericPdfPages);
  assert.equal(statement.rows.length, 2);
  assert.equal(statement.periodStart, '2026-12-01');
  assert.equal(statement.periodEnd, '2026-12-31');
  assert.deepEqual(
    statement.rows.map((row) => ({
      date: row.date,
      note: row.note,
      amount: row.amount,
      type: row.type,
    })),
    [
      { date: '2026-12-01', note: 'Belanja bulanan', amount: 150000, type: 'expense' },
      { date: '2026-12-03', note: 'Gaji', amount: 5000000, type: 'income' },
    ],
  );
});

test('CSV: header, quoted field, auto-map', () => {
  const table = buildTable(csvText);
  assert.deepEqual(table.headers, ['Tanggal', 'Keterangan', 'Debit', 'Kredit', 'Saldo']);
  assert.equal(table.rows.length, 2);
  assert.equal(table.rows[0][1], 'Makan, minum, camilan, kopi, teh, roti');

  const mapping = autoMap(table.headers);
  assert.deepEqual(missingRoles(mapping), []);
  assert.equal(mapping.debit, 2);
  assert.equal(mapping.credit, 3);

  const statement = parseTable(table, mapping);
  assert.equal(statement.bank, 'CSV');
  assert.equal(statement.rows.length, 2);
  assert.deepEqual(
    statement.rows.map((row) => ({ amount: row.amount, type: row.type })),
    [
      { amount: 150000, type: 'expense' },
      { amount: 5000000, type: 'income' },
    ],
  );
  assert.equal(sum(statement.rows), 5150000);
});

test('CSV dengan kolom Tipe: tipe eksplisit menang', () => {
  const table = buildTable(typeCsv);
  const mapping = autoMap(table.headers);
  assert.equal(mapping.type, 2);
  assert.equal(mapping.amount, 3);
  const statement = parseTable(table, mapping);
  assert.deepEqual(
    statement.rows.map((row) => ({ note: row.note, type: row.type })),
    [
      { note: 'Belanja', type: 'expense' },
      { note: 'Gaji', type: 'income' },
    ],
  );
});

test('CSV tanpa header: semua baris jadi data + peta manual', () => {
  const table = buildTable(headerlessCsv);
  assert.deepEqual(table.headers, ['Kolom 1', 'Kolom 2', 'Kolom 3']);
  assert.equal(table.rows.length, 2);
  assert.deepEqual(missingRoles(autoMap(table.headers)), ['date', 'description', 'amount']);

  const statement = parseTable(table, { date: 0, description: 1, amount: 2 });
  assert.equal(statement.rows.length, 2);
  assert.equal(statement.rows[0].amount, 150000);
  assert.equal(statement.rows[0].type, 'expense');
  assert.equal(statement.rows[1].amount, 5000000);
  assert.equal(statement.rows[1].type, 'income');
});

test('teks/OCR: tanda +/- dan nominal di baris berikutnya', () => {
  const statement = parseGenericText(textStatement);
  assert.equal(statement.rows.length, 4);
  assert.equal(statement.periodStart, '2026-12-01');
  assert.equal(statement.periodEnd, '2026-12-05');
  assert.deepEqual(
    statement.rows.map((row) => ({
      date: row.date,
      amount: row.amount,
      type: row.type,
    })),
    [
      { date: '2026-12-01', amount: 150000, type: 'expense' },
      { date: '2026-12-03', amount: 5000000, type: 'income' },
      { date: '2026-12-04', amount: 18000, type: 'expense' },
      { date: '2026-12-05', amount: 25000, type: 'expense' },
    ],
  );
  assert.equal(statement.rows[3].note, 'Makan siang');
});

test('source_ref: unik dan stabil untuk baris kembar', () => {
  const statement = parseTable(buildTable(csvText), autoMap(buildTable(csvText).headers));
  const refs = buildSourceRefs(statement);
  assert.equal(new Set(refs).size, refs.length);
  assert.equal(refs[0], refs[0].toLowerCase());

  const duplicate = buildSourceRefs({ ...statement, rows: [statement.rows[0], statement.rows[0]] });
  assert.notEqual(duplicate[0], duplicate[1]);
  assert.ok(duplicate[0].endsWith(':1'));
  assert.ok(duplicate[1].endsWith(':2'));

  // Impor ulang statement yang sama harus menghasilkan kunci yang sama.
  assert.deepEqual(buildSourceRefs(statement), refs);

  // Urutan baris berubah tidak boleh mengubah himpunan kunci.
  const reordered = buildSourceRefs({ ...statement, rows: [...statement.rows].reverse() });
  assert.deepEqual(new Set(reordered), new Set(refs));

  // Menambah satu baris kembar hanya membuat satu kunci baru.
  const extra = buildSourceRefs({
    ...statement,
    rows: [...statement.rows, statement.rows[0]],
  });
  assert.equal(extra[0], refs[0]);
  assert.equal(extra[1], refs[1]);
  assert.notEqual(extra[2], refs[0]);
});

console.log(`\nOK check-import: ${passed} pengujian lulus.`);
