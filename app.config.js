const { expo } = require('./app.json');

// Preview = APK uji coba (arm64 saja, ukuran jauh lebih kecil).
// Production = AAB multi-ABI agar tetap kompatibel dengan semua perangkat.
const isPreview = process.env.EAS_BUILD_PROFILE === 'preview';
const buildArchs = isPreview
  ? ['arm64-v8a']
  : ['armeabi-v7a', 'arm64-v8a', 'x86', 'x86_64'];

// ML Kit menemukan registrar lewat reflection. R8 release menghapus constructor
// default jika tidak ada referensi statis, sehingga MlKitContext tidak pernah
// terinisialisasi dan recognizeText gagal dengan NullPointerException.
const mlKitProguardRules = `
  -keep class com.google.mlkit.common.internal.CommonComponentRegistrar { *; }
  -keep class com.google.mlkit.vision.common.internal.VisionCommonRegistrar { *; }
  -keep class com.google.mlkit.vision.text.internal.TextRegistrar { *; }
`;

module.exports = {
  ...expo,
  plugins: [
    ...(expo.plugins ?? []),
    [
      'expo-build-properties',
      {
        android: { buildArchs, extraProguardRules: mlKitProguardRules },
      },
    ],
  ],
};
