/**
 * Validasi parser teks OCR resi (tanpa device).
 * Jalankan: node scripts/check-receipt.mts
 */
import assert from 'node:assert/strict';

import { parseReceipt } from '../src/features/receipt/parse-receipt.ts';

const seabank = parseReceipt(`
SeaBank
Bukti Transaksi
Rp 14.200
Dari
Wan Muhammad Hafiz Abdillah
SeaBank: *******0091
Ke
Outlet Warteg Kharisma, D
SLEMAN
Nama Acquirer
GoPay
Metode Pembayaran
SeaBank
Jumlah
Rp 14.200
No. Transaksi
2026120743501636796239173
Waktu Transaksi
07 Des 2026, 08:06
`);

assert.equal(seabank.amount, 14200, 'nominal SeaBank');
assert.equal(seabank.date, '2026-12-07', 'tanggal SeaBank');
assert.equal(seabank.note, 'Outlet Warteg Kharisma', 'merchant SeaBank');
assert.equal(seabank.type, 'expense', 'tipe SeaBank');
assert.equal(seabank.source, 'SeaBank', 'sumber SeaBank');

const bca = parseReceipt(`
BCA
Transfer Masuk
Rp 250.000
Dari
Budi Santoso
Tanggal
12/12/2026 14:30
`);

assert.equal(bca.amount, 250000, 'nominal transfer masuk');
assert.equal(bca.date, '2026-12-12', 'tanggal transfer masuk');
assert.equal(bca.note, 'Budi Santoso', 'pengirim');
assert.equal(bca.type, 'income', 'tipe transfer masuk');
assert.equal(bca.source, 'BCA', 'sumber BCA');

const gopay = parseReceipt(`
GoPay
Pembayaran Berhasil
Rp25.000
Merchant
Kopi Kenangan
12 Des 2026
`);

assert.equal(gopay.amount, 25000, 'nominal GoPay');
assert.equal(gopay.date, '2026-12-12', 'tanggal GoPay');
assert.equal(gopay.note, 'Kopi Kenangan', 'merchant GoPay');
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
