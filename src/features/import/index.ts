/**
 * Registry impor: deteksi bank lewat adapter, lalu fallback ke parser generik.
 * Semua proses lokal — tidak ada file yang diunggah.
 */
import type { PdfPage } from '../../utils/pdf/extract';
import type { BankStatement } from './types';
import { isJagoStatement, parseJagoStatement } from './jago';
import { isSeabankStatement, parseSeabankStatement } from './seabank';
import { parseGenericPdf, parseGenericText } from './generic';

export function parsePdfStatement(pages: PdfPage[]): BankStatement {
  if (!pages.length) {
    throw new Error('Teks PDF tidak bisa dibaca. Pastikan file asli dari bank, bukan scan/foto.');
  }
  const adapter = isSeabankStatement(pages)
    ? parseSeabankStatement
    : isJagoStatement(pages)
      ? parseJagoStatement
      : null;
  if (adapter) {
    try {
      return adapter(pages);
    } catch (adapterError) {
      // Layout bank berubah / PDF tidak lengkap: coba parser generik dulu.
      try {
        return parseGenericPdf(pages);
      } catch {
        throw adapterError;
      }
    }
  }
  return parseGenericPdf(pages);
}

export function parseTextStatement(text: string): BankStatement {
  return parseGenericText(text);
}

export { buildTable, autoMap, missingRoles, parseTable, parseDelimited } from './csv';
export { buildSourceRefs, pdfText } from './util';
export type {
  BankStatement,
  BankTransaction,
  ColumnMapping,
  ColumnRole,
  ImportSourceKind,
  ParsedTable,
  PendingImport,
} from './types';
