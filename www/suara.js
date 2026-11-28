(function () {
  'use strict';

  // Rakaat: file audio/rakaat-N.mp3 kalau ada, kalau tidak suara TTS HP ("Wahidun rakaat", dst), kalau tidak ada juga: nada "ting".
  // Alarm dan nada cadangan dibuat lewat Web Audio.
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

  var TTS = window.speechSynthesis;
  var TEKS = [
    ['\u0648\u0627\u062D\u0650\u062F\u064C \u0631\u064E\u0643\u0652\u0639\u064E\u0629', 'Wahidun rakaat'],
    ['\u0627\u0650\u062B\u0652\u0646\u064E\u0627\u0646\u0650 \u0631\u064E\u0643\u0652\u0639\u064E\u0629', 'Itsnaani rakaat'],
    ['\u062B\u064E\u0644\u064E\u0627\u062B\u064E\u0629\u064C \u0631\u064E\u0643\u0652\u0639\u064E\u0629', 'Tsalaatsatun rakaat'],
    ['\u0623\u064E\u0631\u0652\u0628\u064E\u0639\u064E\u0629\u064C \u0631\u064E\u0643\u0652\u0639\u064E\u0629', "Arba'atun rakaat"]
  ];

  function ucap(n) {
    if (!TTS || !window.SpeechSynthesisUtterance) return false;
    try {
      var t = TEKS[Math.min(n, TEKS.length) - 1];
      var v = TTS.getVoices(), arab = null;
      for (var i = 0; i < v.length; i++) { if (/^ar/i.test(v[i].lang)) { arab = v[i]; break; } }
      var pakaiArab = arab || v.length === 0; // daftar suara kosong: biar sistem yang memilih
      var u = new SpeechSynthesisUtterance(pakaiArab ? t[0] : t[1]);
      u.lang = arab ? arab.lang : (pakaiArab ? 'ar-SA' : 'id-ID');
      if (arab) u.voice = arab;
      u.rate = 0.85;
      TTS.cancel();
      TTS.speak(u);
      return true;
    } catch (e) {
      return false;
    }
  }

  function ting(n, total) {
    if (!buka()) return;
    var f = NADA[Math.min(n, NADA.length) - 1];
    for (var i = 0; i < n; i++) lonceng(f, i * 0.3, 0.3);
    if (n >= total) {
      var akhir = n * 0.3 + 0.15;
      [NADA[0], NADA[1], NADA[2]].forEach(function (x) { lonceng(x, akhir, 0.22); });
    }
  }

  // Rakaat ke-n: file mp3 -> TTS -> ting
  function rakaat(n, total) {
    if (!nyala) return;
    var sudah = false;
    function cadangan() {
      if (sudah) return;
      sudah = true;
      if (!ucap(n)) ting(n, total);
    }
    try {
      var a = new Audio('audio/rakaat-' + Math.min(n, 4) + '.mp3');
      a.addEventListener('error', cadangan);
      var p = a.play();
      if (p && p.catch) p.catch(cadangan);
    } catch (e) { cadangan(); }
  }

  // Kalimat alarm (bahasa Inggris). Ganti di sini kalau mau diubah.
  var KALIMAT_ALARM = 'Warning! You have gone past your final rakaat. ' +
    'If you are already standing, complete this extra rakaat, ' +
    'then do not forget sujud sahwi, the prostration of forgetfulness. It is sunnah.';

  function ucapAlarm() {
    try {
      var v = TTS.getVoices(), en = null;
      for (var i = 0; i < v.length; i++) { if (/^en/i.test(v[i].lang)) { en = v[i]; break; } }
      var u = new SpeechSynthesisUtterance(KALIMAT_ALARM);
      u.lang = en ? en.lang : 'en-US';
      if (en) u.voice = en;
      u.rate = 0.95;
      TTS.speak(u);
    } catch (e) { /* abaikan */ }
  }

  // Alarm: beberapa nada tajam, lalu kalimat peringatan (kalau HP punya TTS)
  function alarm() {
    if (!nyala) return;
    var tts = !!(TTS && window.SpeechSynthesisUtterance);
    try { if (TTS) TTS.cancel(); } catch (e) { /* abaikan */ }
    if (buka()) {
      var n = tts ? 4 : 8;
      for (var i = 0; i < n; i++) bunyi(i % 2 ? 660 : 880, i * 0.28, 0.24, 'sawtooth', 0.3);
    }
    if (tts) setTimeout(ucapAlarm, 1200);
  }

  function tampil() {
    if (!elBtn) return;
    elBtn.setAttribute('aria-label', nyala ? 'Suara nyala' : 'Suara mati');
    elBtn.setAttribute('aria-pressed', String(nyala));
  }

  function alih() {
    nyala = !nyala;
    try { localStorage.setItem(KEY, nyala ? 'nyala' : 'mati'); } catch (e) { /* abaikan */ }
    tampil();
    if (nyala) rakaat(1, 99); // contoh suara
  }

  if (elBtn) elBtn.addEventListener('click', alih);
  tampil();

  window.Suara = { buka: buka, rakaat: rakaat, alarm: alarm, alih: alih };
})();
