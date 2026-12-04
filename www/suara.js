(function () {
  'use strict';

  // Rakaat: file audio/rakaat-N.mp3 (kalau ada) -> TTS Android (plugin native) -> TTS browser -> nada "ting".
  // Alarm: nada pendek + kalimat Inggris lewat TTS. Nada dibuat dengan Web Audio.
  var KEY = 'hitung-rakaat:suara';
  var NADA = [523.25, 659.25, 783.99, 1046.5];
  var TTS = window.speechSynthesis;
  var elBtn = document.getElementById('btnSuara');
  var ctx = null;
  var master = null;
  var buf = {}; // suara rakaat yang sudah di-decode (audio/rakaat-N.mp3), diputar lewat Web Audio
  var nyala = true;
  try { if (localStorage.getItem(KEY) === 'mati') nyala = false; } catch (e) { /* abaikan */ }

  var TEKS = [
    ['\u0648\u0627\u062D\u0650\u062F\u064C \u0631\u064E\u0643\u0652\u0639\u064E\u0629', 'Wahidun rakaat'],
    ['\u0627\u0650\u062B\u0652\u0646\u064E\u0627\u0646\u0650 \u0631\u064E\u0643\u0652\u0639\u064E\u0629', 'Itsnaani rakaat'],
    ['\u062B\u064E\u0644\u064E\u0627\u062B\u064E\u0629\u064C \u0631\u064E\u0643\u0652\u0639\u064E\u0629', 'Tsalaatsatun rakaat'],
    ['\u0623\u064E\u0631\u0652\u0628\u064E\u0639\u064E\u0629\u064C \u0631\u064E\u0643\u0652\u0639\u064E\u0629', "Arba'atun rakaat"]
  ];
  // Kalimat alarm (bahasa Inggris). Ganti di sini kalau mau diubah.
  var KALIMAT_ALARM = 'Warning! You have gone past your final rakaat. ' +
    'If you are already standing, complete this extra rakaat, ' +
    'then do not forget sujud sahwi, the prostration of forgetfulness. It is sunnah.';

  function nativeTTS() {
    var C = window.Capacitor;
    return (C && C.Plugins && C.Plugins.TextToSpeech) || null;
  }

  function mesin() {
    if (jumlahSuara()) return 'file suara bawaan (' + jumlahSuara() + '/4 siap)';
    if (nativeTTS()) return 'TTS Android (plugin)';
    if (TTS && window.SpeechSynthesisUtterance) return 'TTS browser (bisa diam di WebView)';
    return 'tidak ada TTS, pakai nada';
  }

  function buka() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!ctx) {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 1.6; // lebih kencang, dijaga kompresor supaya tidak pecah
        var kom = ctx.createDynamicsCompressor();
        master.connect(kom);
        kom.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') ctx.resume();
      muatSuara();
      return ctx;
    } catch (e) { return null; }
  }

  // Muat dan decode file suara rakaat sekali di awal, supaya saat dibutuhkan langsung bunyi
  function muatSuara() {
    if (!ctx) return;
    [1, 2, 3, 4].forEach(function (n) {
      if (buf[n]) return;
      try {
        fetch('audio/rakaat-' + n + '.mp3')
          .then(function (r) { if (!r.ok) throw new Error('tidak ada'); return r.arrayBuffer(); })
          .then(function (ab) { return ctx.decodeAudioData(ab); })
          .then(function (b) { buf[n] = b; })
          .catch(function () { /* nanti pakai cadangan */ });
      } catch (e) { /* abaikan */ }
    });
  }

  function jumlahSuara() { return Object.keys(buf).length; }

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
    g.connect(master);
    osc.start(t);
    osc.stop(t + durasi + 0.05);
  }

  function lonceng(freq, mulai, volume) {
    bunyi(freq, mulai, 0.9, 'sine', volume);
    bunyi(freq * 2, mulai, 0.5, 'sine', volume * 0.35);
  }

  // Berbicara; promise ditolak kalau tidak bisa (supaya ada cadangan)
  function bicara(teks, lang, rate) {
    return new Promise(function (ok, gagal) {
      var n = nativeTTS();
      if (n) {
        n.speak({ text: teks, lang: lang, rate: rate || 1, pitch: 1, volume: 1, category: 'ambient', queueStrategy: 0 }).then(ok, gagal);
        return;
      }
      if (TTS && window.SpeechSynthesisUtterance) {
        try {
          var v = TTS.getVoices(), pilih = null, pre = lang.slice(0, 2).toLowerCase();
          for (var i = 0; i < v.length; i++) {
            if (v[i].lang.toLowerCase().indexOf(pre) === 0) { pilih = v[i]; break; }
          }
          if (v.length && !pilih) { gagal(new Error('suara ' + lang + ' tidak ada')); return; }
          var u = new SpeechSynthesisUtterance(teks);
          u.lang = pilih ? pilih.lang : lang;
          if (pilih) u.voice = pilih;
          u.rate = rate || 1;
          u.volume = 1;
          u.onend = ok;
          u.onerror = gagal;
          TTS.cancel();
          TTS.speak(u);
        } catch (e) { gagal(e); }
        return;
      }
      gagal(new Error('tidak ada TTS'));
    });
  }

  // Nada "ting" tinggi dulu (rakaat terakhir: tiga nada naik), baru suara. Mengembalikan jeda (ms).
  function nadaRakaat(n, total) {
    if (!buka()) return 0;
    if (n >= total) {
      [1046.5, 1318.5, 1568].forEach(function (f, i) { lonceng(f, i * 0.16, 0.9); });
      return 700;
    }
    lonceng(1318.5, 0, 1);
    return 550;
  }

  function ucapRakaat(n) {
    var t = TEKS[Math.min(n, TEKS.length) - 1];
    return bicara(t[0], 'ar-SA', 0.85)
      .catch(function () { return bicara(t[1], 'id-ID', 0.9); })
      .catch(function () { /* nada sudah berbunyi */ });
  }

  // Cadangan kalau file suara tidak bisa diputar: elemen audio, lalu TTS
  function cadanganRakaat(n) {
    var sudah = false;
    function lanjut() { if (!sudah) { sudah = true; ucapRakaat(n); } }
    try {
      var a = new Audio('audio/rakaat-' + Math.min(n, 4) + '.mp3');
      a.volume = 1;
      a.addEventListener('error', lanjut);
      var p = a.play();
      if (p && p.catch) p.catch(lanjut);
    } catch (e) { lanjut(); }
  }

  // Nada "ting" dulu, lalu "wahidun rakaat" dst dari file (Web Audio, paling andal)
  function mainRakaat(n, total) {
    var c = buka();
    if (c && jumlahSuara() < 4) muatSuara(); // coba muat ulang file yang belum siap
    var tunda = nadaRakaat(n, total);
    setTimeout(function () {
      var b = buf[Math.min(n, 4)];
      if (c && b) {
        try {
          if (c.state === 'suspended') c.resume();
          var s = c.createBufferSource();
          var g = c.createGain();
          s.buffer = b;
          g.gain.value = 1.5; // file ElevenLabs sudah kencang; kompresor menjaga agar tidak pecah
          s.connect(g);
          g.connect(master);
          s.start();
          return;
        } catch (e) { /* lanjut ke cadangan */ }
      }
      cadanganRakaat(n);
    }, tunda);
  }

  function nadaAlarm(n) {
    if (!buka()) return;
    for (var i = 0; i < n; i++) bunyi(i % 2 ? 660 : 880, i * 0.28, 0.24, 'sawtooth', 0.5);
  }

  function mainAlarm() {
    var ada = !!(nativeTTS() || (TTS && window.SpeechSynthesisUtterance));
    try { if (TTS) TTS.cancel(); } catch (e) { /* abaikan */ }
    nadaAlarm(ada ? 4 : 8);
    if (ada) setTimeout(function () { bicara(KALIMAT_ALARM, 'en-US', 0.95).catch(function () { nadaAlarm(4); }); }, 1200);
  }

  function rakaat(n, total) { if (nyala) mainRakaat(n, total); }
  function mulai() { if (nyala && buka()) { lonceng(784, 0, 0.7); lonceng(1046.5, 0.16, 0.7); } }
  function alarm() { if (nyala) mainAlarm(); }

  // Untuk menu "Suara": jalan walau suara dimatikan
  function uji(jenis) {
    buka();
    if (jenis === 'alarm') mainAlarm();
    else if (jenis === 'nada') nadaAlarm(6);
    else if (jenis === 'ting') nadaRakaat(2, 99);
    else if (jenis === 'selesai') nadaRakaat(2, 2);
    else mainRakaat(+jenis, 99);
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
    if (nyala) rakaat(1, 99);
  }

  document.addEventListener('visibilitychange', function () { if (!document.hidden && ctx && ctx.state === 'suspended') ctx.resume(); });
  try { buka(); } catch (e) { /* menunggu ketukan pertama */ }
  if (elBtn) elBtn.addEventListener('click', alih);
  tampil();

  window.Suara = { buka: buka, mulai: mulai, rakaat: rakaat, alarm: alarm, alih: alih, uji: uji, mesin: mesin };
})();
