import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import type { ColumnMapping, ColumnRole, ParsedTable } from '@/features/import';
import { missingRoles } from '@/features/import';
import { useTheme, useThemedStyles } from '@/theme/theme-provider';
import { radius, spacing, surfaceCard, type ThemeColors } from '@/theme/theme';

const ROLES: Array<{ role: ColumnRole; label: string; required?: boolean }> = [
  { role: 'date', label: 'Tanggal', required: true },
  { role: 'description', label: 'Keterangan', required: true },
  { role: 'amount', label: 'Nominal' },
  { role: 'debit', label: 'Debit (keluar)' },
  { role: 'credit', label: 'Kredit (masuk)' },
  { role: 'type', label: 'Tipe transaksi' },
];

type Props = {
  table: ParsedTable;
  mapping: ColumnMapping;
  onChange: (mapping: ColumnMapping) => void;
  onApply: () => void;
  applying?: boolean;
};

export function ColumnMappingCard({ table, mapping, onChange, onApply, applying }: Props) {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const missing = missingRoles(mapping);

  const select = (role: ColumnRole, index?: number) => {
    const next: ColumnMapping = { ...mapping };
    if (index === undefined) {
      delete next[role];
    } else {
      for (const key of Object.keys(next) as ColumnRole[]) {
        if (next[key] === index) delete next[key];
      }
      next[role] = index;
    }
    onChange(next);
  };

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.headerIcon}>
          <Ionicons name="git-branch-outline" size={18} color={colors.primaryDark} />
        </View>
        <View style={styles.headerText}>
          <Text style={styles.title}>Atur kolom file</Text>
          <Text style={styles.hint}>
            Pilih kolom yang sesuai dengan tanggal, keterangan, dan nominal. Peta disimpan untuk
            file dengan header yang sama supaya impor berikutnya otomatis.
          </Text>
        </View>
      </View>

      {ROLES.map(({ role, label, required }) => {
        const selected = mapping[role];
        const optional = role === 'debit' || role === 'credit' || role === 'type';
        return (
          <View key={role} style={styles.role}>
            <View style={styles.roleLabelRow}>
              <Text style={styles.roleLabel}>{label}</Text>
              {required ? <Text style={styles.required}>wajib</Text> : null}
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.chips}>
                {optional ? (
                  <Pressable
                    onPress={() => select(role)}
                    style={[styles.chip, selected === undefined && styles.chipActive]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        selected === undefined && styles.chipTextActive,
                      ]}
                    >
                      Tidak ada
                    </Text>
                  </Pressable>
                ) : null}
                {table.headers.map((header, index) => {
                  const active = selected === index;
                  return (
                    <Pressable
                      key={`${role}-${index}`}
                      onPress={() => select(role, active ? undefined : index)}
                      style={[styles.chip, active && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {header}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          </View>
        );
      })}

      {roleHint(missing) ? <Text style={styles.missing}>{roleHint(missing)}</Text> : null}

      <Pressable
        onPress={onApply}
        disabled={missing.length > 0 || applying}
        style={[
          styles.applyButton,
          (missing.length > 0 || applying) && styles.disabled,
        ]}
      >
        {applying ? (
          <ActivityIndicator color={colors.onPrimary} />
        ) : (
          <>
            <Ionicons name="checkmark" size={18} color={colors.onPrimary} />
            <Text style={styles.applyText}>Terapkan peta kolom</Text>
          </>
        )}
      </Pressable>
    </View>
  );
}

function roleHint(missing: ColumnRole[]): string | null {
  if (!missing.length) return null;
  const labels: Record<string, string> = {
    date: 'Tanggal',
    description: 'Keterangan',
    amount: 'Nominal (atau Debit/Kredit)',
  };
  return `Lengkapi: ${missing.map((role) => labels[role] ?? role).join(', ')}.`;
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: { padding: spacing.lg, gap: spacing.md, ...surfaceCard(colors) },
    headerRow: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
    headerIcon: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primaryLight,
    },
    headerText: { flex: 1, gap: 4 },
    title: { fontSize: 15, fontWeight: '700', color: colors.text },
    hint: { fontSize: 12, lineHeight: 18, color: colors.textMuted },
    role: { gap: 6 },
    roleLabelRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    roleLabel: { fontSize: 12, fontWeight: '700', color: colors.text },
    required: { fontSize: 10, fontWeight: '700', color: colors.primaryDark },
    chips: { flexDirection: 'row', gap: 6 },
    chip: {
      paddingHorizontal: 10,
      paddingVertical: 7,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    chipActive: { backgroundColor: colors.primaryLight, borderColor: colors.primary },
    chipText: { fontSize: 12, color: colors.textMuted },
    chipTextActive: { color: colors.primaryDark, fontWeight: '700' },
    missing: { fontSize: 12, color: colors.expense },
    applyButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      height: 44,
      borderRadius: radius.button,
      backgroundColor: colors.primary,
    },
    applyText: { fontSize: 14, fontWeight: '700', color: colors.onPrimary },
    disabled: { opacity: 0.55 },
  });
