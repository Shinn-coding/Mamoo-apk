import { useEffect, useMemo, useState, type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { create } from 'zustand';

import { useTheme } from '@/theme/theme-provider';
import { radius, shadow, type ThemeColors } from '@/theme/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

export type DialogTone = 'default' | 'danger' | 'success';
export type DialogActionVariant = 'primary' | 'cancel' | 'destructive';

export type DialogSurfaceAction = {
  label: string;
  onPress: () => void;
  variant?: DialogActionVariant;
  disabled?: boolean;
  loading?: boolean;
};

type Props = {
  visible: boolean;
  title: string;
  description?: string;
  icon?: IconName;
  tone?: DialogTone;
  actions: DialogSurfaceAction[];
  onClose: () => void;
  cancelable?: boolean;
  busy?: boolean;
  children?: ReactNode;
};

/**
 * Dialog global Mamoo. Satu permukaan untuk semua alert dan konfirmasi:
 * backdrop #10271D 65%, kartu max 440, padding 32, tombol 44.
 */
export function DialogSurface({
  visible,
  title,
  description,
  icon = 'help-circle-outline',
  tone = 'default',
  actions,
  onClose,
  cancelable = true,
  busy = false,
  children,
}: Props) {
  const { colors, isDark } = useTheme();
  const palette = useMemo(() => dialogPalette(colors, isDark), [colors, isDark]);
  const styles = useMemo(() => createStyles(palette), [palette]);

  const close = () => {
    if (!busy && cancelable) onClose();
  };

  const stackActions = actions.length > 2;
  const cancelActions = actions.filter((action) => action.variant === 'cancel');
  const orderedActions = stackActions
    ? [...actions.filter((action) => action.variant !== 'cancel'), ...cancelActions]
    : [...cancelActions, ...actions.filter((action) => action.variant !== 'cancel')];

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={close}
    >
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={close}
          accessibilityRole="button"
          accessibilityLabel="Tutup dialog"
        />
        <View style={styles.card} accessibilityViewIsModal>
          <ScrollView
            key={`${title}\u0000${description ?? ''}`}
            bounces={false}
            showsVerticalScrollIndicator={false}
            style={styles.contentScroll}
            contentContainerStyle={styles.content}
          >
            <View
              style={[
                styles.iconCircle,
                tone === 'danger' && styles.dangerIconCircle,
                tone === 'success' && styles.successIconCircle,
              ]}
            >
              <Ionicons name={icon} size={24} color={tone === 'danger' ? palette.danger : palette.accent} />
            </View>
            <Text style={styles.title}>{title}</Text>
            {description ? <Text style={styles.description}>{description}</Text> : null}
            {children}
          </ScrollView>

          <View style={stackActions ? styles.actionsColumn : styles.actionsRow}>
            {orderedActions.map((action, index) => {
              const variant = action.variant ?? 'primary';
              return (
                <Pressable
                  key={`${action.label}-${index}`}
                  style={[
                    styles.button,
                    variant === 'cancel' && styles.cancelButton,
                    variant === 'primary' && styles.primaryButton,
                    variant === 'destructive' && styles.destructiveButton,
                    stackActions && styles.stackedButton,
                    (busy || action.disabled) && styles.disabled,
                  ]}
                  onPress={action.onPress}
                  disabled={busy || action.disabled}
                  accessibilityRole="button"
                >
                  {action.loading ? (
                    <ActivityIndicator
                      color={
                        variant === 'cancel'
                          ? palette.text
                          : variant === 'destructive'
                            ? palette.onDestructive
                            : palette.onButton
                      }
                    />
                  ) : (
                    <Text
                      style={[
                        styles.buttonText,
                        variant === 'cancel'
                          ? styles.cancelText
                          : variant === 'destructive'
                            ? styles.onDestructiveText
                            : styles.onButtonText,
                      ]}
                      numberOfLines={1}
                    >
                      {action.label}
                    </Text>
                  )}
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
}

export type AlertButtonLike = {
  text?: string;
  onPress?: () => void;
  style?: 'default' | 'cancel' | 'destructive';
};

type AlertOptionsLike = {
  cancelable?: boolean;
  onDismiss?: () => void;
};

type DialogRequest = {
  title: string;
  message?: string;
  icon: IconName;
  tone: DialogTone;
  actions: AlertButtonLike[];
  cancelable: boolean;
  onDismiss?: () => void;
};

type DialogStore = {
  current: DialogRequest | null;
  queue: DialogRequest[];
  push: (request: DialogRequest) => void;
  close: (notifyDismiss: boolean) => void;
};

const useDialogStore = create<DialogStore>((set, get) => ({
  current: null,
  queue: [],
  push: (request) => {
    if (get().current) {
      set({ queue: [...get().queue, request] });
    } else {
      set({ current: request });
    }
  },
  close: (notifyDismiss) => {
    const state = get();
    if (!state.current) return;
    if (notifyDismiss) state.current.onDismiss?.();
    const [next, ...rest] = state.queue;
    set({ current: next ?? null, queue: rest });
  },
}));

/**
 * Pengganti Alert.alert yang memakai dialog bertema Mamoo.
 * Signature-nya sama supaya seluruh pemanggilan lama bisa dimigrasikan
 * tanpa mengubah alur tombol.
 */
export function showAlert(
  title: string,
  message?: string,
  buttons?: AlertButtonLike[],
  options?: AlertOptionsLike,
): void {
  const actions = buttons?.length ? buttons : [{ text: 'Mengerti' }];
  const destructive = actions.some((button) => button.style === 'destructive');
  const normalizedTitle = title.toLowerCase();
  const isSuccess = /berhasil|dihapus|tersimpan|disalin|dibuat|selesai/.test(normalizedTitle);
  const isFailure = /gagal|error|tidak bisa|tidak ditemukan|tidak cukup|salah|habis/.test(
    normalizedTitle,
  );

  const tone: DialogTone = destructive || isFailure ? 'danger' : isSuccess ? 'success' : 'default';
  const icon: IconName = tone === 'danger'
    ? 'alert-circle-outline'
    : tone === 'success'
      ? 'checkmark-circle-outline'
      : 'help-circle-outline';

  useDialogStore.getState().push({
    title,
    message,
    icon,
    tone,
    actions,
    cancelable: options?.cancelable ?? true,
    onDismiss: options?.onDismiss,
  });
}

/** Host global; dipasang sekali di root layout. */
export function DialogHost() {
  const current = useDialogStore((state) => state.current);
  // Simpan isi terakhir supaya saat Modal menutup tidak sempat tampil
  // sebagai kartu kosong. Saat alert baru masuk, current langsung dipakai.
  const [lastRequest, setLastRequest] = useState<DialogRequest | null>(current);

  useEffect(() => {
    if (current) setLastRequest(current);
  }, [current]);

  const request = current ?? lastRequest;

  const actions = useMemo<DialogSurfaceAction[]>(() => {
    if (!request) return [];
    return request.actions.map((button) => ({
      label: button.text ?? 'OK',
      variant: button.style === 'destructive'
        ? 'destructive'
        : button.style === 'cancel'
          ? 'cancel'
          : 'primary',
      onPress: () => {
        const store = useDialogStore.getState();
        // Cegah tap kedua sebelum React sempat menutup modal menjalankan
        // aksi (dan callback) yang sama dua kali.
        if (!current || store.current !== current) return;
        store.close(false);
        if (button.onPress) {
          // Beri kesempatan modal lama menutup sebelum callback membuka
          // dialog atau navigasi berikutnya.
          setTimeout(button.onPress, 0);
        }
      },
    }));
  }, [current, request]);

  return (
    <DialogSurface
      visible={!!current}
      title={request?.title ?? ''}
      description={request?.message}
      icon={request?.icon}
      tone={request?.tone}
      actions={actions}
      cancelable={request?.cancelable ?? false}
      onClose={() => useDialogStore.getState().close(true)}
    />
  );
}

type DialogPalette = {
  surface: string;
  title: string;
  text: string;
  muted: string;
  accent: string;
  accentSoft: string;
  danger: string;
  dangerSoft: string;
  successSoft: string;
  border: string;
  primary: string;
  onButton: string;
  destructive: string;
  onDestructive: string;
};

function dialogPalette(colors: ThemeColors, isDark: boolean): DialogPalette {
  if (isDark) {
    return {
      surface: colors.surface,
      title: colors.text,
      text: colors.text,
      muted: colors.textMuted,
      accent: colors.primary,
      accentSoft: colors.primaryLight,
      danger: colors.expense,
      dangerSoft: colors.dangerSoft,
      successSoft: colors.primaryLight,
      border: colors.border,
      primary: colors.primary,
      // Di tema gelap, teks putih di atas mint kontrasnya terlalu rendah.
      onButton: '#052018',
      destructive: '#B42318',
      onDestructive: '#FFFFFF',
    };
  }

  return {
    surface: '#FFFFFF',
    title: '#18251E',
    text: '#18251E',
    muted: '#526158',
    accent: '#176B43',
    accentSoft: '#E7F5EB',
    danger: '#D92D20',
    dangerSoft: '#FDECEC',
    successSoft: '#E7F5EB',
    border: '#C8D3CB',
    primary: '#176B43',
    onButton: '#FFFFFF',
    destructive: '#D92D20',
    onDestructive: '#FFFFFF',
  };
}

const createStyles = (palette: DialogPalette) => StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(16, 39, 29, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '88%',
    padding: 32,
    borderRadius: 24,
    backgroundColor: palette.surface,
    gap: 12,
    ...shadow.card,
  },
  contentScroll: { flexGrow: 0, flexShrink: 1 },
  content: { gap: 12 },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.accentSoft,
  },
  dangerIconCircle: { backgroundColor: palette.dangerSoft },
  successIconCircle: { backgroundColor: palette.successSoft },
  title: { fontSize: 20, fontWeight: '800', color: palette.title },
  description: { fontSize: 14, lineHeight: 21, color: palette.muted },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 8,
  },
  actionsColumn: { gap: 8, marginTop: 8 },
  button: {
    height: 44,
    minWidth: 92,
    paddingHorizontal: 18,
    borderRadius: radius.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stackedButton: { width: '100%' },
  cancelButton: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: palette.border,
  },
  primaryButton: { backgroundColor: palette.primary },
  destructiveButton: { backgroundColor: palette.destructive },
  buttonText: { fontSize: 14, fontWeight: '700' },
  cancelText: { color: palette.title },
  onButtonText: { color: palette.onButton },
  onDestructiveText: { color: palette.onDestructive },
  disabled: { opacity: 0.5 },
});
