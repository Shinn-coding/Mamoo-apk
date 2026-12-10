/** Tipe bersama untuk semua jalur impor (PDF, CSV, OCR resi). */

export type BankTransaction = {
  date: string;
  note: string;
  amount: number;
  type: 'income' | 'expense';
  /** nomor referensi bank, kalau ada — dipakai untuk anti-duplikat */
  ref?: string;
};

export type BankStatement = {
  bank: string;
  account: string | null;
  periodStart: string;
  periodEnd: string;
  rows: BankTransaction[];
};

export type ParsedTable = {
  headers: string[];
  rows: string[][];
  /** penanda header + delimiter, untuk menyimpan peta kolom */
  fingerprint: string;
};

export type ColumnRole =
  | 'date'
  | 'description'
  | 'amount'
  | 'debit'
  | 'credit'
  | 'type'
  | 'balance';

export type ColumnMapping = Partial<Record<ColumnRole, number>>;

export type ImportSourceKind = 'pdf' | 'csv' | 'image' | 'text';

export type PendingImport = {
  uri: string;
  name: string;
  mimeType: string | null;
  kind: ImportSourceKind;
};
