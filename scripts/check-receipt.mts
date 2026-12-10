/**
 * Validasi parser teks OCR resi (tanpa device).
 * Jalankan: node scripts/check-receipt.mts
 */
import assert from 'node:assert/strict';

import { parseReceipt } from '../src/features/receipt/parse-receipt.ts';

const seabank = parseReceipt(`
SeaBank
Bukti Transaksi
Rp 17.500
Dari
Nama Pengirim Contoh
SeaBank: *******0000
Ke
Toko Contoh
KOTA CONTOH
Nama Acquirer
GoPay
Metode Pembayaran
SeaBank
Jumlah
Rp 17.500
No. Transaksi
2026010100000000000000000
Waktu Transaksi
09 Jan 2027, 10:11
`);

assert.equal(seabank.amount, 17500, 'nominal SeaBank');
assert.equal(seabank.date, '2027-01-09', 'tanggal SeaBank');
assert.equal(seabank.note, 'Toko Contoh', 'merchant SeaBank');
assert.equal(seabank.type, 'expense', 'tipe SeaBank');
assert.equal(seabank.source, 'SeaBank', 'sumber SeaBank');

const bca = parseReceipt(`
BCA
Transfer Masuk
Rp 250.000
Dari
Nama Pengirim Contoh
Tanggal
12/12/2026 14:30
`);

assert.equal(bca.amount, 250000, 'nominal transfer masuk');
assert.equal(bca.date, '2026-12-12', 'tanggal transfer masuk');
assert.equal(bca.note, 'Nama Pengirim Contoh', 'pengirim');
assert.equal(bca.type, 'income', 'tipe transfer masuk');
assert.equal(bca.source, 'BCA', 'sumber BCA');

const gopay = parseReceipt(`
GoPay
Pembayaran Berhasil
Rp25.000
Merchant
Kedai Contoh
12 Des 2026
`);

assert.equal(gopay.amount, 25000, 'nominal GoPay');
assert.equal(gopay.date, '2026-12-12', 'tanggal GoPay');
assert.equal(gopay.note, 'Kedai Contoh', 'merchant GoPay');
assert.equal(gopay.type, 'expense', 'tipe GoPay');
assert.equal(gopay.source, 'GoPay', 'sumber GoPay');

const total = parseReceipt(`
Total
Rp 1.250.000
Tanggal
01 Januari 2027
`);

assert.equal(total.amount, 1250000, 'nominal total');
assert.equal(total.date, '2027-01-01', 'tanggal total');

console.log('OK check-receipt: semua asersi lulus');
