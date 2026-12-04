'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Pose = require('../www/pose.js');
const Hitungan = require('../www/hitungan.js');

// Buat frame sintetis (2D landmarks & 3D worldLandmarks) untuk postur tertentu.
// yawDeg mensimulasikan kamera serong (0 = lurus dari samping, 40 = serong 40 derajat).
// kakiTertutup = true menyetel visibility lutut & ankle ke 0 (simulasi sarung/mukena).
function buatFrame(postur, opsi) {
  opsi = opsi || {};
  const yaw = ((opsi.yawDeg || 0) * Math.PI) / 180;
  const kakiVis = opsi.kakiTertutup ? 0.0 : 0.95;

  if (postur === 'berdiriTerpotong' || postur === 'berdiriTanpaPinggul') {
    // Saat berdiri dekat kamera rendah: kepala & bahu terpotong di atas layar (y < 0),
    // hanya lutut + pergelangan kaki (dan opsional pinggul) yang terlihat.
    const lm2d = new Array(33).fill(null).map(() => ({ x: 0.5, y: -0.2, z: 0, visibility: 0.02 }));
    lm2d[23] = { x: 0.5, y: 0.14, z: 0, visibility: postur === 'berdiriTanpaPinggul' ? 0.05 : 0.9 };
    lm2d[24] = { x: 0.51, y: 0.14, z: 0, visibility: postur === 'berdiriTanpaPinggul' ? 0.05 : 0.9 };
    lm2d[25] = { x: 0.5, y: 0.50, z: 0, visibility: 0.95 };
    lm2d[26] = { x: 0.51, y: 0.50, z: 0, visibility: 0.95 };
    lm2d[27] = { x: 0.5, y: 0.88, z: 0, visibility: 0.95 };
    lm2d[28] = { x: 0.51, y: 0.88, z: 0, visibility: 0.95 };
    return { lm2d, lm3d: null };
  }

  // Koordinat 2D ternormalisasi (0..1), Y ke bawah. Tinggi layar W=640, H=480.
  // Panjang torso berdiri ~0.28 di Y.
  let hipY, shY, headY, torsoDx;
  let sudut3D; // derajat dari vertikal
  const rendah = !!opsi.kameraRendah;
  if (postur === 'berdiri') {
    hipY = 0.52; shY = 0.24; headY = 0.14; torsoDx = 0.01;
    sudut3D = 4;
  } else if (postur === 'ruku') {
    hipY = rendah ? 0.18 : 0.54;
    shY = rendah ? 0.15 : 0.50;
    headY = rendah ? 0.14 : 0.49;
    torsoDx = 0.22;
    sudut3D = 82;
  } else if (postur === 'duduk') {
    hipY = 0.78; shY = 0.52; headY = 0.41; torsoDx = 0.02;
    sudut3D = 8;
  } else if (postur === 'sujud') {
    hipY = 0.76; shY = 0.80; headY = 0.85; torsoDx = 0.20;
    sudut3D = 75;
  } else {
    throw new Error('Postur tak dikenal: ' + postur);
  }

  // Efek serong pada proyeksi X 2D
  const dx2d = torsoDx * Math.cos(yaw);
  const jitter = opsi.jitterY || 0;

  const lm2d = new Array(33).fill(null).map(() => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.1 }));
  // Hidung & telinga
  lm2d[0] = { x: 0.5 + dx2d * 1.1, y: headY + jitter, z: 0, visibility: 0.95 };
  lm2d[7] = { x: 0.5 + dx2d, y: headY + jitter, z: 0, visibility: 0.9 };
  lm2d[8] = { x: 0.5 + dx2d, y: headY + jitter, z: 0, visibility: 0.9 };
  // Bahu
  lm2d[11] = { x: 0.5 + dx2d, y: shY + jitter, z: 0, visibility: 0.95 };
  lm2d[12] = { x: 0.5 + dx2d + 0.01, y: shY + jitter, z: 0, visibility: 0.95 };
  // Pinggul
  lm2d[23] = { x: 0.5, y: hipY + jitter, z: 0, visibility: 0.95 };
  lm2d[24] = { x: 0.5 + 0.01, y: hipY + jitter, z: 0, visibility: 0.95 };
  // Lutut & ankle (bisa tertutup sarung/mukena)
  lm2d[25] = { x: 0.5, y: 0.72, z: 0, visibility: kakiVis };
  lm2d[26] = { x: 0.5, y: 0.72, z: 0, visibility: kakiVis };
  lm2d[27] = { x: 0.5, y: 0.92, z: 0, visibility: kakiVis };
  lm2d[28] = { x: 0.5, y: 0.92, z: 0, visibility: kakiVis };

  // 3D worldLandmarks (hip-centered, meter, Y negatif = ke atas)
  const rad = (sudut3D * Math.PI) / 180;
  const L = 0.5;
  const sy = -L * Math.cos(rad);
  const sx = L * Math.sin(rad) * Math.cos(yaw);
  const sz = L * Math.sin(rad) * Math.sin(yaw);

  const lm3d = new Array(33).fill(null).map(() => ({ x: 0, y: 0, z: 0, visibility: 0.1 }));
  lm3d[11] = { x: sx, y: sy, z: sz, visibility: 0.95 };
  lm3d[12] = { x: sx, y: sy, z: sz, visibility: 0.95 };
  lm3d[23] = { x: 0, y: 0, z: 0, visibility: 0.95 };
  lm3d[24] = { x: 0, y: 0, z: 0, visibility: 0.95 };

  return { lm2d, lm3d };
}

