/**
 * OCR resi on-device (Google ML Kit, model Latin).
 * Tidak ada gambar yang keluar dari HP.
 */
import { File } from 'expo-file-system';
import TextRecognition, {
  TextRecognitionScript,
} from '@react-native-ml-kit/text-recognition';

/**
 * expo-share-intent mengembalikan path cache tanpa skema (`/data/...`).
 * ML Kit butuh URI yang jelas; tanpa `file://` pembacaan file gagal.
 */
export function normalizeFileUri(value: string): string {
  const uri = value.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(uri)) return uri;
  if (uri.startsWith('/')) return `file://${uri}`;
  return `file:///${uri.replace(/^\.?\//, '')}`;
}

function imagePreflight(uri: string): void {
  if (uri.startsWith('content://')) return;
  const file = new File(uri);
  if (!file.exists) {
    throw new Error(`File resi tidak ditemukan di HP: ${uri}`);
  }
  if (file.size === 0) {
    throw new Error('File resi kosong (0 byte). Coba bagikan ulang gambarnya.');
  }
}

export async function recognizeReceiptText(imageUri: string): Promise<string> {
  const uri = normalizeFileUri(imageUri);
  imagePreflight(uri);

  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      TextRecognition.recognize(uri, TextRecognitionScript.LATIN),
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(
          () => reject(new Error('OCR terlalu lama (45 detik). Coba gambar yang lebih kecil.')),
          45_000,
        );
      }),
    ]);
    const text = result.text?.trim();
    if (!text) {
      throw new Error('OCR tidak menemukan teks di gambar. Pastikan gambar tajam dan terang.');
    }
    return text;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`OCR gagal: ${detail}`);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}
