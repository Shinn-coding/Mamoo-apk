/**
 * Parser teks OCR resi → isian form transaksi.
 * Heuristik longgar supaya tetap berguna untuk berbagai aplikasi bank/e-wallet;
 * pengguna tetap memeriksa dan bisa mengubah semua isian sebelum menyimpan.
 */
import { parseAmount as parseCurrency } from '../import/util';

export type ParsedReceipt = {
  amount: number | null;
  /** "YYYY-MM-DD" */
  date: string | null;
  note: string | null;
  type: 'expense' | 'income';
  source: string | null;
};

export type ReceiptContext = {
  /** Nama pemilik HP, dipakai untuk mengenali sisi penerima/pengirim. */
  profileName?: string | null;
  /** Nama dompet default, dipakai sebagai petunjuk bank milik pengguna. */
  walletName?: string | null;
  /** Nama file share, misalnya "SeaBank_Receipt..." — petunjuk bank penerbit. */
  fileName?: string | null;
};

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  mei: 5,
  jun: 6,
  jul: 7,
  agu: 8,
  ags: 8,
  sep: 9,
  okt: 10,
  nov: 11,
  des: 12,
};

const MONTH_PATTERN =
  '(jan(?:uari)?|feb(?:ruari)?|mar(?:et)?|apr(?:il)?|mei|jun(?:i)?|jul(?:i)?|agu(?:stus)?|ags|sep(?:tember)?|okt(?:ober)?|nov(?:ember)?|des(?:ember)?)';

const SOURCES: [RegExp, string][] = [
  [/seabank/i, 'SeaBank'],
  [/gopay|gojek/i, 'GoPay'],
  [/\bdana\b/i, 'DANA'],
  [/\bovo\b/i, 'OVO'],
  [/shopeepay|shopee/i, 'ShopeePay'],
  [/linkaja/i, 'LinkAja'],
  [/jenius/i, 'Jenius'],
  [/\bblu\b|blubybcadigital/i, 'blu'],
  [/\bbca\b/i, 'BCA'],
  [/\bbri\b/i, 'BRI'],
  [/\bbni\b/i, 'BNI'],
  [/\bmandiri\b/i, 'Mandiri'],
  [/\bbsi\b/i, 'BSI'],
  [/\bjago\b/i, 'Jago'],
];

const PAYEE_PATTERN =
  /^(ke|kepada|penerima|nama penerima|tujuan|merchant|nama merchant|dibayarkan ke)\b\s*[:.\-]?\s*(.*)$/i;
