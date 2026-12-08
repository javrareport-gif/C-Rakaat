'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Hitungan = require('../www/hitungan.js');

function buatHarness(target) {
  let count = 0;
  let alarms = 0;
  const H = Hitungan.buat({
    tambah: () => { if (count < target) count += 1; },
    selesai: () => count >= target,
    melebihi: () => { alarms += 1; }
  });
  return {
    H,
    count: () => count,
    alarms: () => alarms
  };
}

test('hitung normal 2 rakaat (Subuh) lewat 2 sujud per rakaat', () => {
  const { H, count, alarms } = buatHarness(2);
  let t = 0;
  H.masuk('berdiri', t += 1000);
  H.masuk('ruku', t += 3000);
  H.masuk('berdiri', t += 2000);
  H.masuk('sujud', t += 1500);
  assert.equal(H.sujud(), 1);
  assert.equal(count(), 0);
  H.masuk('duduk', t += 2000);
  H.masuk('sujud', t += 800);
  assert.equal(count(), 1);

  H.masuk('berdiri', t += 2000);
  H.masuk('ruku', t += 3000);
  H.masuk('berdiri', t += 2000);
  H.masuk('sujud', t += 1500);
  H.masuk('duduk', t += 2000);
  H.masuk('sujud', t += 800);
  assert.equal(count(), 2);

  H.masuk('duduk', t += 2000); // tasyahud akhir
  H.tik(t += 5000);
  assert.equal(alarms(), 0);
});

test('anti double-count sujud 1: flicker singkat < 350ms tidak dihitung sujud ke-2', () => {
  const { H, count } = buatHarness(2);
  let t = 1000;
  H.masuk('berdiri', t);
  H.masuk('ruku', t += 2000);
  H.masuk('sujud', t += 2000);
  assert.equal(H.sujud(), 1);

  // Flicker ke duduk lalu balik ke sujud dalam 200ms
  H.masuk('duduk', t += 500);
  H.masuk('sujud', t += 200);
  assert.equal(H.sujud(), 1);
  assert.equal(count(), 0);

  // Duduk betulan (>= 350ms) lalu sujud ke-2
  H.masuk('duduk', t += 1000);
  H.masuk('sujud', t += 450);
  assert.equal(count(), 1);
});

test('jalur alternatif: sujud lalu berdiri lama 2 detik menghitung rakaat', () => {
  const { H, count } = buatHarness(2);
  let t = 0;
  H.masuk('berdiri', t += 500);
  H.masuk('sujud', t += 1000);
  H.masuk('berdiri', t += 2000);
  H.tik(t + 1500);
  assert.equal(count(), 0);
  H.tik(t + 2100);
  assert.equal(count(), 1);
});

test('jalur alternatif: sujud lalu duduk tasyahud 7 detik menghitung rakaat', () => {
  const { H, count } = buatHarness(2);
  let t = 0;
  H.masuk('berdiri', t += 500);
  H.masuk('sujud', t += 1000);
  H.masuk('duduk', t += 2000);
  H.tik(t + 6500);
  assert.equal(count(), 0);
  H.tik(t + 7100);
  assert.equal(count(), 1);
});

test('ruku lalu gap lalu duduk singkat tidak memicu hitungan palsu sebelum sujud', () => {
  const { H, count } = buatHarness(4);
  let t = 0;
  H.masuk('ruku', t += 1000);
  H.gap();
  H.masuk('duduk', t += 1500);
  assert.equal(count(), 0);
});

test('jalur alternatif: ruku lagi tanpa sujud menghitung rakaat sebelumnya', () => {
  const { H, count } = buatHarness(4);
  let t = 0;
  H.masuk('ruku', t += 1000);
  H.masuk('berdiri', t += 2000);
  H.masuk('ruku', t += 2000);
  H.tik(t + 750);
  assert.equal(count(), 1);
});

test('alarm rakaat berlebih berbunyi jika berdiri setelah selesai tanpa tasyahud', () => {
  const { H, count, alarms } = buatHarness(1);
  let t = 0;
  H.masuk('berdiri', t += 500);
  H.masuk('sujud', t += 1000);
  H.masuk('duduk', t += 1500);
  H.masuk('sujud', t += 600);
  assert.equal(count(), 1);

  H.masuk('berdiri', t += 1500);
  H.tik(t + 500);
  assert.equal(alarms(), 1);
});

test('sujud liar sebelum pernah berdiri/ruku (saat taruh HP) wajib diabaikan', () => {
  const { H, count } = buatHarness(2);
  let t = 0;
  H.masuk('sujud', t += 500);
  H.masuk('duduk', t += 800);
  H.masuk('sujud', t += 800);
  assert.equal(H.sujud(), 0);
  assert.equal(count(), 0);
});
