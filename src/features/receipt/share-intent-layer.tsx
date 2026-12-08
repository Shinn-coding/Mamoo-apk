import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ShareIntentProvider, useShareIntentContext } from 'expo-share-intent';

import { recognizeReceiptText } from './ocr';
import { parseReceipt } from './parse-receipt';
import { useTheme, useThemedStyles } from '@/theme/theme-provider';
import { radius, spacing, type ThemeColors } from '@/theme/theme';

/**
 * Jembatan "Bagikan ke Mamoo": terima gambar resi → OCR lokal → buka form
 * transaksi dengan isian awal. Pengguna tetap memeriksa sebelum menyimpan.
 */
function ShareIntentBridge() {
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [processing, setProcessing] = useState(false);
  const busy = useRef(false);

  useEffect(() => {
    if (!hasShareIntent || busy.current) return;

    const image = shareIntent.files?.find(
      (file) => file.mimeType?.startsWith('image/') && file.path,
    );
    if (!image?.path) {
      resetShareIntent();
      return;
    }

    busy.current = true;
    setProcessing(true);
    void (async () => {
      try {
        const text = await recognizeReceiptText(image.path);
        const parsed = parseReceipt(text);
        resetShareIntent();
        router.push({
          pathname: '/transaction/new',
          params: {
            receipt: '1',
            type: parsed.type,
            ...(parsed.amount ? { amount: String(parsed.amount) } : {}),
            ...(parsed.date ? { date: parsed.date } : {}),
            ...(parsed.note ? { note: parsed.note } : {}),
          },
        });
      } catch (error) {
        console.warn('[mamoo] gagal membaca resi:', error);
        resetShareIntent();
        Alert.alert(
          'Gagal membaca resi',
          'Coba bagikan ulang gambarnya, atau catat transaksi manual.',
        );
      } finally {
        busy.current = false;
        setProcessing(false);
      }
    })();
  }, [hasShareIntent, shareIntent, resetShareIntent, router]);

  if (!processing) return null;

  return (
    <View style={styles.overlay}>
      <View style={styles.card}>
        <ActivityIndicator color={colors.primary} />
        <Text style={styles.label}>Membaca resi…</Text>
      </View>
    </View>
  );
}

export function ShareIntentLayer({ children }: { children: ReactNode }) {
  return (
    <ShareIntentProvider options={{ resetOnBackground: false }}>
      {children}
      <ShareIntentBridge />
    </ShareIntentProvider>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    overlay: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: 'rgba(0, 0, 0, 0.35)',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 100,
      elevation: 20,
    },
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: spacing.lg,
      paddingHorizontal: spacing.xl,
      borderRadius: radius.card,
      backgroundColor: colors.surface,
    },
    label: { fontSize: 14, fontWeight: '600', color: colors.text },
  });
