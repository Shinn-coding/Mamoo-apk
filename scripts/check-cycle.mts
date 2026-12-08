/**
 * Regression check untuk navigasi siklus anggaran.
 * Jalankan: node scripts/check-cycle.mts
 */
import assert from 'node:assert/strict';

import { cycleKey, getCycleRange, shiftCycle } from '../src/utils/date.ts';

const eq = (actual: unknown, expected: unknown, label: string) => {
  assert.deepEqual(actual, expected, `${label}: ${String(actual)} !== ${String(expected)}`);
};

// Siklus berjalan (Desember 2026)
const dec = getCycleRange('2026-12-08', 1);
eq(dec.start, '2026-12-01', 'Des start');
eq(dec.end, '2026-12-31', 'Des end');
eq(dec.daysTotal, 31, 'Des total');

// Geser ke November (30 hari) lalu balik lagi
const nov = getCycleRange(shiftCycle('2026-12-01', -1, 1), 1);
eq(nov.start, '2026-11-01', 'Nov start');
eq(nov.end, '2026-11-30', 'Nov end');
eq(nov.daysTotal, 30, 'Nov total');
eq(shiftCycle('2026-11-01', 1, 1), '2026-12-01', 'balik ke Des');

// Februari kabisat (2028) — siklus mulai tanggal 28
const feb28 = getCycleRange('2028-02-28', 28);
eq(feb28.end, '2028-03-27', 'Feb 2028 end');
eq(feb28.daysTotal, 29, 'Feb 2028 total');

// Februari non-kabisat (2027)
const feb27 = getCycleRange('2027-02-28', 28);
eq(feb27.end, '2027-03-27', 'Feb 2027 end');
eq(feb27.daysTotal, 28, 'Feb 2027 total');

// Lintas tahun
eq(shiftCycle('2026-12-25', 1, 25), '2027-01-25', 'Des 2026 -> Jan 2027');

// cycleKey untuk re-anchor
eq(cycleKey('2026-12-08', 25), '2026-11', 'sebelum tanggal mulai');
eq(cycleKey('2026-12-25', 25), '2026-12', 'tepat tanggal mulai');

console.log('OK check-cycle: semua asersi lulus');
