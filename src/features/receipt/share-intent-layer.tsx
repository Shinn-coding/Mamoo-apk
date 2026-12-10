import { useEffect, useRef, type ReactNode } from 'react';
import { useRouter } from 'expo-router';
import { ShareIntentProvider, useShareIntentContext } from 'expo-share-intent';

import { sourceKindFor, usePendingImportStore } from '@/features/import/pending';

/**
 * Jembatan "Bagikan ke Mamoo": file share (gambar/PDF/CSV) diteruskan ke
 * layar Impor. OCR/parsing berjalan di sana supaya pengguna bisa memeriksa
 * hasilnya sebelum menyimpan.
 */
function ShareIntentBridge() {
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  const router = useRouter();
  const busy = useRef(false);

  useEffect(() => {
    if (!hasShareIntent || busy.current) return;

    const file = shareIntent.files?.[0];
    if (!file?.path) {
      resetShareIntent();
      return;
    }

    busy.current = true;
    const name = file.fileName || file.path.split('/').pop() || 'impor';
    const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    usePendingImportStore.getState().setPending(
      {
        uri: file.path,
        name,
        mimeType: file.mimeType ?? null,
        kind: sourceKindFor(file.mimeType, name),
      },
      token,
    );
    resetShareIntent();
    router.push(`/import-pdf?share=${token}` as never);
    setTimeout(() => {
      busy.current = false;
    }, 1_000);
  }, [hasShareIntent, shareIntent, resetShareIntent, router]);

  return null;
}

export function ShareIntentLayer({ children }: { children: ReactNode }) {
  return (
    <ShareIntentProvider options={{ resetOnBackground: false }}>
      {children}
      <ShareIntentBridge />
    </ShareIntentProvider>
  );
}