function jalankanUrutan(segmen, opsi) {
  const pengenal = Pose.buatPengenal();
  pengenal.reset();
  let count = 0;
  const target = (opsi && opsi.target) || 4;
  let alarms = 0;
  const H = Hitungan.buat({
    tambah: () => { if (count < target) count += 1; },
    selesai: () => count >= target,
    melebihi: () => { alarms += 1; }
  });

  const dt = 1000 / 15; // 15 fps
  let now = 0;
  const riwayatStabil = [];

  for (const seg of segmen) {
    const frames = Math.max(1, Math.round(seg.ms / dt));
    for (let i = 0; i < frames; i++) {
      now += dt;
      const f = buatFrame(seg.postur, {
        yawDeg: opsi && opsi.yawDeg,
        kakiTertutup: opsi && opsi.kakiTertutup,
        jitterY: seg.jitter ? ((i % 2 === 0 ? 1 : -1) * seg.jitter) : 0
      });
      const res = pengenal.prosesFrame(f.lm2d, f.lm3d, 640, 480, now);
      if (res.berubah && res.stabil) {
        riwayatStabil.push(res.stabil);
        H.masuk(res.stabil, now);
      }
      H.tik(now);
    }
  }
  return { count, alarms, riwayatStabil, base: pengenal.base() };
}

test('simulasi sholat Subuh (2 rakaat) dengan kaki tertutup & kamera serong 40 derajat', () => {
  const satuRakaat = [
    { postur: 'berdiri', ms: 1800 },
    { postur: 'ruku', ms: 1500 },
    { postur: 'berdiri', ms: 1000 },
    { postur: 'sujud', ms: 1800 },
    { postur: 'duduk', ms: 600 }, // duduk singkat antar 2 sujud
    { postur: 'sujud', ms: 1800 }
  ];
  const urutan = [
    { postur: 'berdiri', ms: 1800 }, // kalibrasi awal
    ...satuRakaat,
    ...satuRakaat,
    { postur: 'duduk', ms: 4000 }    // tasyahud akhir
  ];

  const hasil = jalankanUrutan(urutan, { target: 2, yawDeg: 40, kakiTertutup: true });
  assert.ok(hasil.base !== null, 'kalibrasi berdiri harus berhasil tanpa ankle');
  assert.equal(hasil.count, 2);
  assert.equal(hasil.alarms, 0);
});

test('simulasi sholat Dzuhur (4 rakaat) termasuk tasyahud awal', () => {
  const satuRakaat = [
    { postur: 'berdiri', ms: 1500 },
    { postur: 'ruku', ms: 1400 },
    { postur: 'berdiri', ms: 900 },
    { postur: 'sujud', ms: 1600 },
    { postur: 'duduk', ms: 550 },
    { postur: 'sujud', ms: 1600 }
  ];
  const urutan = [
    { postur: 'berdiri', ms: 1700 },
    ...satuRakaat,
    ...satuRakaat,
    { postur: 'duduk', ms: 5000 }, // tasyahud awal
    ...satuRakaat,
    ...satuRakaat,
    { postur: 'duduk', ms: 5000 }  // tasyahud akhir
  ];

  const hasil = jalankanUrutan(urutan, { target: 4, yawDeg: 30, kakiTertutup: true });
  assert.equal(hasil.count, 4);
  assert.equal(hasil.alarms, 0);
});

