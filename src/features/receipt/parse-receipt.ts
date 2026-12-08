/**
 * Parser teks OCR resi → isian form transaksi.
 * Heuristik longgar supaya tetap berguna untuk berbagai aplikasi bank/e-wallet;
 * pengguna tetap memeriksa dan bisa mengubah semua isian sebelum menyimpan.
 */
export type ParsedReceipt = {
  amount: number | null;
  /** "YYYY-MM-DD" */
  date: string | null;
  note: string | null;
  type: 'expense' | 'income';
  source: string | null;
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

const SOURCES: Array<[RegExp, string]> = [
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

function parseAmount(line: string): number | null {
  const match = /(\d[\d.,]*)/.exec(line);
  if (!match) return null;
  let raw = match[1].replace(/\./g, '');
  raw = raw.replace(/,(\d{1,2})$/, '.$1');
  const value = Math.round(Number(raw));
  return Number.isFinite(value) && value > 0 ? value : null;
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
  // "Outlet Warteg Kharisma, D" → buang potongan alamat setelah koma.
  text = text.replace(/,\s*[A-Za-z]$/, '');
  text = text.replace(/[.,;:\-]+$/, '').trim();
  if (!text || /^(rp|idr)\b/i.test(text) || text.length < 3) return null;
  return text.slice(0, 80);
}

function findMerchant(lines: string[]): string | null {
  const payee = /^(ke|kepada|penerima|nama penerima|tujuan|merchant|nama merchant|toko|penjual|dibayarkan ke)\b\s*[:.\-]?\s*(.*)$/i;
  const payer = /^(dari|pengirim|nama pengirim|sumber|dari rekening)\b\s*[:.\-]?\s*(.*)$/i;

  for (const pattern of [payee, payer]) {
    for (let index = 0; index < lines.length; index += 1) {
      const match = pattern.exec(lines[index]);
      if (!match) continue;
      let value = match[2].trim();
      if (value.length < 3) value = (lines[index + 1] ?? '').trim();
      const clean = cleanMerchant(value);
      if (clean) return clean;
    }
  }
  return null;
}

function detectType(text: string): 'expense' | 'income' {
  if (/transfer masuk|dana masuk|uang masuk|penerimaan|pengembalian dana|refund|cashback/i.test(text)) {
    return 'income';
  }
  return 'expense';
}

function detectSource(text: string): string | null {
  for (const [pattern, name] of SOURCES) {
    if (pattern.test(text)) return name;
  }
  return null;
}

export function parseReceipt(rawText: string): ParsedReceipt {
  const lines = rawText
    .replace(/\u00a0/g, ' ')
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const text = lines.join('\n');
  const source = detectSource(text);
  const dateLine = lines.find((line) => /waktu|tanggal|date|jam transaksi/i.test(line));

  return {
    amount: findAmount(lines),
    date: (dateLine ? parseDate(dateLine) : null) ?? parseDate(text),
    note: findMerchant(lines) ?? (source ? `Resi ${source}` : 'Transaksi dari resi'),
    type: detectType(text),
    source,
  };
}
