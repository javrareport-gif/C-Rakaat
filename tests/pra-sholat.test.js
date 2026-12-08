'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Pose = require('../www/pose.js');
const Hitungan = require('../www/hitungan.js');

function buatLm(hipY, shY, headY, dx, sudut3D, visKaki = 0.9) {
  const lm2d = new Array(33).fill(null).map(() => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.1 }));
  lm2d[0] = { x: 0.5 + dx * 1.1, y: headY, z: 0, visibility: 0.95 };
  lm2d[7] = { x: 0.5 + dx, y: headY, z: 0, visibility: 0.9 };
  lm2d[8] = { x: 0.5 + dx, y: headY, z: 0, visibility: 0.9 };
  lm2d[11] = { x: 0.5 + dx, y: shY, z: 0, visibility: 0.95 };
  lm2d[12] = { x: 0.51 + dx, y: shY, z: 0, visibility: 0.95 };
  lm2d[23] = { x: 0.5, y: hipY, z: 0, visibility: 0.95 };
  lm2d[24] = { x: 0.51, y: hipY, z: 0, visibility: 0.95 };
  lm2d[25] = { x: 0.5, y: 0.74, z: 0, visibility: visKaki };
  lm2d[26] = { x: 0.51, y: 0.74, z: 0, visibility: visKaki };
  lm2d[27] = { x: 0.5, y: 0.92, z: 0, visibility: visKaki };
  lm2d[28] = { x: 0.51, y: 0.92, z: 0, visibility: visKaki };

  const rad = (sudut3D * Math.PI) / 180;
  const lm3d = new Array(33).fill(null).map(() => ({ x: 0, y: 0, z: 0, visibility: 0.1 }));
  lm3d[11] = lm3d[12] = { x: 0.5 * Math.sin(rad), y: -0.5 * Math.cos(rad), z: 0, visibility: 0.95 };
  lm3d[23] = lm3d[24] = { x: 0, y: 0, z: 0, visibility: 0.95 };
  return { lm2d, lm3d };
}

test('REPRO BUG JAVRA: tekan Mulai sholat (membungkuk dekat HP) lalu jalan ke sajadah & berdiri tegak TIDAK BOLEH terhitung 1 rakaat', () => {
  const pengenal = Pose.buatPengenal();
  pengenal.reset();
  let count = 0;
  const H = Hitungan.buat({
    tambah: () => { count += 1; },
    selesai: () => count >= 4,
    melebihi: () => {}
  });

  let now = 0;
  const dt = 1000 / 15;
  function jalankan(f, ms) {
    const n = Math.round(ms / dt);
    for (let i = 0; i < n; i++) {
      now += dt;
      const r = pengenal.prosesFrame(f.lm2d, f.lm3d, 640, 480, now);
      if (r.berubah && r.stabil) H.masuk(r.stabil, now);
      H.tik(now);
    }
  }

  // 1. User membungkuk di depan HP di lantai saat menekan tombol "Mulai sholat" (0.6 dtk)
  jalankan(buatLm(0.62, 0.64, 0.68, 0.18, 68), 600);
  // 2. User melangkah jalan menuju sajadah (badan agak miring/transisi 1.2 dtk)
  jalankan(buatLm(0.55, 0.34, 0.24, 0.08, 28), 1200);
  // 3. User berdiri tegak di sajadah siap Takbiratul Ihram (2.2 dtk)
  jalankan(buatLm(0.52, 0.24, 0.14, 0.01, 4), 2200);

  assert.equal(H.sujud(), 0, 'belum mulai sholat, sujud harus 0');
  assert.equal(count, 0, 'baru jalan ke sajadah & berdiri siap takbir, rakaat HARUS 0 (bukan 1!)');

  // 4. Setelah siap di sajadah, lanjut sholat Subuh 2 rakaat sungguhan -> wajib terhitung pas 2!
  for (let r = 0; r < 2; r++) {
    jalankan(buatLm(0.54, 0.50, 0.49, 0.22, 82), 1400); // ruku
    jalankan(buatLm(0.52, 0.24, 0.14, 0.01, 4), 1000);  // i'tidal
    jalankan(buatLm(0.76, 0.80, 0.85, 0.20, 75), 1600); // sujud 1
    jalankan(buatLm(0.78, 0.52, 0.41, 0.02, 8), 650);   // duduk antara 2 sujud
    jalankan(buatLm(0.76, 0.80, 0.85, 0.20, 75), 1600); // sujud 2
    jalankan(buatLm(0.52, 0.24, 0.14, 0.01, 4), 1200);  // berdiri/bangkit
  }
  assert.equal(count, 2, 'sholat 2 rakaat setelah berdiri di sajadah harus terhitung tepat 2');
});

test('REPRO BUG 2: frame terbalik/miring sebelum berdiri tegak terkunci tidak boleh memicu sujud atau rakaat', () => {
  const pengenal = Pose.buatPengenal();
  pengenal.reset();
  let count = 0;
  const H = Hitungan.buat({
    tambah: () => { count += 1; },
    selesai: () => count >= 2,
    melebihi: () => {}
  });

  let now = 0;
  const dt = 1000 / 15;
  // Gerakan acak membungkuk -> duduk -> membungkuk TANPA pernah berdiri siap sholat dulu
  const bungkuk = buatLm(0.75, 0.79, 0.84, 0.2, 74);
  const jongkok = buatLm(0.78, 0.52, 0.41, 0.02, 10);
  for (const [f, ms] of [[bungkuk, 700], [jongkok, 700], [bungkuk, 700]]) {
    for (let i = 0; i < Math.round(ms / dt); i++) {
      now += dt;
      const r = pengenal.prosesFrame(f.lm2d, f.lm3d, 640, 480, now);
      if (r.berubah && r.stabil) H.masuk(r.stabil, now);
      H.tik(now);
    }
  }

  assert.equal(count, 0, 'tanpa berdiri takbir pembuka terlebih dulu, gerakan jongkok/taruh HP tidak boleh dihitung 1 rakaat');
});