test('jitter saat sujud 1 tidak memicu hitungan rakaat terlalu cepat', () => {
  const urutan = [
    { postur: 'berdiri', ms: 1800 },
    { postur: 'ruku', ms: 1500 },
    { postur: 'berdiri', ms: 1000 },
    { postur: 'sujud', ms: 2000, jitter: 0.025 }, // sujud 1 bergetar
    { postur: 'duduk', ms: 1000 }
  ];

  const hasil = jalankanUrutan(urutan, { target: 2, kakiTertutup: true });
  assert.equal(hasil.count, 0, 'sujud 1 + duduk sebentar tidak boleh langsung jadi 1 rakaat');
});

test('kalibrasi adaptif: tetap terkalibrasi meski user mulai ruku sebelum 1,5 dtk awal', () => {
  const urutan = [
    { postur: 'berdiri', ms: 200 },  // terlalu singkat untuk kalibrasi awal
    { postur: 'ruku', ms: 1200 },    // langsung ruku
    { postur: 'berdiri', ms: 1500 }, // i'tidal berdiri tegak -> adaptasiBerdiri mengisi base!
    { postur: 'sujud', ms: 1600 },
    { postur: 'duduk', ms: 550 },
    { postur: 'sujud', ms: 1600 }
  ];

  const hasil = jalankanUrutan(urutan, { target: 2, kakiTertutup: true });
  assert.ok(hasil.base !== null, 'base harus terisi adaptif saat berdiri tegak');
  assert.equal(hasil.count, 1);
});

test('skenario Javra: berdiri terpotong (hanya kaki-lutut/pinggul terlihat), sholat 4 rakaat tidak loncat di rakaat 2', () => {
  const pengenal = Pose.buatPengenal();
  pengenal.reset();
  let count = 0;
  let alarms = 0;
  const H = Hitungan.buat({
    tambah: () => { if (count < 4) count += 1; },
    selesai: () => count >= 4,
    melebihi: () => { alarms += 1; }
  });

  const dt = 1000 / 15;
  let now = 0;
  function mainkan(postur, ms) {
    const frames = Math.max(1, Math.round(ms / dt));
    for (let i = 0; i < frames; i++) {
      now += dt;
      const f = buatFrame(postur, { yawDeg: 20, kameraRendah: true });
      const res = pengenal.prosesFrame(f.lm2d, f.lm3d, 640, 480, now);
      if (res.berubah && res.stabil) H.masuk(res.stabil, now);
      H.tik(now);
    }
  }

  // Rakaat 1: berdiri hanya kelihatan kaki-lutut (tanpa pinggul/bahu/kepala)
  mainkan('berdiriTanpaPinggul', 1800);
  mainkan('ruku', 1400);
  mainkan('berdiriTerpotong', 900);
  mainkan('sujud', 1600);
  mainkan('duduk', 550);
  mainkan('sujud', 1600);
  assert.equal(count, 1, 'rakaat 1 selesai');

  // Rakaat 2: berdiri terpotong -> ruku -> i'tidal terpotong -> sujud 1
  mainkan('berdiriTerpotong', 1800);
  mainkan('ruku', 1400);
  mainkan('berdiriTanpaPinggul', 900);
  mainkan('sujud', 1600);
  assert.equal(count, 1, 'saat sujud 1 rakaat 2, hitungan HARUS masih 1 (tidak loncat ke 2)');
  mainkan('duduk', 550);
  mainkan('sujud', 1600);
  assert.equal(count, 2, 'saat sujud 2 rakaat 2, hitungan HARUS jadi 2 (tidak loncat ke 3)');
  mainkan('duduk', 4500); // tasyahud awal

  // Rakaat 3 & 4
  for (let r = 3; r <= 4; r++) {
    mainkan('berdiriTerpotong', 1500);
    mainkan('ruku', 1400);
    mainkan('berdiriTerpotong', 900);
    mainkan('sujud', 1600);
    mainkan('duduk', 550);
    mainkan('sujud', 1600);
  }
  mainkan('duduk', 4500); // tasyahud akhir

  assert.equal(count, 4);
  assert.equal(alarms, 0);
});
