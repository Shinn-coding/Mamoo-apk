import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { showAlert } from '@/components/ui/dialog';
import { File } from 'expo-file-system';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';

import { ColumnMappingCard } from '@/components/import/mapping-card';
import { listCategories } from '@/db/repositories/categories.repository';
import { getSetting, setSetting } from '@/db/repositories/settings.repository';
import { insertImportedTransactions } from '@/db/repositories/transactions.repository';
import { getDefaultWallet } from '@/db/repositories/wallets.repository';
import {
  autoMap,
  buildSourceRefs,
  buildTable,
  missingRoles,
  parsePdfStatement,
  parseTable,
  parseTextStatement,
  type BankStatement,
  type ColumnMapping,
  type ParsedTable,
  type PendingImport,
} from '@/features/import';
import { sourceKindFor, usePendingImportStore } from '@/features/import/pending';
import { cleanupOcrCache } from '@/features/receipt/ocr-cache';
import { normalizeFileUri, recognizeReceiptText } from '@/features/receipt/ocr';
import { parseReceipt, type ParsedReceipt } from '@/features/receipt/parse-receipt';
import { useAppStore } from '@/store/use-app-store';
import { useDataStore } from '@/store/use-data-store';
import { guessCategoryName, resolveCategoryId } from '@/utils/category-rules';
import { formatDateRange, todayLocal } from '@/utils/date';
import { formatRupiah } from '@/utils/format';
import { extractPdfText } from '@/utils/pdf/extract';
import { useTheme, useThemedStyles } from '@/theme/theme-provider';
import { radius, spacing, surfaceCard, type ThemeColors } from '@/theme/theme';

const MAPPING_PREFIX = 'import_mapping:';
const DOCUMENT_TYPES = [
  'application/pdf',
  'text/csv',
  'text/comma-separated-values',
  'text/tab-separated-values',
  'text/plain',
  'image/*',
];

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function dayLabel(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
  });
}

function receiptStatement(parsed: ParsedReceipt): BankStatement | null {
  if (!parsed.amount) return null;
  const date = parsed.date ?? todayLocal();
  return {
    bank: parsed.source ?? 'Resi',
    account: null,
    periodStart: date,
    periodEnd: date,
    rows: [
      {
        date,
        note: parsed.note ?? 'Resi',
        amount: parsed.amount,
        type: parsed.type,
      },
    ],
  };
}

