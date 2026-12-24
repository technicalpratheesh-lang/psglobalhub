// Copies the document reader (text recognition + PDF) from node_modules into public/vendor/ocr, so the app serves it
// itself: documents are read inside the user's own browser and nothing goes to an outside service.
import { copyFileSync, mkdirSync } from 'node:fs';

const out = 'public/vendor/ocr';
mkdirSync(out, { recursive: true });
const core = 'node_modules/tesseract.js-core/';
for (const f of [
  'node_modules/tesseract.js/dist/tesseract.min.js',
  'node_modules/tesseract.js/dist/worker.min.js',
  core + 'tesseract-core-lstm.wasm.js',
  core + 'tesseract-core-simd-lstm.wasm.js',
  core + 'tesseract-core-relaxedsimd-lstm.wasm.js',
  'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
  'node_modules/pdfjs-dist/build/pdf.min.mjs',
  'node_modules/pdfjs-dist/build/pdf.worker.min.mjs',
]) copyFileSync(f, `${out}/${f.split('/').pop()}`);
