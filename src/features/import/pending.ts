/** File yang dikirim lewat "Bagikan ke Mamoo", menunggu dibuka di layar Impor. */
import { create } from 'zustand';

import type { ImportSourceKind, PendingImport } from './types';

export type PendingImportEntry = {
  file: PendingImport;
  /** token unik agar hanya layar Impor yang dibuka untuk share ini yang mengambilnya */
  token: string;
};

type PendingImportState = {
  pending: PendingImportEntry | null;
  setPending: (file: PendingImport, token: string) => void;
  clear: () => void;
};

export const usePendingImportStore = create<PendingImportState>((set) => ({
  pending: null,
  setPending: (file, token) => set({ pending: { file, token } }),
  clear: () => set({ pending: null }),
}));

export function sourceKindFor(mimeType: string | null | undefined, name: string): ImportSourceKind {
  const mime = (mimeType ?? '').toLowerCase();
  const lower = name.toLowerCase();
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|heic|heif)$/i.test(lower)) return 'image';
  if (mime === 'application/pdf' || lower.endsWith('.pdf')) return 'pdf';
  if (
    mime.includes('csv') ||
    mime.includes('tab-separated') ||
    mime === 'text/plain' ||
    /\.(csv|tsv|txt)$/i.test(lower)
  ) {
    return 'csv';
  }
  return 'text';
}
