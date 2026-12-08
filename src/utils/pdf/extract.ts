/**
 * Ekstraktor teks PDF minimal untuk PDF digital (bukan hasil scan).
 *
 * Kenapa tidak pakai pdfjs-dist?
 * - pdf.js butuh DOMMatrix, structuredClone, worker, dan canvas di sebagian jalur.
 * - Mutasi SeaBank memakai font Type0/Identity-H + ToUnicode CMap, cukup
 *   di-decode sendiri lewat pako (inflate) + CMap parser.
 *
 * Batasan: hanya teks, bukan render. Cukup untuk membaca tabel mutasi.
 */
import { inflate } from 'pako';

export type PdfTextItem = { x: number; y: number; text: string };
export type PdfPage = { items: PdfTextItem[] };

type PdfObject = {
  num: number;
  dict: string;
  stream: Uint8Array | null;
};

type FontDecoder = {
  twoByte: boolean;
  map: Map<number, string> | null;
};

const WS = new Set([' ', '\n', '\r', '\t', '\f', '\0']);

/** PDF byte → string 1:1 (latin1), supaya index string = offset byte. */
function latin1(bytes: Uint8Array): string {
  let out = '';
  const chunk = 8192;
  for (let index = 0; index < bytes.length; index += chunk) {
    out += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return out;
}

function isDelimiter(char: string): boolean {
  return char === '(' || char === ')' || char === '<' || char === '>' || char === '[' || char === ']' || char === '{' || char === '}' || char === '/' || char === '%' || WS.has(char);
}

function parseObjects(source: string, bytes: Uint8Array): Map<number, PdfObject> {
  const objects = new Map<number, PdfObject>();
  const pattern = /(\d+)\s+(\d+)\s+obj\b/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source))) {
    const num = Number(match[1]);
    const bodyStart = match.index + match[0].length;
    const bodyEnd = source.indexOf('endobj', bodyStart);
    if (bodyEnd < 0) break;
    const body = source.slice(bodyStart, bodyEnd);
    const streamIndex = body.indexOf('stream');
    let dict = body;
    let stream: Uint8Array | null = null;
    if (streamIndex >= 0) {
      dict = body.slice(0, streamIndex);
      let dataStart = bodyStart + streamIndex + 'stream'.length;
      if (source[dataStart] === '\r') dataStart += 1;
      if (source[dataStart] === '\n') dataStart += 1;
      const dataEnd = source.indexOf('endstream', dataStart);
      if (dataEnd > dataStart) {
        let trimmed = dataEnd;
        while (trimmed > dataStart && (source[trimmed - 1] === '\n' || source[trimmed - 1] === '\r')) {
          trimmed -= 1;
        }
        stream = bytes.subarray(dataStart, trimmed);
      }
    }
    objects.set(num, { num, dict, stream });
    pattern.lastIndex = bodyEnd + 'endobj'.length;
  }
  return objects;
}

function inflateStream(object: PdfObject | undefined): string {
  if (!object?.stream) return '';
  if (/FlateDecode/.test(object.dict)) {
    try {
      return latin1(inflate(object.stream));
    } catch {
      return '';
    }
  }
  return latin1(object.stream);
}

function refsOf(dict: string, key: string): number[] {
  const pattern = new RegExp(`/${key}\\s*(\\[[\\s\\S]*?\\]|\\d+\\s+0\\s+R)`);
  const match = pattern.exec(dict);
  if (!match) return [];
  return [...match[1].matchAll(/(\d+)\s+0\s+R/g)].map((ref) => Number(ref[1]));
}

