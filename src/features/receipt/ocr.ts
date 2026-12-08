/**
 * OCR resi on-device (Google ML Kit, model Latin sudah dibundel).
 * Tidak ada gambar yang keluar dari HP.
 */
import TextRecognition from '@react-native-ml-kit/text-recognition';

export async function recognizeReceiptText(imageUri: string): Promise<string> {
  const result = await TextRecognition.recognize(imageUri);
  return result.text ?? '';
}
