import { mkdir, copyFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const out = 'dist/portrait';
await mkdir(out, { recursive: true });
const src = 'node_modules/@mediapipe/tasks-vision';
// Version and integrity of the runtime are pinned in package-lock.json.
await copyFile(`${src}/vision_bundle.cjs`, `${out}/vision.js`);
for (const ext of ['js','wasm']) {
  const file = `vision_wasm_internal.${ext}`;
  await copyFile(`${src}/wasm/${file}`, `${out}/${file}`);
}
const model = execFileSync('curl',['-fsSL','--retry','3','--max-time','60','https://storage.googleapis.com/mediapipe-models/image_segmenter/deeplab_v3/float32/1/deeplab_v3.tflite'],{maxBuffer: 8*1024*1024});
if(createHash('sha256').update(model).digest('hex') !== 'ff36e24d40547fe9e645e2f4e8745d1876d6e38b332d39a82f0bf0f5d1d561b3') throw Error('DeepLab-V3 checksum mismatch');
await writeFile(`${out}/deeplab.tflite`,model);
