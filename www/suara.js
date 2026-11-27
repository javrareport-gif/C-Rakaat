(function () {
  'use strict';

  // Semua bunyi dibuat langsung lewat Web Audio, jadi tidak ada file suara.
  var KEY = 'hitung-rakaat:suara';
  var NADA = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6

  var elBtn = document.getElementById('btnSuara');
  var ctx = null;
  var nyala = true;

  try {
    if (localStorage.getItem(KEY) === 'mati') nyala = false;
  } catch (e) { /* abaikan */ }

  // Harus dipanggil dari ketukan pengguna supaya browser mengizinkan suara
  function buka() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!ctx) ctx = new AC();
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    } catch (e) {
      return null;
    }
  }

  function bunyi(freq, mulai, durasi, jenis, volume) {
    var t = ctx.currentTime + mulai;
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = jenis;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(volume, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + durasi);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + durasi + 0.05);
  }

  function lonceng(freq, mulai, volume) {
    bunyi(freq, mulai, 0.9, 'sine', volume);
    bunyi(freq * 2, mulai, 0.5, 'sine', volume * 0.35);
  }

  // Rakaat ke-n: n kali "ting" dengan nada makin tinggi tiap rakaat.
  // Rakaat terakhir ditutup dengan akor.
  function rakaat(n, total) {
    if (!nyala || !buka()) return;
    var f = NADA[Math.min(n, NADA.length) - 1];
    for (var i = 0; i < n; i++) lonceng(f, i * 0.3, 0.3);
    if (n >= total) {
      var akhir = n * 0.3 + 0.15;
      [NADA[0], NADA[1], NADA[2]].forEach(function (x) { lonceng(x, akhir, 0.22); });
    }
  }

  // Alarm: nada tajam bergantian naik turun
  function alarm() {
    if (!nyala || !buka()) return;
    for (var i = 0; i < 6; i++) {
      bunyi(i % 2 ? 660 : 880, i * 0.28, 0.24, 'sawtooth', 0.3);
    }
  }

  function tampil() {
    if (!elBtn) return;
    elBtn.textContent = nyala ? 'Suara: nyala' : 'Suara: mati';
    elBtn.setAttribute('aria-pressed', String(nyala));
  }

  function alih() {
    nyala = !nyala;
    try { localStorage.setItem(KEY, nyala ? 'nyala' : 'mati'); } catch (e) { /* abaikan */ }
    tampil();
    if (nyala) rakaat(1, 99); // satu "ting" sebagai contoh
  }

  if (elBtn) elBtn.addEventListener('click', alih);
  tampil();

  window.Suara = { buka: buka, rakaat: rakaat, alarm: alarm, alih: alih };
})();
