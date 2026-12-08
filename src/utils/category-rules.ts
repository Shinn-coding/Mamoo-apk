/**
 * Tebak kategori dari deskripsi transaksi (hasil impor PDF).
 * Hanya saran — pengguna tetap bisa mengubah kategori di detail transaksi.
 */
import type { Category, CategoryType } from '../db/types';

type Rule = { type: CategoryType; match: RegExp; category: string };

const RULES: Rule[] = [
  // Pengeluaran
  { type: 'expense', match: /warteg|warmindo|kantin|makan|bakso|sate|nasi|ayam|resto|restoran|cafe|kafe|kopi|coffee|food|martabak|boba|pizza|burger|donat|roti|minum|es\b/i, category: 'Makan' },
  { type: 'expense', match: /grab|gojek|ojek|taksi|taxi|bensin|pertalite|pertamax|parkir|\btol\b|krl|mrt|transjakarta|\bbus\b|travel|kereta/i, category: 'Transportasi' },
  { type: 'expense', match: /shopee|tokopedia|lazada|blibli|alfamart|indomaret|supermarket|minimarket|sembako|qris|\btoko\b|market|store|uniqlo/i, category: 'Belanja' },
  { type: 'expense', match: /mainps|playstation|steam|\bgame\b|bioskop|cinema|netflix|spotify|youtube|karaoke|hiburan/i, category: 'Hiburan' },
  { type: 'expense', match: /listrik|\bpln\b|\bpdam\b|\bair\b|internet|indihome|telkomsel|\btri\b|\bxl\b|\baxis\b|pulsa|kuota|bpjs|tagihan|wifi|langganan|iuran/i, category: 'Tagihan' },
  { type: 'expense', match: /apotek|apotik|farmasi|rumah sakit|klinik|dokter|\bobat\b|hospital/i, category: 'Kesehatan' },
  { type: 'expense', match: /sekolah|kuliah|kursus|course|\bbuku\b|udemy|pendidikan|\bspp\b/i, category: 'Pendidikan' },
  { type: 'expense', match: /hotel|penginapan|liburan|wisata|agoda|airbnb|pesawat|traveloka|tiket\.com|tiket/i, category: 'Pergi/Liburan' },

  // Pemasukan
  { type: 'income', match: /gaji|payroll|salary|upah/i, category: 'Gaji' },
  { type: 'income', match: /uang saku|jajan/i, category: 'Uang Saku' },
  { type: 'income', match: /bonus|\bthr\b|hadiah|reward|cashback/i, category: 'Bonus' },
];

export function guessCategoryName(note: string, type: CategoryType): string {
  const rule = RULES.find((candidate) => candidate.type === type && candidate.match.test(note));
  return rule?.category ?? 'Lainnya';
}

/** Id kategori terbaik; fallback ke "Lainnya" atau kategori pertama bertipe sama. */
export function resolveCategoryId(categories: Category[], note: string, type: CategoryType): number {
  const name = guessCategoryName(note, type).toLowerCase();
  const pool = categories.filter((category) => category.type === type);
  const exact = pool.find((category) => category.name.toLowerCase() === name);
  const fallback = exact ?? pool.find((category) => category.name === 'Lainnya') ?? pool[0];
  if (!fallback) throw new Error(`Kategori ${type} belum tersedia.`);
  return fallback.id;
}
