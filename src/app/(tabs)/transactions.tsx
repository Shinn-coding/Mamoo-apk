import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';

import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { AppIcon } from '@/components/ui/app-icon';
import { CatatButton } from '@/components/ui/catat-button';
import { GlassSceneTarget } from '@/components/ui/glass-scene';
import { PageHeader } from '@/components/ui/page-header';
import { useTabBarClearance } from '@/components/ui/glass-tab-bar';
import { listCategories } from '@/db/repositories/categories.repository';
import { listWallets } from '@/db/repositories/wallets.repository';
import {
  countTransactions,
  deleteAllTransactions,
  listTransactions,
  type TransactionFilter,
} from '@/db/repositories/transactions.repository';
import { useAppStore } from '@/store/use-app-store';
import { useDataStore, useDataVersion } from '@/store/use-data-store';
import {
  addMonths,
  formatDateRange,
  formatDayLabel,
  formatMonthLabel,
  getCycleRange,
  todayLocal,
} from '@/utils/date';
import { formatRupiahSigned } from '@/utils/format';
import { useTheme, useThemedStyles } from '@/theme/theme-provider';
import { radius, spacing, type ThemeColors } from '@/theme/theme';
import type { Category, Transaction, TransactionType, Wallet } from '@/db/types';

type TypeFilter = 'all' | 'expense' | 'income';

type Section = { title: string; data: Transaction[] };

