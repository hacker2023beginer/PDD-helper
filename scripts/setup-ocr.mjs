// Copies the OCR worker, WASM cores and Russian/English models into public/.
// The browser then loads everything from the local server, with no CDN needed.
import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = (...parts) => path.join(root, 'node_modules', ...parts);
const target = (...parts) => path.join(root, 'public', 'tesseract', ...parts);

const coreFiles = [
  'tesseract-core.wasm.js',
  'tesseract-core-simd.wasm.js',
  'tesseract-core-lstm.wasm.js',
  'tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-relaxedsimd.wasm.js',
  'tesseract-core-relaxedsimd-lstm.wasm.js',
];

await mkdir(target('core'), { recursive: true });
await mkdir(target('lang'), { recursive: true });

await copyFile(source('tesseract.js', 'dist', 'worker.min.js'), target('worker.min.js'));
for (const file of coreFiles) {
  await copyFile(source('tesseract.js-core', file), target('core', file));
}
for (const lang of ['rus', 'eng']) {
  await copyFile(
    source(`@tesseract.js-data/${lang}`, '4.0.0_best_int', `${lang}.traineddata.gz`),
    target('lang', `${lang}.traineddata.gz`),
  );
}

console.log('OCR assets are ready in public/tesseract.');