export default function ImportScreen() {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const bump = useDataStore((state) => state.bump);
  const profileName = useAppStore((state) => state.settings.profileName);
  const pending = usePendingImportStore((state) => state.pending);
  const params = useLocalSearchParams<{ share?: string | string[] }>();
  const shareToken = Array.isArray(params.share) ? params.share[0] : params.share;

  const [parsing, setParsing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statement, setStatement] = useState<BankStatement | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [table, setTable] = useState<ParsedTable | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [needsMapping, setNeedsMapping] = useState(false);
  const [sourceName, setSourceName] = useState('');
  const [mode, setMode] = useState<'receipt' | 'statement'>('statement');
  const [ocrText, setOcrText] = useState<string | null>(null);
  const [receiptParsed, setReceiptParsed] = useState<ParsedReceipt | null>(null);
  const [textStatement, setTextStatement] = useState<BankStatement | null>(null);

  const rows = statement?.rows ?? [];
  const chosenCount = rows.reduce(
    (count, _row, index) => count + (selected.has(index) ? 1 : 0),
    0,
  );
  const incomeTotal = rows
    .filter((row) => row.type === 'income')
    .reduce((total, row) => total + row.amount, 0);
  const expenseTotal = rows
    .filter((row) => row.type === 'expense')
    .reduce((total, row) => total + row.amount, 0);

  const applyStatement = (next: BankStatement, source: string) => {
    setStatement(next);
    setSelected(new Set(next.rows.map((_row, index) => index)));
    setError(null);
    setNeedsMapping(false);
    setTable(null);
    setSourceName(source);
  };

  const readTextFile = async (file: PendingImport): Promise<string> => {
    const uri = normalizeFileUri(file.uri);
    const handle = new File(uri);
    if (!handle.exists) throw new Error(`File tidak ditemukan di HP: ${uri}`);
    if (handle.size === 0) throw new Error('File kosong (0 byte).');
    return handle.text();
  };

  const parseCsvText = async (text: string, name: string) => {
    const nextTable = buildTable(text);
    let nextMapping = autoMap(nextTable.headers);
    const saved = await getSetting(`${MAPPING_PREFIX}${nextTable.fingerprint}`);
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as Record<string, unknown>;
        const valid: ColumnMapping = {};
        for (const [role, index] of Object.entries(parsed)) {
          if (typeof index === 'number' && index >= 0 && index < nextTable.headers.length) {
            valid[role as keyof ColumnMapping] = index;
          }
        }
        nextMapping = { ...nextMapping, ...valid };
      } catch {
        // Peta lama rusak — pakai hasil deteksi otomatis.
      }
    }

    if (missingRoles(nextMapping).length) {
      setTable(nextTable);
      setMapping(nextMapping);
      setNeedsMapping(true);
      setStatement(null);
      setSelected(new Set());
      setSourceName(name);
      return;
    }
    try {
      applyStatement(parseTable(nextTable, nextMapping, 'CSV'), name);
    } catch (caught) {
      // Tampilkan peta kolom supaya pengguna bisa membetulkan kolom yang
      // salah terdeteksi, bukan hanya melihat error.
      setTable(nextTable);
      setMapping(nextMapping);
      setNeedsMapping(true);
      setStatement(null);
      setSelected(new Set());
      setSourceName(name);
      setError(errorMessage(caught));
    }
  };

  const parsePdf = async (file: PendingImport) => {
    const uri = normalizeFileUri(file.uri);
    const handle = new File(uri);
    if (!handle.exists) throw new Error(`File tidak ditemukan di HP: ${uri}`);
    if (handle.size === 0) throw new Error('File PDF kosong (0 byte).');

    const pages = extractPdfText(await handle.bytes());
    applyStatement(parsePdfStatement(pages), file.name);
  };

  const parseImage = async (file: PendingImport) => {
    const text = await recognizeReceiptText(file.uri);
    setOcrText(text);

    let walletName: string | null = null;
    try {
      walletName = (await getDefaultWallet())?.name ?? null;
    } catch {
      // Petunjuk dompet hanya membantu deteksi arah; OCR tetap dilanjutkan.
    }

    const parsedReceipt = parseReceipt(text, {
      profileName,
      walletName,
      fileName: file.name,
    });
    setReceiptParsed(parsedReceipt);
    let many: BankStatement | null = null;
    try {
      many = parseTextStatement(text);
    } catch {
      many = null;
    }
    setTextStatement(many);

    const single = receiptStatement(parsedReceipt);

    if (many && many.rows.length > 1) {
      setMode('statement');
      applyStatement(many, file.name);
      return;
    }
    if (single) {
      setMode('receipt');
      applyStatement(single, file.name);
      return;
    }
    if (many && many.rows.length) {
      setMode('statement');
      applyStatement(many, file.name);
      return;
    }
    setMode('receipt');
    setError('Nominal resi belum terbaca. Coba mode Mutasi, atau catat manual.');
  };

  const parseTextFile = async (text: string, name: string) => {
    const firstLine = text.split(/\r?\n/).find((line) => line.trim()) ?? '';
    if (/[;,\t|]/.test(firstLine)) {
      await parseCsvText(text, name);
      return;
    }
    try {
      applyStatement(parseTextStatement(text), name);
    } catch (caught) {
      if (/[\n\r].*[;,\t|]/.test(text)) {
        await parseCsvText(text, name);
        return;
      }
      throw caught;
    }
  };

  const parsePending = async (file: PendingImport) => {
    setParsing(true);
    setError(null);
    setStatement(null);
    setSelected(new Set());
    setTable(null);
    setNeedsMapping(false);
    setOcrText(null);
    setReceiptParsed(null);
    setTextStatement(null);
    setMode('statement');
    setSourceName(file.name);

    try {
      if (file.kind === 'pdf') {
        await parsePdf(file);
      } else if (file.kind === 'image') {
        await parseImage(file);
      } else {
        await parseTextFile(await readTextFile(file), file.name);
      }
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setParsing(false);
    }
  };

  const parsePendingRef = useRef(parsePending);
  const handledShare = useRef<string | null>(null);
  useEffect(() => {
    parsePendingRef.current = parsePending;
  });

  useEffect(() => {
    if (!pending || pending.token !== shareToken) return;
    if (handledShare.current === pending.token) return;
    handledShare.current = pending.token;
    usePendingImportStore.getState().clear();
    void parsePendingRef.current(pending.file);
  }, [pending, shareToken]);

  useEffect(
    () => () => {
      // Hapus sisa salinan OCR saat pengguna meninggalkan layar preview.
      void cleanupOcrCache();
    },
    [],
  );

  const pickFile = async () => {
    try {
      const DocumentPicker = await import('expo-document-picker');
      const result = await DocumentPicker.getDocumentAsync({
        type: DOCUMENT_TYPES,
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) return;
      const name = asset.name || 'impor';
      await parsePending({
        uri: asset.uri,
        name,
        mimeType: asset.mimeType ?? null,
        kind: sourceKindFor(asset.mimeType, name),
      });
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  const pickImage = async () => {
    try {
      const ImagePicker = await import('expo-image-picker');
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 1,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) return;
      const name = asset.fileName ?? 'resi.jpg';
      await parsePending({
        uri: asset.uri,
        name,
        mimeType: asset.mimeType ?? 'image/jpeg',
        kind: 'image',
      });
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  const switchMode = (next: 'receipt' | 'statement') => {
    setMode(next);
    setError(null);
    if (next === 'receipt') {
      const single = receiptParsed ? receiptStatement(receiptParsed) : null;
      if (single) {
        applyStatement(single, sourceName);
      } else {
        setStatement(null);
        setError('Nominal resi belum terbaca. Coba mode Mutasi, atau catat manual.');
      }
      return;
    }
    if (textStatement?.rows.length) {
      applyStatement(textStatement, sourceName);
    } else {
      setStatement(null);
      setError('Tidak ada daftar transaksi yang terbaca dari gambar ini.');
    }
  };

  const changeReceiptType = (type: 'income' | 'expense') => {
    if (!receiptParsed) return;
    const next = { ...receiptParsed, type };
    setReceiptParsed(next);
    const single = receiptStatement(next);
    if (single) applyStatement(single, sourceName);
  };

  const applyMapping = async () => {
    if (!table) return;
    if (missingRoles(mapping).length) {
      showAlert('Peta kolom belum lengkap', 'Pilih minimal tanggal, keterangan, dan nominal.');
      return;
    }
    setApplying(true);
    setError(null);
    try {
      const next = parseTable(table, mapping, 'CSV');
      await setSetting(`${MAPPING_PREFIX}${table.fingerprint}`, JSON.stringify(mapping));
      applyStatement(next, sourceName || 'CSV');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setApplying(false);
    }
  };

  const openManual = () => {
    const parsed = receiptParsed;
    router.push({
      pathname: '/transaction/new',
      params: {
        receipt: '1',
        ...(parsed?.type ? { type: parsed.type } : {}),
        ...(parsed?.amount ? { amount: String(parsed.amount) } : {}),
        ...(parsed?.date ? { date: parsed.date } : {}),
        ...(parsed?.note ? { note: parsed.note } : {}),
      },
    });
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
      showAlert(
        'Impor selesai',
        `${result.inserted} transaksi ditambahkan.` +
          (result.skipped ? `\n${result.skipped} dilewati karena sudah pernah diimpor.` : ''),
        [{ text: 'OK', onPress: () => router.back() }],
      );
    } catch (caught) {
      showAlert('Gagal impor', errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.container}>
      <Stack.Screen
        options={{
          headerShown: true,
          title: 'Impor',
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
          headerTitleStyle: { fontWeight: '700' },
        }}
      />

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <View style={styles.heroRow}>
            <View style={styles.heroIcon}>
              <Ionicons name="cloud-offline-outline" size={22} color={colors.primaryDark} />
            </View>
            <View style={styles.heroText}>
              <Text style={styles.cardTitle}>Impor mutasi & resi</Text>
              <Text style={styles.hint}>
                PDF mutasi, CSV/TSV, atau gambar resi. Semua diproses offline di HP — tidak ada
                data yang diunggah.
              </Text>
            </View>
          </View>

          <View style={styles.actions}>
            <Pressable
              style={[styles.primaryButton, parsing && styles.disabled]}
              onPress={() => void pickFile()}
              disabled={parsing}
            >
              {parsing ? (
                <ActivityIndicator color={colors.onPrimary} />
              ) : (
                <>
                  <Ionicons name="document-attach-outline" size={18} color={colors.onPrimary} />
                  <Text style={styles.primaryButtonText}>Pilih file</Text>
                </>
              )}
            </Pressable>
            <Pressable
              style={[styles.secondaryButton, parsing && styles.disabled]}
              onPress={() => void pickImage()}
              disabled={parsing}
            >
              <Ionicons name="image-outline" size={18} color={colors.primaryDark} />
              <Text style={styles.secondaryButtonText}>Gambar resi</Text>
            </Pressable>
          </View>

          <View style={styles.formatRow}>
            {['PDF', 'CSV / TSV', 'Gambar'].map((format) => (
              <View key={format} style={styles.formatChip}>
                <Text style={styles.formatText}>{format}</Text>
              </View>
            ))}
            <Text style={styles.formatHint}>Maks. 1 file</Text>
          </View>
        </View>

        {parsing ? (
          <View style={styles.processing}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.processingText}>Membaca file…</Text>
          </View>
        ) : null}

        {error ? (
          <View style={styles.errorCard}>
            <Ionicons name="alert-circle-outline" size={18} color={colors.expense} />
            <View style={styles.errorBody}>
              <Text style={styles.errorText}>{error}</Text>
              <Pressable onPress={openManual}>
                <Text style={styles.link}>Catat manual</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {ocrText ? (
          <View style={styles.segment}>
            <Pressable
              onPress={() => switchMode('receipt')}
              style={[styles.segmentItem, mode === 'receipt' && styles.segmentActive]}
            >
              <Text
                style={[styles.segmentText, mode === 'receipt' && styles.segmentTextActive]}
              >
                Resi · 1
              </Text>
            </Pressable>
            <Pressable
              onPress={() => switchMode('statement')}
              style={[styles.segmentItem, mode === 'statement' && styles.segmentActive]}
            >
              <Text
                style={[styles.segmentText, mode === 'statement' && styles.segmentTextActive]}
              >
                Mutasi{textStatement ? ` · ${textStatement.rows.length}` : ''}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {table && needsMapping ? (
          <ColumnMappingCard
            table={table}
            mapping={mapping}
            onChange={setMapping}
            onApply={() => void applyMapping()}
            applying={applying}
          />
        ) : null}

        {ocrText && !statement ? (
          <View style={styles.card}>
            <View style={styles.ocrHeader}>
              <Text style={styles.cardTitle}>Teks terbaca</Text>
              <Pressable onPress={openManual}>
                <Text style={styles.link}>Catat manual</Text>
              </Pressable>
            </View>
            <Text style={styles.ocrText} numberOfLines={10}>
              {ocrText}
            </Text>
            <Text style={styles.hint}>
              Teks di atas tidak cukup untuk mengisi nominal/tanggal otomatis. Kamu bisa
              menyalinnya ke form manual.
            </Text>
          </View>
        ) : null}

        {statement ? (
          <>
            <View style={styles.card}>
              <View style={styles.statementHeader}>
                <View style={styles.statementTitleWrap}>
                  <Text style={styles.cardTitle}>{statement.bank}</Text>
                  <Text style={styles.hint}>
                    {statement.account ? `Rekening ${statement.account} · ` : ''}
                    {formatDateRange(statement.periodStart, statement.periodEnd)} · {rows.length}{' '}
                    transaksi
                  </Text>
                </View>
                {sourceName ? (
                  <View style={styles.sourceBadge}>
                    <Text style={styles.sourceBadgeText} numberOfLines={1}>
                      {sourceName}
                    </Text>
                  </View>
                ) : null}
              </View>
              <View style={styles.summaryRow}>
                <View style={styles.summaryPill}>
                  <Text style={styles.summaryLabel}>Masuk</Text>
                  <Text style={[styles.summaryValue, { color: colors.primary }]}>
                    {formatRupiah(incomeTotal)}
                  </Text>
                </View>
                <View style={styles.summaryPill}>
                  <Text style={styles.summaryLabel}>Keluar</Text>
                  <Text style={[styles.summaryValue, { color: colors.expense }]}>
                    {formatRupiah(expenseTotal)}
                  </Text>
                </View>
              </View>

              {mode === 'receipt' && rows.length === 1 ? (
                <View style={styles.typeRow}>
                  <Text style={styles.typeLabel}>Jenis transaksi</Text>
                  <View style={styles.typeSwitch}>
                    {(['income', 'expense'] as const).map((type) => {
                      const active = rows[0]?.type === type;
                      const label = type === 'income' ? 'Masuk' : 'Keluar';
                      return (
                        <Pressable
                          key={type}
                          onPress={() => changeReceiptType(type)}
                          style={[styles.typeItem, active && styles.typeItemActive]}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                        >
                          <Text
                            style={[
                              styles.typeItemText,
                              active && styles.typeItemTextActive,
                              active && {
                                color: type === 'income' ? colors.primary : colors.expense,
                              },
                            ]}
                          >
                            {label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}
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
              style={[styles.primaryButton, (!chosenCount || saving) && styles.disabled]}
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
    heroRow: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
    heroIcon: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primaryLight,
    },
    heroText: { flex: 1, gap: 4 },
    actions: { flexDirection: 'row', gap: spacing.sm },
    primaryButton: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      minHeight: 44,
      backgroundColor: colors.primary,
      borderRadius: radius.button,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.md,
    },
    primaryButtonText: { fontSize: 14, fontWeight: '700', color: colors.onPrimary },
    secondaryButton: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      minHeight: 44,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      borderRadius: radius.button,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.md,
    },
    secondaryButtonText: { fontSize: 14, fontWeight: '700', color: colors.primaryDark },
    disabled: { opacity: 0.6 },
    formatRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    formatChip: {
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: radius.pill,
      backgroundColor: colors.primaryLight,
    },
    formatText: { fontSize: 10, fontWeight: '700', color: colors.primaryDark },
    formatHint: { marginLeft: 'auto', fontSize: 10, color: colors.textMuted },
    processing: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radius.button,
      backgroundColor: colors.primaryLight,
    },
    processingText: { fontSize: 13, fontWeight: '600', color: colors.primaryDark },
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
    errorText: { fontSize: 13, lineHeight: 19, color: colors.expense },
    errorBody: { flex: 1, gap: 4 },
    segment: {
      flexDirection: 'row',
      padding: 4,
      borderRadius: radius.pill,
      backgroundColor: colors.primaryLight,
    },
    segmentItem: {
      flex: 1,
      minHeight: 36,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    segmentActive: { backgroundColor: colors.surface },
    segmentText: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
    segmentTextActive: { color: colors.primaryDark, fontWeight: '700' },
    ocrHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    ocrText: {
      fontFamily: 'monospace',
      fontSize: 11,
      lineHeight: 17,
      color: colors.textMuted,
    },
    link: { fontSize: 12, fontWeight: '700', color: colors.primaryDark },
    statementHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
    statementTitleWrap: { flex: 1, gap: 4 },
    sourceBadge: {
      maxWidth: 104,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: radius.pill,
      backgroundColor: colors.primaryLight,
    },
    sourceBadgeText: { fontSize: 10, fontWeight: '600', color: colors.primaryDark },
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
    typeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    typeLabel: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
    typeSwitch: {
      flexDirection: 'row',
      padding: 3,
      borderRadius: radius.pill,
      backgroundColor: colors.primaryLight,
    },
    typeItem: {
      minHeight: 32,
      minWidth: 64,
      paddingHorizontal: 12,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    typeItemActive: { backgroundColor: colors.surface },
    typeItemText: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
    typeItemTextActive: { fontWeight: '700' },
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