export default function TransactionsScreen() {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const router = useRouter();
  const version = useDataVersion();
  const bump = useDataStore((state) => state.bump);
  const cycleStartDay = useAppStore((state) => state.settings.budgetCycleStartDay);
  const clearance = useTabBarClearance();

  const [cycleStart, setCycleStart] = useState(() => getCycleRange(todayLocal(), cycleStartDay).start);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [search, setSearch] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteScope, setDeleteScope] = useState<'month' | 'all'>('month');
  const [deleteCounts, setDeleteCounts] = useState<{ month: number; all: number } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [categories, setCategories] = useState<Category[]>([]);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);

  const cycle = useMemo(
    () => getCycleRange(cycleStart, cycleStartDay),
    [cycleStart, cycleStartDay],
  );

  const reload = useCallback(async () => {
    const filter: TransactionFilter = {
      from: cycle.start,
      to: cycle.end,
      type: typeFilter === 'all' ? undefined : (typeFilter as TransactionType),
      search: search.trim() ? search.trim() : undefined,
    };
    const [cats, wals, txs] = await Promise.all([
      listCategories(),
      listWallets(true),
      listTransactions(filter),
    ]);
    setCategories(cats);
    setWallets(wals);
    setTransactions(txs);
  }, [cycle.start, cycle.end, typeFilter, search]);

  useEffect(() => {
    void reload();
  }, [reload, version]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  const sections = useMemo<Section[]>(() => {
    const map = new Map<string, Transaction[]>();
    for (const transaction of transactions) {
      const bucket = map.get(transaction.date) ?? [];
      bucket.push(transaction);
      map.set(transaction.date, bucket);
    }
    return [...map.entries()].map(([date, items]) => ({ title: formatDayLabel(date), data: items }));
  }, [transactions]);

  const categoryById = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories],
  );
  const walletById = useMemo(() => new Map(wallets.map((wallet) => [wallet.id, wallet])), [wallets]);

  const openManageMenu = () => {
    Alert.alert('Kelola data transaksi', 'Pilih yang mau diatur.', [
      { text: 'Batal', style: 'cancel' },
      { text: 'Dompet', onPress: () => router.push('/wallets') },
      { text: 'Kategori', onPress: () => router.push('/categories') },
    ]);
  };

  const openDeleteAll = async () => {
    setDeleteScope('month');
    setDeleteCounts(null);
    setDeleteOpen(true);
    try {
      const [month, all] = await Promise.all([
        countTransactions({ from: cycle.start, to: cycle.end }),
        countTransactions(),
      ]);
      setDeleteCounts({ month, all });
    } catch (caught) {
      setDeleteOpen(false);
      Alert.alert(
        'Gagal memuat jumlah',
        caught instanceof Error ? caught.message : 'Terjadi kesalahan.',
      );
    }
  };

  const closeDeleteAll = () => {
    if (!deleting) setDeleteOpen(false);
  };

  const selectedDeleteCount =
    deleteScope === 'month' ? (deleteCounts?.month ?? 0) : (deleteCounts?.all ?? 0);

  const confirmDeleteAll = async () => {
    if (deleting || !deleteCounts || !selectedDeleteCount) return;
    setDeleting(true);
    try {
      const removed = await deleteAllTransactions(
        deleteScope === 'month' ? { from: cycle.start, to: cycle.end } : {},
      );
      bump();
      setDeleteOpen(false);
      Alert.alert('Transaksi dihapus', `${removed} transaksi dihapus permanen.`);
    } catch (caught) {
      Alert.alert(
        'Gagal menghapus',
        caught instanceof Error ? caught.message : 'Terjadi kesalahan.',
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <GlassSceneTarget name="transactions" style={styles.container}>
      <PageHeader
        title="Transaksi"
        action={
          <View style={styles.headerActions}>
            <Pressable
              style={styles.manageButton}
              onPress={openManageMenu}
              accessibilityRole="button"
              accessibilityLabel="Kelola dompet dan kategori"
            >
              <Ionicons name="options-outline" size={14} color={colors.primary} />
              <Text style={styles.manageText}>Dompet & Kategori</Text>
            </Pressable>
            <Pressable
              style={styles.trashButton}
              onPress={() => void openDeleteAll()}
              accessibilityRole="button"
              accessibilityLabel="Hapus semua transaksi"
            >
              <Ionicons name="trash-outline" size={17} color={colors.expense} />
            </Pressable>
          </View>
        }
      />

      <View style={styles.topBar}>
        <View style={styles.monthNav}>
          <Pressable
            onPress={() => setCycleStart((current) => addMonths(current, -1))}
            hitSlop={8}
          >
            <Ionicons name="chevron-back" size={20} color={colors.text} />
          </Pressable>
          <View style={styles.monthLabel}>
            <Text style={styles.monthText}>{formatMonthLabel(cycle.start)}</Text>
            <Text style={styles.monthSub}>{formatDateRange(cycle.start, cycle.end)}</Text>
          </View>
          <Pressable
            onPress={() => setCycleStart((current) => addMonths(current, 1))}
            hitSlop={8}
          >
            <Ionicons name="chevron-forward" size={20} color={colors.text} />
          </Pressable>
        </View>
      </View>

      <View style={styles.filterRow}>
        {(
          [
            { key: 'all', label: 'Semua' },
            { key: 'expense', label: 'Keluar' },
            { key: 'income', label: 'Masuk' },
          ] as const
        ).map((option) => (
          <Pressable
            key={option.key}
            style={[styles.chip, typeFilter === option.key && styles.chipActive]}
            onPress={() => setTypeFilter(option.key)}
          >
            <Text style={[styles.chipText, typeFilter === option.key && styles.chipTextActive]}>
              {option.label}
            </Text>
          </Pressable>
        ))}
        <TextInput
          style={styles.search}
          value={search}
          onChangeText={setSearch}
          placeholder="Cari catatan…"
          placeholderTextColor={colors.textMuted}
        />
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={[styles.list, { paddingBottom: clearance + 72 }]}
        ListEmptyComponent={
          <EmptyState
            icon="swap-horizontal-outline"
            title="Belum ada transaksi"
            message="Ketuk tombol Catat untuk mencatat pengeluaran atau pemasukan pertamamu."
          />
        }
        renderSectionHeader={({ section }) => (
          <Text style={styles.sectionHeader}>{section.title}</Text>
        )}
        renderItem={({ item }) => {
          const category = item.category_id ? categoryById.get(item.category_id) : undefined;
          const wallet = walletById.get(item.wallet_id);
          const isExpense = item.type === 'expense';
          const incomeType = item.type === 'income';
          return (
            <Pressable
              style={styles.row}
              onPress={() => router.push(`/transaction/new?id=${item.id}`)}
            >
              <View
                style={[
                  styles.iconCircle,
                  { backgroundColor: `${category?.color ?? colors.textMuted}14` },
                ]}
              >
                <AppIcon name={category?.icon ?? 'dots-horizontal'} color={category?.color ?? colors.textMuted} size={20} />
              </View>
              <View style={styles.rowMain}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {item.note || category?.name || (item.type === 'initial' ? 'Saldo awal' : 'Transaksi')}
                </Text>
                <Text style={styles.rowSub} numberOfLines={1}>
                  {[category?.name, wallet?.name].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <Text
                style={[
                  styles.rowAmount,
                  { color: isExpense ? colors.expense : incomeType ? colors.primary : colors.text },
                ]}
              >
                {formatRupiahSigned(isExpense ? -item.amount : item.amount)}
              </Text>
            </Pressable>
          );
        }}
      />

      <ConfirmDialog
        visible={deleteOpen}
        title="Hapus semua transaksi?"
        description="Tindakan ini permanen dan tidak bisa dibatalkan. Pilih cakupan yang mau dihapus."
        icon="trash-outline"
        confirmLabel={deleteCounts ? `Hapus ${selectedDeleteCount}` : 'Hapus'}
        cancelLabel="Batal"
        destructive
        busy={deleting}
        confirmDisabled={!deleteCounts || selectedDeleteCount === 0}
        onCancel={closeDeleteAll}
        onConfirm={() => void confirmDeleteAll()}
      >
        {deleteCounts ? (
          <View style={styles.scopeList}>
            <Pressable
              style={[
                styles.scopeOption,
                deleteScope === 'month' && styles.scopeOptionActive,
              ]}
              onPress={() => setDeleteScope('month')}
              accessibilityRole="radio"
              accessibilityState={{ checked: deleteScope === 'month' }}
            >
              <View style={[styles.radio, deleteScope === 'month' && styles.radioActive]}>
                {deleteScope === 'month' ? <View style={styles.radioDot} /> : null}
              </View>
              <View style={styles.scopeTextWrap}>
                <Text style={styles.scopeTitle}>Bulan ini</Text>
                <Text style={styles.scopeDetail}>
                  {formatDateRange(cycle.start, cycle.end)}
                </Text>
              </View>
              <Text style={styles.scopeCount}>{deleteCounts.month}</Text>
            </Pressable>

            <Pressable
              style={[styles.scopeOption, deleteScope === 'all' && styles.scopeOptionActive]}
              onPress={() => setDeleteScope('all')}
              accessibilityRole="radio"
              accessibilityState={{ checked: deleteScope === 'all' }}
            >
              <View style={[styles.radio, deleteScope === 'all' && styles.radioActive]}>
                {deleteScope === 'all' ? <View style={styles.radioDot} /> : null}
              </View>
              <View style={styles.scopeTextWrap}>
                <Text style={styles.scopeTitle}>Semua transaksi</Text>
                <Text style={styles.scopeDetail}>Seluruh riwayat di HP ini</Text>
              </View>
              <Text style={styles.scopeCount}>{deleteCounts.all}</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.countLoading}>
            <ActivityIndicator color="#176B43" size="small" />
            <Text style={styles.scopeDetail}>Menghitung transaksi…</Text>
          </View>
        )}
        <Text style={styles.deleteWarning}>
          Saldo awal juga termasuk. Data yang sudah dihapus tidak bisa dikembalikan.
        </Text>
      </ConfirmDialog>

      <CatatButton />
    </GlassSceneTarget>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
  },
  monthNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  monthLabel: { alignItems: 'center', minWidth: 150 },
  monthText: { fontSize: 16, fontWeight: '800', color: colors.text },
  monthSub: { fontSize: 11, color: colors.textMuted },
  manageButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.primaryLight,
  },
  manageText: { color: colors.primary, fontWeight: '700', fontSize: 12 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  trashButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.dangerSoft,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  chip: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 13, color: colors.textMuted },
  chipTextActive: { color: colors.onPrimary, fontWeight: '700' },
  search: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    fontSize: 13,
    color: colors.text,
  },
  list: { paddingHorizontal: spacing.lg, paddingTop: spacing.xs },
  sectionHeader: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textMuted,
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowMain: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 15, fontWeight: '600', color: colors.text },
  rowSub: { fontSize: 12, color: colors.textMuted },
  rowAmount: { fontSize: 15, fontWeight: '700' },
  scopeList: { gap: spacing.sm },
  scopeOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#C8D3CB',
    backgroundColor: '#FFFFFF',
  },
  scopeOptionActive: { borderColor: '#176B43', backgroundColor: '#F3FAF6' },
  radio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: '#C8D3CB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioActive: { borderColor: '#176B43' },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#176B43' },
  scopeTextWrap: { flex: 1, gap: 2 },
  scopeTitle: { fontSize: 14, fontWeight: '700', color: '#18251E' },
  scopeDetail: { fontSize: 12, color: '#526158' },
  scopeCount: { fontSize: 16, fontWeight: '800', color: '#176B43' },
  countLoading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.lg,
  },
  deleteWarning: { fontSize: 11, lineHeight: 16, color: '#526158' },
});
