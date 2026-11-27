// Menyalin library MediaPipe ke www/libs dan mengunduh model pose ke www/models.
// Jalankan sekali setelah "npm install":  npm run siapkan
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const sumber = path.join(root, 'node_modules', '@mediapipe', 'tasks-vision');
const libs = path.join(root, 'www', 'libs');
const modelDir = path.join(root, 'www', 'models');
const modelFile = path.join(modelDir, 'pose_landmarker_lite.task');
const modelUrl =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

async function main() {
  if (!fs.existsSync(sumber)) {
    console.error('Folder node_modules belum ada. Jalankan "npm install" dulu.');
    process.exit(1);
  }

  fs.mkdirSync(libs, { recursive: true });
  fs.copyFileSync(path.join(sumber, 'vision_bundle.mjs'), path.join(libs, 'vision_bundle.mjs'));
  fs.cpSync(path.join(sumber, 'wasm'), path.join(libs, 'wasm'), { recursive: true });
  console.log('Library kamera disalin ke www/libs');

  fs.mkdirSync(modelDir, { recursive: true });
  if (fs.existsSync(modelFile)) {
    console.log('Model sudah ada, dilewati.');
    return;
  }
  console.log('Mengunduh model pose...');
  const res = await fetch(modelUrl);
  if (!res.ok) throw new Error('Gagal unduh model: HTTP ' + res.status);
  fs.writeFileSync(modelFile, Buffer.from(await res.arrayBuffer()));
  console.log('Model tersimpan di www/models');
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