const PAYER_PATTERN =
  /^(dari|pengirim|nama pengirim|sumber|dari rekening)\b\s*[:.\-]?\s*(.*)$/i;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function toIso(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Cari bank pertama yang muncul, bukan urutan daftar SOURCES. */
function findSource(value: string): string | null {
  let best: { index: number; name: string } | null = null;
  for (const [pattern, name] of SOURCES) {
    const match = pattern.exec(value);
    if (match && (!best || match.index < best.index)) {
      best = { index: match.index, name };
    }
  }
  return best?.name ?? null;
}

function detectSource(value: string | null | undefined): string | null {
  return value ? findSource(value) : null;
}

function parseAmount(line: string): number | null {
  const match = /(\d[\d.,]*)/.exec(line);
  if (!match) return null;
  const value = parseCurrency(match[1]);
  return value > 0 ? value : null;
}

function findAmount(lines: string[]): number | null {
  for (const keyword of ['jumlah', 'total', 'nominal', 'amount', 'dibayar']) {
    for (const line of lines) {
      if (line.toLowerCase().includes(keyword)) {
        const value = parseAmount(line);
        if (value) return value;
      }
    }
  }
  for (const line of lines) {
    if (/rp\.?\s*\d/i.test(line)) {
      const value = parseAmount(line);
      if (value) return value;
    }
  }
  return null;
}

function parseDate(text: string): string | null {
  const textual = new RegExp(`(\\d{1,2})\\s+${MONTH_PATTERN}\\.?,?\\s+(\\d{4}|\\d{2})`, 'i').exec(text);
  if (textual) {
    const month = MONTHS[textual[2].toLowerCase().slice(0, 3)] ?? 0;
    let year = Number(textual[3]);
    if (year < 100) year += 2000;
    const iso = toIso(year, month, Number(textual[1]));
    if (iso) return iso;
  }

  const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) {
    const value = toIso(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    if (value) return value;
  }

  const numeric = /(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(text);
  if (numeric) {
    let day = Number(numeric[1]);
    let month = Number(numeric[2]);
    // 12/25/2026 (US) atau 25/12/2026 (ID) — pilih yang masuk akal.
    if (month > 12 && day <= 12) [day, month] = [month, day];
    const value = toIso(Number(numeric[3]), month, day);
    if (value) return value;
  }

  return null;
}

function cleanMerchant(value: string): string | null {
  let text = value.replace(/^[:.\-\s]+/, '').replace(/\s+/g, ' ').trim();
  // "Toko Contoh, Kota" → buang potongan alamat setelah koma.
  text = text.replace(/,\s*[A-Za-z]$/, '');
  text = text.replace(/[.,;:\-]+$/, '').trim();
  if (!text || /^(rp|idr)\b/i.test(text) || text.length < 3) return null;
  return text.slice(0, 80);
}

type Party = { name: string | null; bank: string | null };

function isBarePartyLabel(line: string): boolean {
  return [PAYER_PATTERN, PAYEE_PATTERN].some((pattern) => {
    const match = pattern.exec(line);
    return Boolean(match && !match[2]?.trim());
  });
}

/** Ambil nama + bank dari blok label `Dari`/`Ke` beserta 3 baris setelahnya. */
function findParty(lines: string[], pattern: RegExp): Party | null {
  for (let index = 0; index < lines.length; index += 1) {
    const match = pattern.exec(lines[index]);
    if (!match) continue;

    const block: string[] = [];
    for (let offset = 0; offset < 4 && index + offset < lines.length; offset += 1) {
      const line = lines[index + offset];
      if (offset > 0 && isBarePartyLabel(line)) break;
      block.push(line);
    }

    let value = match[2]?.trim() ?? '';
    if (value.length < 3) {
      const next = lines[index + 1] ?? '';
      if (!isBarePartyLabel(next)) value = next;
    }

    const name = cleanMerchant(value);
    const bank = findSource(block.join(' '));
    if (name || bank) return { name, bank };
  }
  return null;
}

function findMerchant(lines: string[], type: 'expense' | 'income'): string | null {
  const patterns = type === 'income' ? [PAYER_PATTERN, PAYEE_PATTERN] : [PAYEE_PATTERN, PAYER_PATTERN];
  for (const pattern of patterns) {
    const party = findParty(lines, pattern);
    if (party?.name) return party.name;
  }
  return null;
}

function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function namesMatch(left: string, right: string): boolean {
  const a = normalizeName(left);
  const b = normalizeName(right);
  if (!a || !b) return false;
  if (a === b) return true;

  const aTokens = a.split(' ').filter((token) => token.length > 1);
  const bTokens = b.split(' ').filter((token) => token.length > 1);
  if (aTokens.length < 2 || bTokens.length < 2) return false;

  const [shorter, longer] = aTokens.length <= bTokens.length ? [aTokens, bTokens] : [bTokens, aTokens];
  return shorter.every((token) => longer.includes(token));
}

function detectType(
  text: string,
  sender: Party | null,
  recipient: Party | null,
  source: string | null,
  context: ReceiptContext,
): 'expense' | 'income' {
  if (/transfer masuk|dana masuk|uang masuk|penerimaan|pengembalian dana|refund|cashback/i.test(text)) {
    return 'income';
  }

  const profile = context.profileName?.trim() ?? '';
  if (profile) {
    const senderIsProfile = sender?.name ? namesMatch(sender.name, profile) : false;
    const recipientIsProfile = recipient?.name ? namesMatch(recipient.name, profile) : false;
    if (recipientIsProfile && !senderIsProfile) return 'income';
    if (senderIsProfile && !recipientIsProfile) return 'expense';
  }

  // Penerbit resi biasanya adalah bank milik pengguna. Kalau sisi penerima
  // memakai bank yang sama, ini uang masuk; kalau sisi pengirim, uang keluar.
  const walletBank = detectSource(context.walletName);
  for (const bank of [source, walletBank]) {
    if (!bank) continue;
    const senderMatches = sender?.bank === bank;
    const recipientMatches = recipient?.bank === bank;
    if (recipientMatches && !senderMatches) return 'income';
    if (senderMatches && !recipientMatches) return 'expense';
  }

  return 'expense';
}

export function parseReceipt(rawText: string, context: ReceiptContext = {}): ParsedReceipt {
  const lines = rawText
    .replace(/\u00a0/g, ' ')
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const text = lines.join('\n');
  const source = detectSource(context.fileName) ?? detectSource(text);
  const sender = findParty(lines, PAYER_PATTERN);
  const recipient = findParty(lines, PAYEE_PATTERN);
  const type = detectType(text, sender, recipient, source, context);
  const dateLine = lines.find((line) => /waktu|tanggal|date|jam transaksi/i.test(line));

  return {
    amount: findAmount(lines),
    date: (dateLine ? parseDate(dateLine) : null) ?? parseDate(text),
    note: findMerchant(lines, type) ?? (source ? `Resi ${source}` : 'Transaksi dari resi'),
    type,
    source,
  };
}