function readFontResources(dict: string): Map<string, number> | null {
  const block = /\/Font\s*<<([\s\S]*?)>>/.exec(dict);
  if (!block) return null;
  const map = new Map<string, number>();
  for (const match of block[1].matchAll(/\/([A-Za-z0-9.#-]+)\s+(\d+)\s+0\s+R/g)) {
    map.set(match[1], Number(match[2]));
  }
  return map.size ? map : null;
}

function hexToUnicode(hex: string): string {
  if (hex.length <= 2) return String.fromCharCode(parseInt(hex, 16));
  let out = '';
  for (let index = 0; index + 4 <= hex.length; index += 4) {
    out += String.fromCharCode(parseInt(hex.slice(index, index + 4), 16));
  }
  return out;
}

function parseToUnicode(cmap: string): Map<number, string> {
  const map = new Map<number, string>();

  for (const block of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const pair of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      map.set(parseInt(pair[1], 16), hexToUnicode(pair[2]));
    }
  }

  for (const block of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    const body = block[1];
    // Array form: <lo> <hi> [<d1> <d2> ...]
    for (const range of body.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*\[([\s\S]*?)\]/g)) {
      const lo = parseInt(range[1], 16);
      const hi = parseInt(range[2], 16);
      const destinations = [...range[3].matchAll(/<([0-9a-fA-F]+)>/g)].map((item) => hexToUnicode(item[1]));
      for (let code = lo; code <= hi && code - lo < destinations.length; code += 1) {
        map.set(code, destinations[code - lo]);
      }
    }
    // Triplet form: <lo> <hi> <dst> — buang array dulu supaya tidak salah match.
    const triplets = body.replace(/<[0-9a-fA-F]+>\s*<[0-9a-fA-F]+>\s*\[[\s\S]*?\]/g, '');
    for (const range of triplets.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      const lo = parseInt(range[1], 16);
      const hi = parseInt(range[2], 16);
      const destination = range[3];
      const base = parseInt(destination.slice(-4), 16);
      for (let code = lo; code <= hi && code - lo < 65536; code += 1) {
        map.set(code, String.fromCharCode(base + (code - lo)));
      }
    }
  }

  return map;
}

function buildDecoder(font: PdfObject | undefined, objects: Map<number, PdfObject>): FontDecoder {
  if (!font) return { twoByte: false, map: null };
  const twoByte = /\/Subtype\s*\/Type0\b/.test(font.dict);
  const toUnicode = /\/ToUnicode\s+(\d+)\s+0\s+R/.exec(font.dict);
  if (!toUnicode) return { twoByte, map: null };
  const cmapObject = objects.get(Number(toUnicode[1]));
  const cmap = inflateStream(cmapObject);
  return { twoByte, map: cmap ? parseToUnicode(cmap) : null };
}

function decodeString(raw: string, decoder: FontDecoder | undefined): string {
  if (!decoder) return raw;
  let out = '';
  if (decoder.twoByte) {
    for (let index = 0; index + 1 < raw.length; index += 2) {
      const code = (raw.charCodeAt(index) << 8) | raw.charCodeAt(index + 1);
      out += decoder.map?.get(code) ?? '';
    }
    return out;
  }
  for (let index = 0; index < raw.length; index += 1) {
    const code = raw.charCodeAt(index);
    out += decoder.map?.get(code) ?? raw[index];
  }
  return out;
}

function readLiteralString(source: string, start: number): { value: string; next: number } {
  let value = '';
  let depth = 1;
  let index = start + 1;
  while (index < source.length) {
    const char = source[index];
    if (char === '\\') {
      const next = source[index + 1];
      if (next === 'n') value += '\n';
      else if (next === 'r') value += '\r';
      else if (next === 't') value += '\t';
      else if (next === 'b') value += '\b';
      else if (next === 'f') value += '\f';
      else if (next >= '0' && next <= '7') {
        let octal = '';
        let cursor = index + 1;
        while (cursor < source.length && octal.length < 3 && source[cursor] >= '0' && source[cursor] <= '7') {
          octal += source[cursor];
          cursor += 1;
        }
        value += String.fromCharCode(parseInt(octal, 8));
        index = cursor;
        continue;
      } else value += next ?? '';
      index += 2;
      continue;
    }
    if (char === '(') {
      depth += 1;
      value += char;
      index += 1;
      continue;
    }
    if (char === ')') {
      depth -= 1;
      if (depth === 0) return { value, next: index + 1 };
      value += char;
      index += 1;
      continue;
    }
    value += char;
    index += 1;
  }
  return { value, next: index };
}

function readHexString(source: string, start: number): { value: string; next: number } {
  const end = source.indexOf('>', start + 1);
  if (end < 0) return { value: '', next: source.length };
  let hex = source.slice(start + 1, end).replace(/\s+/g, '');
  if (hex.length % 2 === 1) hex += '0';
  let value = '';
  for (let index = 0; index < hex.length; index += 2) {
    value += String.fromCharCode(parseInt(hex.slice(index, index + 2), 16));
  }
  return { value, next: end + 1 };
}

/** Jalankan content stream, ambil potongan teks + posisi Tm terakhir. */
function runContent(content: string, decoders: Map<string, FontDecoder>): PdfTextItem[] {
  const items: PdfTextItem[] = [];
  let matrix = [1, 0, 0, 1, 0, 0];
  let lineMatrix = [1, 0, 0, 1, 0, 0];
  let leading = 0;
  let fontName = '';
  let fontSize = 0;
  let operands: unknown[] = [];
  let arrays: unknown[][] = [];

  const push = (value: unknown) => {
    if (arrays.length) arrays[arrays.length - 1].push(value);
    else operands.push(value);
  };

  const translate = (tx: number, ty: number) => {
    lineMatrix = [
      lineMatrix[0],
      lineMatrix[1],
      lineMatrix[2],
      lineMatrix[3],
      lineMatrix[4] + lineMatrix[0] * tx + lineMatrix[2] * ty,
      lineMatrix[5] + lineMatrix[1] * tx + lineMatrix[3] * ty,
    ];
    matrix = [...lineMatrix];
  };

  const show = (raw: unknown) => {
    if (typeof raw !== 'string') return;
    const decoder = decoders.get(fontName);
    const text = decodeString(raw, decoder);
    if (text.trim()) items.push({ x: matrix[4], y: matrix[5], text });
    const advance = text.length * fontSize * 0.5;
    matrix = [
      matrix[0],
      matrix[1],
      matrix[2],
      matrix[3],
      matrix[4] + matrix[0] * advance,
      matrix[5] + matrix[1] * advance,
    ];
  };

  const last = () => operands[operands.length - 1];

  const handle = (operator: string) => {
    if (operator === 'BT') {
      matrix = [1, 0, 0, 1, 0, 0];
      lineMatrix = [...matrix];
    } else if (operator === 'Tf') {
      const name = operands[0];
      fontName = typeof name === 'string' ? name : '';
      fontSize = Number(operands[1]) || 0;
    } else if (operator === 'Tm') {
      const values = operands.slice(-6).map(Number);
      if (values.length === 6 && values.every((value) => Number.isFinite(value))) {
        matrix = [...values];
        lineMatrix = [...values];
      }
    } else if (operator === 'Td' || operator === 'TD') {
      const tx = Number(operands[operands.length - 2]) || 0;
      const ty = Number(last()) || 0;
      if (operator === 'TD') leading = -ty;
      translate(tx, ty);
    } else if (operator === 'TL') {
      leading = Number(last()) || 0;
    } else if (operator === 'T*') {
      translate(0, -leading);
    } else if (operator === 'Tj' || operator === "'" || operator === '"') {
      if (operator !== 'Tj') translate(0, -leading);
      show(last());
    } else if (operator === 'TJ') {
      const array = last();
      if (Array.isArray(array)) {
        for (const element of array) {
          if (typeof element === 'string') show(element);
          else if (typeof element === 'number') {
            const shift = (-element / 1000) * fontSize;
            matrix = [matrix[0], matrix[1], matrix[2], matrix[3], matrix[4] + matrix[0] * shift, matrix[5] + matrix[1] * shift];
          }
        }
      }
    }
    operands = [];
  };

  let index = 0;
  while (index < content.length) {
    const char = content[index];
    if (char === '%') {
      while (index < content.length && content[index] !== '\n') index += 1;
      continue;
    }
    if (WS.has(char)) {
      index += 1;
      continue;
    }
    if (char === '(') {
      const result = readLiteralString(content, index);
      push(result.value);
      index = result.next;
      continue;
    }
    if (char === '<' && content[index + 1] === '<') {
      index += 2;
      continue;
    }
    if (char === '<') {
      const result = readHexString(content, index);
      push(result.value);
      index = result.next;
      continue;
    }
    if (char === '>') {
      index += content[index + 1] === '>' ? 2 : 1;
      continue;
    }
    if (char === '[') {
      arrays.push([]);
      index += 1;
      continue;
    }
    if (char === ']') {
      const array = arrays.pop() ?? [];
      push(array);
      index += 1;
      continue;
    }
    if (char === '/') {
      let cursor = index + 1;
      while (cursor < content.length && !isDelimiter(content[cursor])) cursor += 1;
      push(content.slice(index + 1, cursor));
      index = cursor;
      continue;
    }
    if (char === '"' || char === "'") {
      handle(char);
      index += 1;
      continue;
    }
    if ((char >= '0' && char <= '9') || char === '.' || char === '-' || char === '+') {
      let cursor = index + 1;
      while (cursor < content.length && /[0-9.eE+-]/.test(content[cursor])) cursor += 1;
      const value = Number(content.slice(index, cursor));
      push(Number.isFinite(value) ? value : 0);
      index = cursor;
      continue;
    }
    let cursor = index;
    while (cursor < content.length && /[A-Za-z]/.test(content[cursor])) cursor += 1;
    if (cursor === index) {
      index += 1;
      continue;
    }
    handle(content.slice(index, cursor));
    index = cursor;
  }

  return items;
}

export function extractPdfText(bytes: Uint8Array): PdfPage[] {
  const source = latin1(bytes);
  const objects = parseObjects(source, bytes);

  let order: number[] = [];
  for (const object of objects.values()) {
    if (/\/Type\s*\/Pages\b/.test(object.dict)) {
      order = refsOf(object.dict, 'Kids');
      if (order.length) break;
    }
  }
  if (!order.length) {
    order = [...objects.values()]
      .filter((object) => /\/Type\s*\/Page\b/.test(object.dict))
      .map((object) => object.num)
      .sort((a, b) => a - b);
  }

  let inheritedFonts: Map<string, number> | null = null;
  for (const object of objects.values()) {
    if (/\/Type\s*\/Pages\b/.test(object.dict)) {
      inheritedFonts = readFontResources(object.dict);
      if (inheritedFonts) break;
    }
  }

  const pages: PdfPage[] = [];
  for (const num of order) {
    const object = objects.get(num);
    if (!object) continue;
    const contentRefs = refsOf(object.dict, 'Contents');
    if (!contentRefs.length) continue;
    const fontRefs = readFontResources(object.dict) ?? inheritedFonts;
    const decoders = new Map<string, FontDecoder>();
    if (fontRefs) {
      for (const [name, fontNum] of fontRefs) {
        decoders.set(name, buildDecoder(objects.get(fontNum), objects));
      }
    }
    const content = contentRefs.map((ref) => inflateStream(objects.get(ref))).join('\n');
    pages.push({ items: runContent(content, decoders) });
  }
  return pages;
}
