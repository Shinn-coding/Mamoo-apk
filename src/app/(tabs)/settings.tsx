import { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { showAlert } from '@/components/ui/dialog';
import { useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import Constants from 'expo-constants';

import GREEN_LOGO from '@/assets/images/mamoo-logo-green.png';
import WHITE_LOGO from '@/assets/images/mamoo-wordmark.png';

import { exportBackup, restoreBackup, resetAllData } from '@/db/repositories/backup.repository';
import { listTransactionsForExport } from '@/db/repositories/transactions.repository';
import { clearPinHash } from '@/utils/pin';
import { authenticateBiometric, getBiometricAvailability } from '@/utils/biometric';
import { shareTextFile, readPickedJsonFile } from '@/utils/export';
import { buildCsv } from '@/utils/csv';
import { validateBackupPayload, BACKUP_FILE_PREFIX, type BackupPayload } from '@/utils/backup';
import { useAppStore } from '@/store/use-app-store';
import { useDataStore } from '@/store/use-data-store';
import { GlassSceneTarget } from '@/components/ui/glass-scene';
import { PageHeader } from '@/components/ui/page-header';
import { ProfileAvatar } from '@/components/ui/profile-avatar';
import { useTabBarClearance } from '@/components/ui/glass-tab-bar';
import { useTheme, useThemedStyles } from '@/theme/theme-provider';
import { radius, spacing, surfaceCard, type ThemeColors, type ThemeMode } from '@/theme/theme';

type NavRow = { icon: keyof typeof Ionicons.glyphMap; label: string; route: string };
type ActionRow = {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  hint: string;
  onPress: () => void;
};

const THEME_OPTIONS: { value: ThemeMode; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { value: 'system', label: 'Sistem', icon: 'phone-portrait-outline' },
  { value: 'light', label: 'Terang', icon: 'sunny-outline' },
  { value: 'dark', label: 'Gelap', icon: 'moon-outline' },
];

const NAV_ROWS: NavRow[] = [
  { icon: 'speedometer-outline', label: 'Anggaran', route: '/budgets' },
  { icon: 'wallet-outline', label: 'Kelola Dompet', route: '/wallets' },
  { icon: 'color-palette-outline', label: 'Kelola Kategori', route: '/categories' },
];

export default function SettingsScreen() {
  const router = useRouter();
  const styles = useThemedStyles(createStyles);
  const { isDark, colors } = useTheme();
  const clearance = useTabBarClearance();
  const cycleStartDay = useAppStore((state) => state.settings.budgetCycleStartDay);
  const appLockEnabled = useAppStore((state) => state.settings.appLockEnabled);
  const biometricEnabled = useAppStore((state) => state.settings.biometricEnabled);
  const themeMode = useAppStore((state) => state.settings.themeMode);
  const profileName = useAppStore((state) => state.settings.profileName);
  const changeCycleStartDay = useAppStore((state) => state.changeCycleStartDay);
  const changeAppBiometric = useAppStore((state) => state.changeAppBiometric);
  const changeThemeMode = useAppStore((state) => state.changeThemeMode);
  const refreshSettings = useAppStore((state) => state.refreshSettings);
  const bumpData = useDataStore((state) => state.bump);
  const [dayText, setDayText] = useState(String(cycleStartDay));
  const [dayError, setDayError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const applyDay = () => {
    const day = Number(dayText.replace(/\D/g, ''));
    if (!Number.isFinite(day) || day < 1 || day > 28) {
      setDayError(true);
      setDayText(String(cycleStartDay));
      return;
    }
    setDayError(false);
    void changeCycleStartDay(day);
  };

  const toggleBiometric = (value: boolean) => {
    if (!value) {
      void changeAppBiometric(false);
      return;
    }
    if (busy) return;
    setBusy('biometric');
    void (async () => {
      try {
        const availability = await getBiometricAvailability();
        if (!availability.available) {
          showAlert(
            'Biometrik belum tersedia',
            availability.hasHardware
              ? 'Daftarkan sidik jari atau wajah di pengaturan HP terlebih dahulu.'
              : 'HP ini belum memiliki sensor biometrik yang didukung.',
          );
          return;
        }
        const result = await authenticateBiometric('Aktifkan biometrik Mamoo');
        if (result.success) {
          await changeAppBiometric(true);
          return;
        }
        if (!result.cancelled) {
          showAlert('Biometrik gagal', 'Coba lagi dari pengaturan keamanan HP.');
        }
      } catch (err) {
        showAlert('Gagal', err instanceof Error ? err.message : 'Biometrik tidak bisa diaktifkan.');
      } finally {
        setBusy(null);
      }
    })();
  };

  const run = (id: string, task: () => Promise<void>) => {
    if (busy) return;
    setBusy(id);
    void (async () => {
      try {
        await task();
      } catch (err) {
        showAlert('Gagal', err instanceof Error ? err.message : 'Terjadi kesalahan.');
      } finally {
        setBusy(null);
      }
    })();
  };

  const backupJson = () => {
    if (busy) return;
    showAlert(
      'Backup JSON tidak terenkripsi',
      'File ini berisi seluruh riwayat keuangan, dompet, anggaran, dan tabungan. Siapa pun yang membukanya bisa membaca data tersebut. Jangan kirim lewat chat atau email yang tidak aman; simpan di tempat pribadi.',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Lanjutkan',
          onPress: () =>
            run('backup', async () => {
              const payload = await exportBackup();
              const stamp = payload.exported_at.slice(0, 10);
              await shareTextFile(
                `${BACKUP_FILE_PREFIX}-${stamp}.json`,
                JSON.stringify(payload, null, 2),
                'json',
              );
            }),
        },
      ],
    );
  };

  const restoreJson = () =>
    run('restore', async () => {
      const raw = await readPickedJsonFile();
      if (raw === null) return; // pengguna batal pilih file
      const payload: BackupPayload = validateBackupPayload(raw);
      return new Promise<void>((resolve, reject) => {
        showAlert(
          'Pulihkan backup?',
          `Semua data saat ini akan DIGANTI dengan isi backup (${payload.transactions.length} transaksi, ${payload.wallets.length} dompet). Kunci aplikasi dan profil di HP ini tidak berubah.`,
          [
            {
              text: 'Batal',
              style: 'cancel',
              onPress: () => resolve(),
            },
            {
              text: 'Pulihkan',
              style: 'destructive',
              onPress: () => {
                void (async () => {
                  try {
                    await restoreBackup(payload);
                    await refreshSettings();
                    bumpData();
                    showAlert('Berhasil', 'Data berhasil dipulihkan dari backup.');
                  } catch (err) {
                    reject(err instanceof Error ? err : new Error('Restore gagal.'));
                    return;
                  }
                  resolve();
                })();
              },
            },
          ],
        );
      });
    });

  const exportCsv = () =>
    run('csv', async () => {
      const rows = await listTransactionsForExport();
      const labels: Record<string, string> = {
        expense: 'Pengeluaran',
        income: 'Pemasukan',
        initial: 'Saldo Awal',
      };
      const csv = buildCsv(
        ['Tanggal', 'Tipe', 'Kategori', 'Dompet', 'Nominal', 'Catatan'],
        rows.map((row) => [
          row.date,
          labels[row.type] ?? row.type,
          row.category_name ?? '-',
          row.wallet_name,
          row.amount,
          row.note ?? '',
        ]),
      );
      await shareTextFile('mamoo-transaksi.csv', csv, 'csv');
    });

  const disableLock = () => {
    showAlert('Matikan kunci aplikasi?', 'PIN yang tersimpan juga dihapus.', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Matikan',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            await clearPinHash();
            await changeAppBiometric(false);
            await useAppStore.getState().changeAppLock(false);
          })();
        },
      },
    ]);
  };

  const resetAll = () => {
    showAlert(
      'Reset semua data?',
      'Semua transaksi, dompet, kategori, anggaran, tabungan, dan profil (nama & foto) akan DIHAPUS. Sebaiknya backup dulu di menu "Backup Data (JSON)".',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Lanjut',
          style: 'destructive',
          onPress: () => {
            showAlert('Yakin hapus semua data?', 'Tindakan ini tidak bisa dibatalkan.', [
              { text: 'Batal', style: 'cancel' },
              {
                text: 'Hapus semua',
                style: 'destructive',
                onPress: () => {
                  void (async () => {
                    await resetAllData();
                    await refreshSettings();
                    bumpData();
                    showAlert('Berhasil', 'Semua data telah direset ke awal.');
                  })();
                },
              },
            ]);
          },
        },
      ],
    );
  };

  const BACKUP_ROWS: ActionRow[] = [
    { icon: 'cloud-download-outline', label: 'Backup Data (JSON)', hint: 'File .json tidak terenkripsi — simpan di tempat pribadi', onPress: backupJson },
    { icon: 'document-text-outline', label: 'Pulihkan dari Backup', hint: 'Pilih file .json hasil backup', onPress: restoreJson },
    { icon: 'grid-outline', label: 'Ekspor Transaksi (CSV)', hint: 'Buka di Excel / Google Sheets', onPress: exportCsv },
  ];

  return (
    <GlassSceneTarget name="settings" style={styles.container}>
      <PageHeader title="Pengaturan" />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: clearance }]}>
        <Text style={styles.section}>Profil</Text>
        <Pressable
          style={styles.profileCard}
          onPress={() => router.push('/profile' as never)}
          accessibilityRole="button"
          accessibilityLabel="Atur profil"
        >
          <ProfileAvatar size={52} />
          <View style={styles.navTextWrap}>
            <Text style={styles.profileName} numberOfLines={1}>
              {profileName || 'Atur Profil'}
            </Text>
            <Text style={styles.navHint}>
              {profileName
                ? 'Nama & foto sebagai penanda HP ini'
                : 'Tambah nama dan foto sebagai penanda HP ini'}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </Pressable>

        <Text style={styles.section}>Tampilan</Text>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Tema aplikasi</Text>
          <Text style={styles.hint}>
            Pilih terang, gelap, atau ikuti pengaturan HP. Pilihan disimpan di perangkat ini.
          </Text>
          <View style={styles.themeRow}>
            {THEME_OPTIONS.map((option) => {
              const selected = themeMode === option.value;
              return (
                <Pressable
                  key={option.value}
                  style={[styles.themeOption, selected && styles.themeOptionSelected]}
                  onPress={() => void changeThemeMode(option.value)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                >
                  <Ionicons
                    name={option.icon}
                    size={18}
                    color={selected ? colors.primary : colors.textMuted}
                  />
                  <Text style={[styles.themeLabel, selected && styles.themeLabelSelected]}>
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <Text style={styles.section}>Anggaran</Text>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Tanggal mulai siklus</Text>
          <Text style={styles.hint}>
            Uang bulananmu masuk tanggal 25? Atur 25 supaya anggaran dan laporan mengikuti siklus itu
            (1–28). Berlaku juga untuk laporan.
          </Text>
          <View style={styles.dayRow}>
            <TextInput
              style={[styles.dayInput, dayError && styles.dayInputError]}
              value={dayText}
              onChangeText={(text) => setDayText(text.replace(/\D/g, ''))}
              onEndEditing={applyDay}
              keyboardType="number-pad"
              maxLength={2}
            />
            <Text style={styles.dayHint}>tanggal tiap bulan</Text>
          </View>
        </View>

        <Text style={styles.section}>Kelola Data</Text>
        <View style={styles.card}>
          {NAV_ROWS.map((row) => (
            <Pressable
              key={row.route}
              style={styles.navRow}
              onPress={() => router.push(row.route as never)}
            >
              <Ionicons name={row.icon} size={20} color={colors.primary} />
              <Text style={styles.navLabel}>{row.label}</Text>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </Pressable>
          ))}
        </View>

        <Text style={styles.section}>Impor Otomatis</Text>
        <View style={styles.card}>
          <Pressable style={styles.navRow} onPress={() => router.push('/import-pdf' as never)}>
            <Ionicons name="document-text-outline" size={20} color={colors.primary} />
            <View style={styles.navTextWrap}>
              <Text style={styles.navLabel}>Impor Mutasi & Resi</Text>
              <Text style={styles.navHint}>PDF, CSV/TSV, atau gambar resi → transaksi otomatis</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </Pressable>
          <Pressable
            style={styles.navRow}
            onPress={() =>
              showAlert(
                'Bagikan resi atau mutasi ke Mamoo',
                'Buka aplikasi bank atau e-wallet, pilih resi/gambar atau file mutasi, ketuk Bagikan, lalu pilih Mamoo. File dibaca offline di HP dan kamu tetap bisa memeriksa sebelum menyimpan.',
              )
            }
          >
            <Ionicons name="share-social-outline" size={20} color={colors.primary} />
            <View style={styles.navTextWrap}>
              <Text style={styles.navLabel}>Bagikan Resi atau Mutasi</Text>
              <Text style={styles.navHint}>Dari aplikasi bank/e-wallet → Bagikan → Mamoo</Text>
            </View>
            <Ionicons name="information-circle-outline" size={18} color={colors.textMuted} />
          </Pressable>
        </View>

        <Text style={styles.section}>Backup & Ekspor</Text>
        <View style={styles.card}>
          {BACKUP_ROWS.map((row) => (
            <Pressable key={row.label} style={styles.navRow} onPress={row.onPress} disabled={busy !== null}>
              <Ionicons name={row.icon} size={20} color={colors.primary} />
              <View style={styles.navTextWrap}>
                <Text style={styles.navLabel}>{row.label}</Text>
                <Text style={styles.navHint}>{busy === null ? row.hint : 'Memproses…'}</Text>
              </View>
              <Ionicons name="share-outline" size={18} color={colors.textMuted} />
            </Pressable>
          ))}
        </View>

        <Text style={styles.section}>Keamanan</Text>
        <View style={styles.card}>
          <Pressable style={styles.navRow} onPress={() => (appLockEnabled ? disableLock() : router.push('/pin-setup' as never))}>
            <Ionicons name="lock-closed-outline" size={20} color={colors.primary} />
            <View style={styles.navTextWrap}>
              <Text style={styles.navLabel}>Kunci Aplikasi (PIN)</Text>
              <Text style={styles.navHint}>{appLockEnabled ? 'Aktif — ketuk untuk mematikan' : 'Minta PIN setiap buka aplikasi'}</Text>
            </View>
            <Ionicons name={appLockEnabled ? 'checkmark-circle' : 'chevron-forward'} size={18} color={appLockEnabled ? colors.primary : colors.textMuted} />
          </Pressable>
          {appLockEnabled ? (
            <>
              <Pressable style={styles.navRow} onPress={() => router.push('/pin-setup' as never)}>
                <Ionicons name="keypad-outline" size={20} color={colors.primary} />
                <View style={styles.navTextWrap}>
                  <Text style={styles.navLabel}>Ubah PIN</Text>
                  <Text style={styles.navHint}>Ganti PIN 4–6 digit</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </Pressable>
              <View style={styles.navRow}>
                <Ionicons name="finger-print-outline" size={20} color={colors.primary} />
                <View style={styles.navTextWrap}>
                  <Text style={styles.navLabel}>Buka dengan biometrik</Text>
                  <Text style={styles.navHint}>Sidik jari / wajah di layar kunci</Text>
                </View>
                <Switch
                  value={biometricEnabled}
                  onValueChange={toggleBiometric}
                  disabled={busy !== null}
                  trackColor={{ false: colors.border, true: colors.primary }}
                  thumbColor="#FFFFFF"
                />
              </View>
            </>
          ) : null}
        </View>

        <Text style={styles.section}>Zona Bahaya</Text>
        <View style={styles.card}>
          <Pressable style={styles.navRow} onPress={resetAll}>
            <Ionicons name="trash-outline" size={20} color={colors.expense} />
            <View style={styles.navTextWrap}>
              <Text style={[styles.navLabel, { color: colors.expense }]}>Reset Semua Data</Text>
              <Text style={styles.navHint}>Hapus seluruh isi aplikasi, kembali ke awal</Text>
            </View>
          </Pressable>
        </View>

        <Text style={styles.section}>Tentang</Text>
        <View style={styles.card}>
          <View style={styles.brandHeader}>
            <Image
              source={isDark ? WHITE_LOGO : GREEN_LOGO}
              style={styles.brandLogo}
              resizeMode="contain"
            />
          </View>
          <Text style={styles.hint}>
            Mamoo menyimpan semua data di HP ini (SQLite lokal) — tanpa server, tanpa akun, tanpa
            internet. Backup file JSON secara rutin supaya data aman kalau ganti HP. File backup
            tidak terenkripsi, jadi simpan di tempat pribadi.
          </Text>
          <View style={styles.aboutRow}>
            <Text style={styles.aboutLabel}>Versi aplikasi</Text>
            <Text style={styles.aboutValue}>{Constants.expoConfig?.version ?? '1.3.5'}</Text>
          </View>
          <Text style={styles.copyright}>© 2026 @Shinn-dev</Text>
        </View>
      </ScrollView>
    </GlassSceneTarget>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.sm, paddingTop: spacing.xs },
  section: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textMuted,
    marginTop: spacing.sm,
    marginBottom: 2,
  },
  card: {
    padding: spacing.lg,
    gap: spacing.md,
    ...surfaceCard(colors),
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    ...surfaceCard(colors),
  },
  profileName: { fontSize: 16, fontWeight: '700', color: colors.text },
  cardTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  hint: { fontSize: 12, color: colors.textMuted },
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  dayInput: {
    width: 80,
    backgroundColor: colors.background,
    borderRadius: radius.button,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
    textAlign: 'center',
  },
  dayInputError: { borderColor: colors.expense },
  dayHint: { fontSize: 13, color: colors.textMuted },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  navTextWrap: { flex: 1, gap: 1 },
  navLabel: { fontSize: 15, fontWeight: '600', color: colors.text },
  navHint: { fontSize: 12, color: colors.textMuted },
  themeRow: { flexDirection: 'row', gap: spacing.sm },
  themeOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    borderRadius: radius.button,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  themeOptionSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  themeLabel: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  themeLabelSelected: { color: colors.primary, fontWeight: '800' },
  aboutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  brandHeader: {
    alignItems: 'center',
    paddingVertical: spacing.xs,
  },
  brandLogo: {
    width: 140,
    height: 38,
  },
  aboutLabel: { fontSize: 13, color: colors.textMuted },
  aboutValue: { fontSize: 13, fontWeight: '700', color: colors.text },
  copyright: {
    fontSize: 12,
    color: colors.textMuted,
    textAlign: 'center',
    paddingTop: spacing.xs,
  },
});
