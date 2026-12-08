import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';

import { listCategories } from '@/db/repositories/categories.repository';
import { insertImportedTransactions } from '@/db/repositories/transactions.repository';
import { getDefaultWallet } from '@/db/repositories/wallets.repository';
import {
  buildSourceRefs,
  isSeabankStatement,
  parseSeabankStatement,
  type BankStatement,
} from '@/features/import/seabank';
import { useDataStore } from '@/store/use-data-store';
import { guessCategoryName, resolveCategoryId } from '@/utils/category-rules';
import { formatDateRange } from '@/utils/date';
import { formatRupiah } from '@/utils/format';
import { extractPdfText } from '@/utils/pdf/extract';
import { useTheme, useThemedStyles } from '@/theme/theme-provider';
import { radius, spacing, surfaceCard, type ThemeColors } from '@/theme/theme';

function dayLabel(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
  });
}

export default function ImportPdfScreen() {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const bump = useDataStore((state) => state.bump);

  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statement, setStatement] = useState<BankStatement | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const rows = statement?.rows ?? [];
  const chosenCount = rows.reduce((count, _row, index) => count + (selected.has(index) ? 1 : 0), 0);

  const pickFile = async () => {
    setParsing(true);
    setError(null);
    try {
      const DocumentPicker = await import('expo-document-picker');
      const result = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) throw new Error('File tidak bisa dibaca.');

      const { File } = await import('expo-file-system');
      const bytes = await new File(asset.uri).bytes();
      const pages = extractPdfText(bytes);
      if (!pages.length) {
        throw new Error(
          'Teks PDF tidak bisa dibaca. Pastikan PDF asli dari bank (bukan hasil scan/foto) dan tidak terkunci password.',
        );
      }
      if (!isSeabankStatement(pages)) {
        throw new Error('PDF ini belum didukung. Saat ini baru Rekening Koran SeaBank.');
      }
      const parsed = parseSeabankStatement(pages);
      if (!parsed.rows.length) throw new Error('Tidak ada transaksi yang bisa diimpor di PDF ini.');

      setStatement(parsed);
      setSelected(new Set(parsed.rows.map((_row, index) => index)));
    } catch (caught) {
      setStatement(null);
      setError(caught instanceof Error ? caught.message : 'Gagal membaca PDF.');
    } finally {
      setParsing(false);
    }
  };

  const toggleRow = (index: number) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const toggleAll = () => {
    setSelected((current) => {
      if (current.size === rows.length) return new Set();
      return new Set(rows.map((_row, index) => index));
    });
  };

  const save = async () => {
    if (!statement || !chosenCount) return;
    setSaving(true);
    try {
      const wallet = await getDefaultWallet();
      if (!wallet) throw new Error('Dompet default tidak ditemukan. Buka Kelola Dompet dulu.');
      const categories = await listCategories();
      const refs = buildSourceRefs(statement);

      const payload = rows.flatMap((row, index) =>
        selected.has(index)
          ? [
              {
                type: row.type,
                amount: row.amount,
                category_id: resolveCategoryId(categories, row.note, row.type),
                wallet_id: wallet.id,
                date: row.date,
                note: row.note,
                source_ref: refs[index],
              },
            ]
          : [],
      );

      const result = await insertImportedTransactions(payload);
      bump();
      Alert.alert(
        'Impor selesai',
        `${result.inserted} transaksi ditambahkan.` +
          (result.skipped ? `\n${result.skipped} dilewati karena sudah pernah diimpor.` : ''),
        [{ text: 'OK', onPress: () => router.back() }],
      );
    } catch (caught) {
      Alert.alert('Gagal impor', caught instanceof Error ? caught.message : 'Terjadi kesalahan.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.container}>
      <Stack.Screen
        options={{
          headerShown: true,
          title: 'Impor Mutasi PDF',
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
          headerTitleStyle: { fontWeight: '700' },
        }}
      />

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Rekening Koran SeaBank</Text>
          <Text style={styles.hint}>
            Ekspor mutasi bulanan dari aplikasi SeaBank (PDF), lalu pilih filenya di sini. Semua
            diproses offline di HP — tidak ada data yang diunggah.
          </Text>
          <Pressable
            style={[styles.primaryButton, parsing && styles.buttonDisabled]}
            onPress={() => void pickFile()}
            disabled={parsing}
          >
            {parsing ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <>
                <Ionicons name="document-attach-outline" size={18} color={colors.onPrimary} />
                <Text style={styles.primaryButtonText}>
                  {statement ? 'Pilih PDF Lain' : 'Pilih File PDF'}
                </Text>
              </>
            )}
          </Pressable>
        </View>

        {error ? (
          <View style={styles.errorCard}>
            <Ionicons name="alert-circle-outline" size={18} color={colors.expense} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {statement ? (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>
                {formatDateRange(statement.periodStart, statement.periodEnd)}
              </Text>
              <Text style={styles.hint}>
                {statement.account ? `Rekening ${statement.account} · ` : ''}
                {rows.length} transaksi ditemukan
              </Text>
              <View style={styles.summaryRow}>
                <View style={styles.summaryPill}>
                  <Text style={styles.summaryLabel}>Masuk</Text>
                  <Text style={[styles.summaryValue, { color: colors.primary }]}>
                    {formatRupiah(
                      rows
                        .filter((row) => row.type === 'income')
                        .reduce((total, row) => total + row.amount, 0),
                    )}
                  </Text>
                </View>
                <View style={styles.summaryPill}>
                  <Text style={styles.summaryLabel}>Keluar</Text>
                  <Text style={[styles.summaryValue, { color: colors.expense }]}>
                    {formatRupiah(
                      rows
                        .filter((row) => row.type === 'expense')
                        .reduce((total, row) => total + row.amount, 0),
                    )}
                  </Text>
                </View>
              </View>
            </View>

            <View style={styles.card}>
              <Pressable style={styles.selectAllRow} onPress={toggleAll}>
                <Ionicons
                  name={selected.size === rows.length ? 'checkbox' : 'square-outline'}
                  size={20}
                  color={colors.primary}
                />
                <Text style={styles.selectAllText}>
                  {selected.size === rows.length ? 'Batalkan semua' : 'Pilih semua'}
                </Text>
                <Text style={styles.selectCount}>
                  {chosenCount}/{rows.length}
                </Text>
              </Pressable>

              {rows.map((row, index) => {
                const active = selected.has(index);
                const category = guessCategoryName(row.note, row.type);
                return (
                  <Pressable
                    key={`${row.date}-${index}`}
                    style={styles.row}
                    onPress={() => toggleRow(index)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: active }}
                  >
                    <Ionicons
                      name={active ? 'checkbox' : 'square-outline'}
                      size={20}
                      color={active ? colors.primary : colors.textMuted}
                    />
                    <View style={styles.rowMain}>
                      <Text style={styles.rowNote} numberOfLines={2}>
                        {row.note}
                      </Text>
                      <Text style={styles.rowMeta}>
                        {dayLabel(row.date)} · {category}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.rowAmount,
                        { color: row.type === 'income' ? colors.primary : colors.text },
                      ]}
                    >
                      {row.type === 'income' ? '+' : '-'}
                      {formatRupiah(row.amount)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              style={[styles.primaryButton, (!chosenCount || saving) && styles.buttonDisabled]}
              onPress={() => void save()}
              disabled={!chosenCount || saving}
            >
              {saving ? (
                <ActivityIndicator color={colors.onPrimary} />
              ) : (
                <Text style={styles.primaryButtonText}>Impor {chosenCount} transaksi</Text>
              )}
            </Pressable>
            <Text style={styles.footnote}>
              Kategori ditebak otomatis dari keterangan dan bisa diubah di detail transaksi. Impor
              aman diulang — transaksi yang sama otomatis dilewati.
            </Text>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xl * 2 },
    card: {
      padding: spacing.lg,
      gap: spacing.md,
      ...surfaceCard(colors),
    },
    cardTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
    hint: { fontSize: 13, lineHeight: 19, color: colors.textMuted },
    primaryButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      backgroundColor: colors.primary,
      borderRadius: radius.button,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.lg,
    },
    primaryButtonText: { fontSize: 15, fontWeight: '700', color: colors.onPrimary },
    buttonDisabled: { opacity: 0.6 },
    errorCard: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.dangerSoft,
      backgroundColor: colors.dangerSoft,
    },
    errorText: { flex: 1, fontSize: 13, lineHeight: 19, color: colors.expense },
    summaryRow: { flexDirection: 'row', gap: spacing.sm },
    summaryPill: {
      flex: 1,
      padding: spacing.md,
      borderRadius: radius.button,
      borderWidth: 1,
      borderColor: colors.border,
    },
    summaryLabel: { fontSize: 11, color: colors.textMuted },
    summaryValue: { fontSize: 15, fontWeight: '700', marginTop: 2 },
    selectAllRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingBottom: spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    selectAllText: { flex: 1, fontSize: 13, fontWeight: '600', color: colors.text },
    selectCount: { fontSize: 12, color: colors.textMuted },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    rowMain: { flex: 1, gap: 2 },
    rowNote: { fontSize: 13, fontWeight: '600', color: colors.text },
    rowMeta: { fontSize: 11, color: colors.textMuted },
    rowAmount: { fontSize: 13, fontWeight: '700' },
    footnote: { fontSize: 11, lineHeight: 16, color: colors.textMuted },
  });
