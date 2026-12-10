/**
 * Fixture sintetis untuk check-import. Tidak memakai data rekening asli.
 * Angka & nama sengaja dibuat fiktif.
 */
import type { PdfPage, PdfTextItem } from '../../src/utils/pdf/extract.ts';

const item = (x: number, y: number, text: string): PdfTextItem => ({ x, y, text });

export const jagoPages: PdfPage[] = [
  {
    items: [
      item(40, 760, 'Bank Jago'),
      item(200, 760, 'Pocket Transactions History'),
      item(40, 740, 'Kantong Utama: 900000000001'),
      item(40, 720, 'Periode: 01 Feb 2027 - 28 Feb 2027'),

      item(40, 690, 'Tanggal & Waktu'),
      item(90, 690, 'Sumber / Tujuan'),
      item(190, 690, 'Rincian'),
      item(290, 690, 'Catatan'),
      item(460, 690, 'Jumlah'),
      item(555, 690, 'Saldo'),

      item(40, 660, '05 Feb 2027'),
      item(90, 660, 'Toko Contoh'),
      item(190, 660, 'Transfer masuk'),
      item(290, 660, 'Gaji contoh'),
      item(460, 660, '+125.000'),
      item(555, 660, '225.000'),

      item(40, 630, '09 Feb 2027'),
      item(90, 630, 'Warung Fiktif'),
      item(190, 630, 'Pembayaran QRIS'),
      item(290, 630, 'Transaksi'),
      item(460, 630, '-35.000'),
      item(555, 630, '190.000'),
    ],
  },
];

export const genericPdfPages: PdfPage[] = [
  {
    items: [
      item(40, 740, 'Mutasi Bank Contoh'),
      item(40, 720, 'Periode: 01/12/2026 - 31/12/2026'),

      item(40, 690, 'Tanggal'),
      item(130, 690, 'Keterangan'),
      item(300, 690, 'Debit'),
      item(380, 690, 'Kredit'),
      item(470, 690, 'Saldo'),

      item(40, 660, '01/12/2026'),
      item(130, 660, 'Belanja bulanan'),
      item(300, 660, '150.000'),
      item(380, 660, '0'),
      item(470, 660, '850.000'),

      item(40, 630, '03/12/2026'),
      item(130, 630, 'Gaji'),
      item(300, 630, '0'),
      item(380, 630, '5.000.000'),
      item(470, 630, '5.850.000'),
    ],
  },
];

export const csvText = [
  'Tanggal;Keterangan;Debit;Kredit;Saldo',
  '01/12/2026;"Makan, minum, camilan, kopi, teh, roti";150.000;0;850.000',
  '03/12/2026;Transfer masuk gaji;0;5.000.000;5.850.000',
].join('\n');

export const headerlessCsv = [
  '01/12/2026,Belanja,150000',
  '03/12/2026,Transfer masuk gaji,5000000',
].join('\n');

export const textStatement = [
  'Mutasi Bank Contoh',
  'Periode 01/12/2026 - 05/12/2026',
  '01/12/2026 Belanja bulanan -150.000',
  '03/12/2026 Transfer masuk Rp 5.000.000',
  '04/12/2026 Kopi Rp 18.000',
  '05/12/2026',
  'Makan siang',
  'Rp 25.000',
].join('\n');

export const typeCsv = [
  'Tanggal,Keterangan,Tipe,Nominal',
  '01/12/2026,Belanja,Pengeluaran,150000',
  '03/12/2026,Gaji,Pemasukan,5000000',
].join('\n');
