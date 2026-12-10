/**
 * OCR resi on-device (Google ML Kit, model Latin).
 * Tidak ada gambar yang keluar dari HP.
 *
 * Gambar dinormalisasi dulu ke JPEG di cache supaya ML Kit menerima file
 * yang valid dan ukurannya aman, termasuk gambar dari share intent.
 */
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { recognizeText } from '@infinitered/react-native-mlkit-text-recognition';

const OCR_TIMEOUT_MS = 45_000;
const MAX_IMAGE_WIDTH = 2000;
const MAX_IMAGE_HEIGHT = 3000;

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

/**
 * Decode + resize + re-encode ke JPEG. Ini menghindari gambar HEIC/PNG besar
 * atau URI content:// yang tidak bisa dibaca langsung oleh native ML Kit.
 */
async function prepareImage(uri: string): Promise<string> {
  try {
    const context = ImageManipulator.manipulate(uri, {
      maxWidth: MAX_IMAGE_WIDTH,
      maxHeight: MAX_IMAGE_HEIGHT,
    });
    const image = await context.renderAsync();
    const result = await image.saveAsync({
      compress: 0.9,
      format: SaveFormat.JPEG,
    });
    return result.uri;
  } catch {
    // Kalau manipulasi gagal (misalnya gambar sudah kecil), OCR masih bisa
    // mencoba URI asli. Error yang sebenarnya akan muncul dari ML Kit.
    return uri;
  }
}

export async function recognizeReceiptText(imageUri: string): Promise<string> {
  const uri = normalizeFileUri(imageUri);
  imagePreflight(uri);

  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      (async () => {
        const preparedUri = await prepareImage(uri);
        imagePreflight(preparedUri);
        return recognizeText(preparedUri);
      })(),
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(
          () => reject(new Error('OCR terlalu lama (45 detik). Coba gambar yang lebih kecil.')),
          OCR_TIMEOUT_MS,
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
