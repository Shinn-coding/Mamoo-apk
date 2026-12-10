/**
 * Buang model ML Kit non-Latin yang tidak dipakai Mamoo.
 * Paket @react-native-ml-kit/text-recognition membundel 5 model (Latin,
 * Chinese, Devanagari, Japanese, Korean) — sekitar puluhan MB. Aplikasi ini
 * hanya memakai OCR Latin, jadi dependency + referensi native-nya dipangkas.
 *
 * Dijalankan otomatis lewat `postinstall`; aman dijalankan berulang.
 */
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'node_modules', '@react-native-ml-kit', 'text-recognition');
if (!fs.existsSync(root)) {
  console.log('[patch-mlkit] paket tidak ada, lewati.');
  process.exit(0);
}

const files = {
  gradle: path.join(root, 'android', 'build.gradle'),
  java: path.join(root, 'android', 'src', 'main', 'java', 'com', 'rnmlkit', 'textrecognition', 'TextRecognitionModule.java'),
  podspec: path.join(root, 'RNMLKitTextRecognition.podspec'),
  ios: path.join(root, 'ios', 'TextRecognition.m'),
};

let changed = 0;
function patch(file, transform) {
  if (!fs.existsSync(file)) return;
  const before = fs.readFileSync(file, 'utf8');
  const after = transform(before);
  if (after !== before) {
    fs.writeFileSync(file, after);
    changed += 1;
  }
}

patch(files.gradle, (source) =>
  source.replace(
    /\n\s*\/\/ To recognize (?:Chinese|Devanagari|Japanese|Korean) script\n\s*implementation 'com\.google\.mlkit:text-recognition-[^']+:[^']+'/g,
    '',
  ),
);

patch(files.java, (source) =>
  source
    .replace(
      /^import com\.google\.mlkit\.vision\.text\.(?:chinese|devanagari|japanese|korean)\.[^;]+;\n/gm,
      '',
    )
    .replace(
      /\n\s*case "(?:Chinese|Devanagari|Japanese|Korean)":\n\s*return new \w+TextRecognizerOptions\.Builder\(\)\.build\(\);/g,
      '',
    ),
);

patch(files.podspec, (source) =>
  source.replace(
    /\n\s*# To recognize (?:Chinese|Devanagari|Japanese|Korean) script\n\s*s\.dependency 'GoogleMLKit\/TextRecognition(?:Chinese|Devanagari|Japanese|Korean)', '[^']+'/g,
    '',
  ),
);

patch(files.ios, (source) => {
  let next = source.replace(
    /^@import MLKitTextRecognition(?:Chinese|Devanagari|Japanese|Korean);\n/gm,
    '',
  );
  if (next.includes('@"Chinese"')) {
    next = next.replace(
      /    \/\/ if the language param isn't specified[\s\S]*?\n    \} else \{/,
      `    // if the language param isn't specified, we can assume the user requirement is Latin text recognition
    if (script == nil || [script isEqualToString:@"Latin"]) {
        options = [[MLKTextRecognizerOptions alloc] init];
    } else {`,
    );
  }
  return next;
});

if (changed) {
  console.log(`[patch-mlkit] ${changed} file dipatch: model non-Latin dihapus.`);
} else {
  console.log('[patch-mlkit] sudah bersih.');
}
