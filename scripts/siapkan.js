// Menyalin library MediaPipe ke www/libs dan mengunduh model pose ke www/models.
// Jalankan sekali setelah "npm install":  npm run siapkan
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const sumber = path.join(root, 'node_modules', '@mediapipe', 'tasks-vision');
const libs = path.join(root, 'www', 'libs');
const modelDir = path.join(root, 'www', 'models');
const pakaiLite = process.argv.includes('--lite') || process.env.MODEL === 'lite';
const modelNama = pakaiLite ? 'pose_landmarker_lite.task' : 'pose_landmarker_full.task';
const modelFile = path.join(modelDir, modelNama);
const modelUrl = pakaiLite
  ? 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'
  : 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task';

// Pastikan 4 file suara rakaat ada dan bukan file kosong; kalau tidak, build GAGAL (bukan diam-diam tanpa suara)
function cekSuara() {
  const dir = path.join(root, 'www', 'audio');
  const rusak = [];
  for (let n = 1; n <= 4; n++) {
    const f = path.join(dir, 'rakaat-' + n + '.mp3');
    if (!fs.existsSync(f)) rusak.push('rakaat-' + n + '.mp3 tidak ada');
    else if (fs.statSync(f).size < 4000) rusak.push('rakaat-' + n + '.mp3 terlalu kecil/kosong');
  }
  if (rusak.length) {
    console.error('FILE SUARA BERMASALAH:\n - ' + rusak.join('\n - '));
    console.error('Taruh rakaat-1.mp3 sampai rakaat-4.mp3 (huruf kecil semua) di www/audio lalu git add.');
    process.exit(1);
  }
  console.log('File suara rakaat OK (4/4).');
}

async function main() {
  cekSuara();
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
