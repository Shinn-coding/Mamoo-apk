import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

type Props = {
  visible: boolean;
  title: string;
  description?: string;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  confirmDisabled?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  children?: ReactNode;
};

/**
 * Dialog konfirmasi putih di tengah layar. Mengikuti spesifikasi visual Mamoo:
 * backdrop #10271D 65%, radius 24, padding 32, tombol 44.
 */
export function ConfirmDialog({
  visible,
  title,
  description,
  icon = 'help-circle-outline',
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive,
  busy,
  confirmDisabled,
  onCancel,
  onConfirm,
  children,
}: Props) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onCancel}
    >
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={busy ? undefined : onCancel}
          accessibilityRole="button"
          accessibilityLabel="Tutup dialog"
        />
        <View style={styles.card} accessibilityViewIsModal>
          <View style={[styles.iconCircle, destructive && styles.destructiveIconCircle]}>
            <Ionicons name={icon} size={24} color={destructive ? '#D92D20' : '#176B43'} />
          </View>
          <Text style={styles.title}>{title}</Text>
          {description ? <Text style={styles.description}>{description}</Text> : null}
          {children}
          <View style={styles.buttonRow}>
            <Pressable
              style={[styles.button, styles.cancelButton]}
              onPress={onCancel}
              disabled={busy}
              accessibilityRole="button"
            >
              <Text style={styles.cancelText}>{cancelLabel}</Text>
            </Pressable>
            <Pressable
              style={[
                styles.button,
                destructive ? styles.destructiveButton : styles.confirmButton,
                (busy || confirmDisabled) && styles.disabled,
              ]}
              onPress={onConfirm}
              disabled={busy || confirmDisabled}
              accessibilityRole="button"
            >
              {busy ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.confirmText}>{confirmLabel}</Text>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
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
    padding: 32,
    borderRadius: 24,
    backgroundColor: '#FFFFFF',
    gap: 12,
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E7F5EB',
  },
  destructiveIconCircle: { backgroundColor: '#FDECEC' },
  title: { fontSize: 20, fontWeight: '800', color: '#18251E' },
  description: { fontSize: 14, lineHeight: 21, color: '#526158' },
  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 8,
  },
  button: {
    height: 44,
    minWidth: 92,
    paddingHorizontal: 18,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButton: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#C8D3CB',
  },
  cancelText: { fontSize: 14, fontWeight: '700', color: '#18251E' },
  confirmButton: { backgroundColor: '#176B43' },
  destructiveButton: { backgroundColor: '#D92D20' },
  confirmText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  disabled: { opacity: 0.5 },
});
