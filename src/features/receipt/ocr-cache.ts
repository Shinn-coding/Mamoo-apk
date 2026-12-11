/**
 * Cache sementara untuk gambar yang sudah dinormalisasi sebelum OCR.
 * File asli dari galeri/share tidak pernah disentuh di sini.
 */
import { Directory, File, Paths } from 'expo-file-system';

const CACHE_DIR = 'mamoo-ocr';
const active = new Set<string>();

function cacheDirectory(): Directory {
  return new Directory(Paths.cache, CACHE_DIR);
}

/** Salin hasil normalisasi ke folder khusus agar mudah dibersihkan. */
export async function createOcrCacheCopy(sourceUri: string): Promise<string> {
  const directory = cacheDirectory();
  if (!directory.exists) {
    directory.create({ intermediates: true, idempotent: true });
  }

  const name = `ocr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const target = new File(directory, name);
  await new File(sourceUri).copy(target);

  // File hasil ImageManipulator tidak diperlukan lagi setelah disalin.
  try {
    const source = new File(sourceUri);
    if (source.exists) source.delete();
  } catch {
    // Abaikan; target sudah aman.
  }

  active.add(target.uri);
  return target.uri;
}

/** Hapus satu file cache OCR. Dipanggil setelah ML Kit selesai membaca. */
export async function deleteOcrCacheFile(uri: string): Promise<void> {
  active.delete(uri);
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Cache bisa sudah dihapus sistem; tidak perlu menggagalkan OCR.
  }
}

/**
 * Bersihkan sisa cache OCR. File yang masih dipakai proses OCR aktif
 * dilewati supaya ML Kit tidak kehilangan file di tengah jalan.
 */
export async function cleanupOcrCache(): Promise<void> {
  try {
    const directory = cacheDirectory();
    if (!directory.exists) return;
    for (const entry of directory.list()) {
      if (active.has(entry.uri)) continue;
      try {
        entry.delete();
      } catch {
        // Lanjutkan file lain.
      }
    }
  } catch {
    // Cache tidak tersedia / sudah dibersihkan sistem.
  }
}
