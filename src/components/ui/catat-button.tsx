import { useCallback, useEffect, useState } from 'react';
import {
  BackHandler,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { useTabBarClearance } from '@/components/ui/glass-tab-bar';
import { useThemedStyles } from '@/theme/theme-provider';
import { radius, shadow, spacing, type ThemeColors } from '@/theme/theme';

const MINT = '#2DCEA0';
const INK = '#10271D';

type Option = {
  type: 'expense' | 'income';
  label: string;
  icon: 'arrow-up-outline' | 'arrow-down-outline';
  color: string;
  soft: string;
};

const OPTIONS: Option[] = [
  {
    type: 'expense',
    label: 'Pengeluaran',
    icon: 'arrow-up-outline',
    color: '#E5484D',
    soft: '#FDECEC',
  },
  {
    type: 'income',
    label: 'Pemasukan',
    icon: 'arrow-down-outline',
    color: '#176B43',
    soft: '#E7F5EB',
  },
];

/** Pill "Catat" dengan menu Pengeluaran/Pemasukan. */
export function CatatButton() {
  const router = useRouter();
  const styles = useThemedStyles(createStyles);
  const clearance = useTabBarClearance();
  const [open, setOpen] = useState(false);

  const expenseProgress = useSharedValue(0);
  const incomeProgress = useSharedValue(0);
  const scrimProgress = useSharedValue(0);

  useEffect(() => {
    if (open) {
      scrimProgress.value = withTiming(1, { duration: 160 });
      expenseProgress.value = withDelay(40, withSpring(1, { damping: 16, stiffness: 220 }));
      incomeProgress.value = withSpring(1, { damping: 16, stiffness: 220 });
    } else {
      scrimProgress.value = withTiming(0, { duration: 120 });
      expenseProgress.value = withTiming(0, { duration: 110 });
      incomeProgress.value = withTiming(0, { duration: 110 });
    }
  }, [open, expenseProgress, incomeProgress, scrimProgress]);

  useEffect(() => {
    if (!open) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setOpen(false);
      return true;
    });
    return () => subscription.remove();
  }, [open]);

  useFocusEffect(
    useCallback(() => {
      setOpen(false);
    }, []),
  );

  const scrimStyle = useAnimatedStyle(() => ({ opacity: scrimProgress.value }));
  const expenseStyle = useAnimatedStyle(() => ({
    opacity: expenseProgress.value,
    transform: [{ translateY: (1 - expenseProgress.value) * 14 }],
  }));
  const incomeStyle = useAnimatedStyle(() => ({
    opacity: incomeProgress.value,
    transform: [{ translateY: (1 - incomeProgress.value) * 14 }],
  }));

  const openForm = (type: 'expense' | 'income') => {
    setOpen(false);
    router.push({ pathname: '/transaction/new', params: { type } });
  };

  return (
    <>
      <Animated.View
        pointerEvents={open ? 'auto' : 'none'}
        style={[styles.scrim, scrimStyle]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => setOpen(false)}
          accessibilityRole="button"
          accessibilityLabel="Tutup menu catat"
        />
      </Animated.View>

      <View
        style={[
          styles.container,
          // clearance sudah menyisakan 12 dp di atas tab bar; tambah 4 dp
          // supaya jarak totalnya 16 dp.
          { bottom: clearance - spacing.md + spacing.lg },
        ]}
      >
        <View style={styles.menu}>
          <Animated.View
            pointerEvents={open ? 'auto' : 'none'}
            style={[styles.optionWrap, expenseStyle]}
          >
            <Pressable
              style={[styles.option, shadow.card]}
              onPress={() => openForm(OPTIONS[0].type)}
              accessibilityRole="button"
              accessibilityLabel="Catat pengeluaran"
            >
              <View style={[styles.optionIcon, { backgroundColor: OPTIONS[0].soft }]}>
                <Ionicons name={OPTIONS[0].icon} size={16} color={OPTIONS[0].color} />
              </View>
              <Text style={styles.optionText}>{OPTIONS[0].label}</Text>
            </Pressable>
          </Animated.View>

          <Animated.View
            pointerEvents={open ? 'auto' : 'none'}
            style={[styles.optionWrap, incomeStyle]}
          >
            <Pressable
              style={[styles.option, shadow.card]}
              onPress={() => openForm(OPTIONS[1].type)}
              accessibilityRole="button"
              accessibilityLabel="Catat pemasukan"
            >
              <View style={[styles.optionIcon, { backgroundColor: OPTIONS[1].soft }]}>
                <Ionicons name={OPTIONS[1].icon} size={16} color={OPTIONS[1].color} />
              </View>
              <Text style={styles.optionText}>{OPTIONS[1].label}</Text>
            </Pressable>
          </Animated.View>
        </View>

        <Pressable
          style={({ pressed }) => [
            styles.main,
            shadow.floating,
            pressed && styles.pressed,
          ]}
          onPress={() => setOpen((current) => !current)}
          accessibilityRole="button"
          accessibilityLabel={open ? 'Tutup menu catat transaksi' : 'Catat transaksi'}
          accessibilityState={{ expanded: open }}
        >
          <Ionicons name={open ? 'close' : 'add'} size={20} color={INK} />
          <Text style={styles.mainText}>{open ? 'Tutup' : 'Catat'}</Text>
        </Pressable>
      </View>
    </>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    scrim: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: 'rgba(16, 39, 29, 0.18)',
      zIndex: 20,
    },
    container: {
      position: 'absolute',
      right: spacing.lg,
      alignItems: 'flex-end',
      gap: spacing.sm,
      zIndex: 30,
    },
    menu: { alignItems: 'flex-end', gap: spacing.sm },
    optionWrap: { alignItems: 'flex-end' },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      height: 44,
      paddingHorizontal: spacing.lg,
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    optionIcon: {
      width: 24,
      height: 24,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    optionText: { fontSize: 14, fontWeight: '700', color: colors.text },
    main: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      height: 48,
      paddingHorizontal: spacing.lg,
      borderRadius: radius.pill,
      backgroundColor: MINT,
    },
    mainText: { fontSize: 15, fontWeight: '800', color: INK },
    pressed: { opacity: 0.9, transform: [{ scale: 0.98 }] },
  });
