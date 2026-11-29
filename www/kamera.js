(function () {
  'use strict';

  // Angka ambang untuk mengenali gerakan. Ini tebakan awal dan perlu
  // disetel dengan kamera asli. Lihat baris "sudut / pinggul / kepala"
  // di layar saat mode kamera aktif untuk membantu menyetelnya.
  var CFG = {
    fps: 15,            // frame yang dianalisis per detik
    alfa: 0.5,          // kehalusan sudut/tinggi (0 sampai 1, makin besar makin cepat bereaksi)
    tahan: { sujud: 300, duduk: 400, berdiri: 350, ruku: 400 }, // lama gerakan bertahan (ms) sebelum dianggap sah
    minTerlihat: 0.4,   // minimal keterlihatan badan (0 sampai 1)
    sujudKepala: 0.9,   // kepala hampir sejajar lantai
    rukuSudut: 60,      // badan condong lebih dari ini
    rukuPinggul: 1.2,   // pinggul masih tinggi
    berdiriSudut: 30,   // badan hampir tegak
    berdiriPinggul: 1.3,
    dudukSudut: 40,
    dudukPinggul: 1.0,  // pinggul dekat lantai
    hadap: 'user'       // 'user' = kamera depan, 'environment' = kamera belakang
  };

  try {
    var hadapTersimpan = localStorage.getItem('hitung-rakaat:hadap');
    if (hadapTersimpan === 'user' || hadapTersimpan === 'environment') CFG.hadap = hadapTersimpan;
  } catch (e) { /* abaikan */ }

  // Titik tubuh MediaPipe: bahu, pinggul, lutut, pergelangan kaki
  var SISI = {
    kiri:  { s: 11, h: 23, k: 25, a: 27 },
    kanan: { s: 12, h: 24, k: 26, a: 28 }
  };

  var elBtn = document.getElementById('btnKamera');
  var elBox = document.getElementById('kamera');
  var elMuat = document.getElementById('muat');
  var elLayar = document.getElementById('layar');
  var elVideo = document.getElementById('video');
  var elOverlay = document.getElementById('overlay');
  var elInfo = document.getElementById('infoKamera');
  var elDebug = document.getElementById('debugKamera');
  var elPostur = document.getElementById('postur');
  var elTeksPostur = document.getElementById('teksPostur');
  var elDepan = document.getElementById('hadapDepan');
  var elBelakang = document.getElementById('hadapBelakang');
  var ctx = elOverlay.getContext('2d');

  var landmarker = null;
  var stream = null;
  var aktif = false;
  var sibuk = false;
  var rafId = 0;
  var lastTime = 0;
  var lastVideoTime = -1;
  var timerMati = 0;
  var terakhirAlarm = 0;
  var sudahDuduk = false; // sudah duduk tasyahud akhir setelah rakaat terakhir?
  var timerAlarm = 0;

  var kandidat = null;
  var sejak = 0;
  var stabil = null;
  var HIT = window.Hitungan.buat({
    tambah: function (x) { window.Rakaat.tambah(x); },
    selesai: function () { return window.Rakaat.selesai(); },
    melebihi: function () { window.Rakaat.melebihi(); }
  });
  var elMulaiS = document.getElementById('btnMulaiSholat');
  var hitungAktif = false; // true setelah tombol Mulai sholat ditekan
  var halus = null;        // sudut/tinggi yang sudah dihaluskan
  var skala = 1;           // penyesuaian ambang pinggul dari kalibrasi berdiri
  var kalib = null;
  var terakhirValid = 0;
  var nullSejak = 0;
  var basePing = null;      // tinggi pinggul saat berdiri (hasil kalibrasi)
  var elLebar = document.getElementById('hadapLebar');
  var lensaId = null, zoomLebar = false, pesan = '', pesanSampai = 0;
  try { lensaId = localStorage.getItem('hitung-rakaat:lensa') || null; } catch (e) { /* abaikan */ }

  function info(t) { elInfo.textContent = t; }
  function debug(t) { elDebug.textContent = t; }

  function postur(kode, teks) {
    elPostur.setAttribute('data-postur', kode);
    elTeksPostur.textContent = teks;
  }

  function tampilan(on) {
    elBtn.setAttribute('aria-pressed', String(on));
    document.getElementById('lblKamera').textContent = on ? 'Tutup' : 'Kamera';
    document.body.classList.toggle('kamera-on', on);
    if (!on) { postur('', 'Kamera mati'); hentiSholat(); }
    if (window.Rakaat) window.Rakaat.segarkan();
  }

  function tampilkanBox(denganLayar) {
    elBox.hidden = false;
    elLayar.hidden = !denganLayar;
  }

  async function muatModel() {
    if (landmarker) return landmarker;
    var mod = await import('./libs/vision_bundle.mjs');
    var vision = await mod.FilesetResolver.forVisionTasks('libs/wasm');
    function opsi(delegate) {
      return {
        baseOptions: { modelAssetPath: 'models/pose_landmarker_lite.task', delegate: delegate },
        runningMode: 'VIDEO',
        numPoses: 1
      };
    }
    try {
      landmarker = await mod.PoseLandmarker.createFromOptions(vision, opsi('GPU'));
    } catch (e) {
      landmarker = await mod.PoseLandmarker.createFromOptions(vision, opsi('CPU'));
    }
    return landmarker;
  }

  function pesanKu(t) { pesan = t; pesanSampai = Date.now() + 6000; info(t); }

  async function bukaStream() {
    function vid(pakaiLensa) {
      var v = { width: { ideal: 640 }, height: { ideal: 480 } };
      if (pakaiLensa && CFG.hadap === 'environment' && lensaId) v.deviceId = { exact: lensaId };
      else v.facingMode = CFG.hadap;
      return v;
    }
    try {
      return await navigator.mediaDevices.getUserMedia({ video: vid(true), audio: false });
    } catch (e) {
      if (!lensaId) throw e;
      lensaId = null; // lensa tersimpan tidak ada lagi: pakai bawaan
      return navigator.mediaDevices.getUserMedia({ video: vid(false), audio: false });
    }
  }

  // Zoom keluar (0,5x) kalau kamera menyediakannya lewat zoom < 1
  async function terapkanZoom() {
    try {
      var tr = stream.getVideoTracks()[0];
      var cap = tr.getCapabilities ? tr.getCapabilities() : null;
      if (cap && cap.zoom && cap.zoom.min < 1) {
        await tr.applyConstraints({ advanced: [{ zoom: zoomLebar ? cap.zoom.min : 1 }] });
      }
    } catch (e) { /* abaikan */ }
  }

  function tampilLebar() {
    if (elLebar) elLebar.setAttribute('aria-pressed', String(zoomLebar || (!!lensaId && CFG.hadap === 'environment')));
  }

  // Tombol Lebar 0,5x: zoom keluar kalau bisa, kalau tidak ganti ke lensa belakang berikutnya
  async function lebar() {
    if (sibuk) return;
    if (!aktif) { pesanKu('Buka kamera dulu, lalu pilih Lebar.'); return; }
    if (hitungAktif) { pesanKu('Ganti lensa sebelum Mulai sholat.'); return; }
    var tr = stream.getVideoTracks()[0];
    var cap = tr && tr.getCapabilities ? tr.getCapabilities() : null;
    if (cap && cap.zoom && cap.zoom.min < 1) {
      zoomLebar = !zoomLebar;
      await terapkanZoom();
      tampilLebar();
      pesanKu(zoomLebar ? 'Zoom ' + cap.zoom.min + 'x aktif.' : 'Zoom normal.');
      return;
    }
    if (CFG.hadap !== 'environment') { pesanKu('Lensa lebar ada di kamera belakang. Pilih Belakang dulu.'); return; }
    var dev = [];
    try {
      dev = (await navigator.mediaDevices.enumerateDevices()).filter(function (d) {
        return d.kind === 'videoinput' && /back|rear|belakang|environment/i.test(d.label);
      });
    } catch (e) { /* abaikan */ }
    if (dev.length < 2) { pesanKu('HP ini hanya memberi satu lensa belakang ke aplikasi.'); return; }
    var i = -1;
    dev.forEach(function (d, n) { if (d.deviceId === lensaId) i = n; });
    var berikut = i + 1;
    lensaId = berikut < dev.length ? dev[berikut].deviceId : null; // setelah lensa terakhir kembali ke bawaan
    try { if (lensaId) localStorage.setItem('hitung-rakaat:lensa', lensaId); else localStorage.removeItem('hitung-rakaat:lensa'); } catch (e) { /* abaikan */ }
    berhenti();
    await alihkan();
    tampilLebar();
    pesanKu(lensaId ? 'Lensa ' + (berikut + 1) + ' dari ' + dev.length + ': ' + dev[berikut].label : 'Lensa bawaan.');
  }

  async function mulai() {
    elMuat.hidden = false;
    try { await mulaiInti(); } finally { elMuat.hidden = true; }
  }

  async function mulaiInti() {
    clearTimeout(timerMati);
    tampilkanBox(false);
    info('Menyiapkan kamera dan model...');
    debug('');

    try {
      await muatModel();
    } catch (e) {
      info('Mode kamera belum siap: file model tidak ditemukan. Lihat README bagian "Mode kamera". Hitung manual tetap bisa dipakai.');
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      info('Kamera tidak didukung di sini. Pakai APK, atau buka lewat localhost / https.');
      return;
    }

    try {
      stream = await bukaStream();
    } catch (e) {
      info('Izin kamera ditolak atau kamera tidak tersedia. Izinkan kamera di pengaturan aplikasi.');
      return;
    }

    elVideo.srcObject = stream;
    try { await elVideo.play(); } catch (e) { /* abaikan */ }
    elLayar.classList.toggle('cermin', CFG.hadap === 'user');
    await terapkanZoom();
    tampilLebar();

    kandidat = null;
    sejak = 0;
    stabil = null;
    nullSejak = 0;
    terakhirValid = 0;
    halus = null;
    HIT.reset();
    lastVideoTime = -1;
    aktif = true;

    tampilkanBox(true);
    tampilan(true);
    info('Atur HP supaya seluruh badan terlihat dari samping. Ketuk Mulai sholat kalau sudah siap.');
    postur('cari', 'Mencari badan');
    rafId = requestAnimationFrame(loop);
  }

  function berhenti() {
    aktif = false;
    cancelAnimationFrame(rafId);
    clearTimeout(timerMati);
    if (stream) {
      stream.getTracks().forEach(function (t) { t.stop(); });
      stream = null;
    }
    elVideo.srcObject = null;
    ctx.clearRect(0, 0, elOverlay.width, elOverlay.height);
    elBox.hidden = true;
    tampilan(false);
  }

  async function alihkan() {
    if (window.Suara) window.Suara.buka(); // izinkan suara (ketukan pengguna)
    if (sibuk) return;
    if (aktif) { berhenti(); return; }
    sibuk = true;
    elBtn.disabled = true;
    try { await mulai(); } finally { sibuk = false; elBtn.disabled = false; }
  }

  function loop(now) {
    if (!aktif) return;
    rafId = requestAnimationFrame(loop);
    if (now - lastTime < 1000 / CFG.fps) return;
    lastTime = now;
    if (elVideo.readyState < 2 || elVideo.currentTime === lastVideoTime) return;
    lastVideoTime = elVideo.currentTime;

    var hasil;
    try { hasil = landmarker.detectForVideo(elVideo, now); } catch (e) { return; }
    var lm = hasil && hasil.landmarks && hasil.landmarks[0];
    analisis(lm, now);
  }

  function rata(lm, p) {
    return ((lm[p.s].visibility || 0) + (lm[p.h].visibility || 0) +
            (lm[p.k].visibility || 0) + (lm[p.a].visibility || 0)) / 4;
  }

  function pilihSisi(lm) {
    var vk = rata(lm, SISI.kiri);
    var vn = rata(lm, SISI.kanan);
    return vk >= vn ? { idx: SISI.kiri, vis: vk } : { idx: SISI.kanan, vis: vn };
  }

  function klasifikasi(sudut, pinggul, kepala) {
    var rp = CFG.rukuPinggul, bp = CFG.berdiriPinggul, dp = CFG.dudukPinggul;
    if (basePing) { bp = 0.8 * basePing; rp = 0.7 * basePing; dp = 0.6 * basePing; } // relatif terhadap tinggi berdiri kamu
    if (kepala < CFG.sujudKepala) return 'sujud';
    if (sudut > CFG.rukuSudut && pinggul > rp) return 'ruku';
    if (sudut < CFG.berdiriSudut && pinggul > bp) return 'berdiri';
    if (sudut < CFG.dudukSudut && pinggul < dp) return 'duduk';
    if (sudut >= 45 && pinggul < dp * 0.9) return 'sujud'; // badan condong dan pinggul rendah
    return null; // sedang transisi
  }

  function gambar(lm, p, W, H) {
    var warna = getComputedStyle(document.body).getPropertyValue('--accent').trim() || '#ffffff';
    var urut = [p.s, p.h, p.k, p.a];
    ctx.lineWidth = Math.max(3, W / 120);
    ctx.strokeStyle = warna;
    ctx.fillStyle = warna;
    ctx.beginPath();
    urut.forEach(function (i, j) {
      var x = lm[i].x * W;
      var y = lm[i].y * H;
      if (j === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
    urut.concat([0]).forEach(function (i) {
      ctx.beginPath();
      ctx.arc(lm[i].x * W, lm[i].y * H, ctx.lineWidth * 1.6, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Ukuran dari satu sisi badan (bahu, pinggul, kaki, kepala)
  function ukur(lm, p, W, Ht) {
    var s = lm[p.s], h = lm[p.h], a = lm[p.a];
    var kp = lm[0];
    var ear = lm[p === SISI.kiri ? 7 : 8];
    if ((kp.visibility || 0) < 0.3 && ear && (ear.visibility || 0) > (kp.visibility || 0)) kp = ear;
    var panjang = Math.hypot((s.x - h.x) * W, (s.y - h.y) * Ht);
    if (panjang < 20) return null;
    return {
      w: rata(lm, p),
      sudut: Math.atan2(Math.abs(s.x - h.x) * W, -(s.y - h.y) * Ht) * 180 / Math.PI, // 0 = tegak, 90 = mendatar
      pinggul: (a.y - h.y) * Ht / panjang,
      kepala: (a.y - kp.y) * Ht / panjang
    };
  }

  // Gabung kedua sisi (diberi bobot sesuai keterlihatan) supaya lebih stabil
  function gabung(lm, W, Ht) {
    var ada = [ukur(lm, SISI.kiri, W, Ht), ukur(lm, SISI.kanan, W, Ht)].filter(function (x) {
      return x && x.w >= CFG.minTerlihat;
    });
    if (!ada.length) return null;
    var tw = 0, r = { sudut: 0, pinggul: 0, kepala: 0, vis: 0 };
    ada.forEach(function (x) {
      tw += x.w; r.vis += x.w;
      r.sudut += x.sudut * x.w; r.pinggul += x.pinggul * x.w; r.kepala += x.kepala * x.w;
    });
    r.sudut /= tw; r.pinggul /= tw; r.kepala /= tw; r.vis /= ada.length;
    return r;
  }

  function halusi(m) {
    if (!halus) { halus = { sudut: m.sudut, pinggul: m.pinggul, kepala: m.kepala }; return halus; }
    var a = CFG.alfa;
    halus.sudut += a * (m.sudut - halus.sudut);
    halus.pinggul += a * (m.pinggul - halus.pinggul);
    halus.kepala += a * (m.kepala - halus.kepala);
    return halus;
  }

  // 2,5 detik pertama setelah Mulai sholat: ukur tinggi pinggul saat berdiri tegak
  function kalibrasi(m, now) {
    if (!kalib) return;
    if (!kalib.t0) kalib.t0 = now;
    if (m.sudut < 35 && m.kepala > 1.8 && m.pinggul > 1.0) kalib.p.push(m.pinggul);
    if (now - kalib.t0 >= 2500) {
      if (kalib.p.length >= 8) {
        kalib.p.sort(function (x, y) { return x - y; });
        var med = kalib.p[Math.floor(kalib.p.length / 2)];
        if (med > 0.9 && med < 3.5) basePing = med;
        skala = med / 1.8;
      }
      kalib = null;
    }
  }

  function analisis(lm, now) {
    var ok = analisis2(lm, now);
    if (ok) {
      // badan sempat hilang lama: gerakan di antaranya tidak terlihat
      if (terakhirValid && now - terakhirValid > 1200 && hitungAktif) {
        HIT.gap();
        stabil = null; kandidat = null; halus = null;
      }
      terakhirValid = now;
    }
    if (hitungAktif) HIT.tik(now);
  }

  function analisis2(lm, now) {
    var W = elVideo.videoWidth;
    var Ht = elVideo.videoHeight;
    if (elOverlay.width !== W || elOverlay.height !== Ht) {
      elOverlay.width = W;
      elOverlay.height = Ht;
    }
    ctx.clearRect(0, 0, W, Ht);

    if (!lm) {
      info('Badan belum terlihat. Geser HP atau mundur sedikit.');
      postur('cari', 'Mencari badan');
      debug('');
      return false;
    }

    var pk = rata(lm, SISI.kiri) >= rata(lm, SISI.kanan) ? SISI.kiri : SISI.kanan;
    gambar(lm, pk, W, Ht);

    var g = gabung(lm, W, Ht);
    if (!g) {
      info('Badan belum terlihat utuh dari samping. Geser HP atau mundur sedikit.');
      postur('cari', 'Badan belum utuh');
      debug('');
      return false;
    }

    var m = halusi(g);
    if (hitungAktif) kalibrasi(m, now);
    var label = klasifikasi(m.sudut, m.pinggul, m.kepala);
    info(Date.now() < pesanSampai ? pesan : (kalib ? 'Berdiri tegak 2 detik untuk kalibrasi, lalu takbir.' : ''));
    postur(label || 'pindah', label || 'Berpindah');
    debug('sudut ' + Math.round(m.sudut) + '  pinggul ' + m.pinggul.toFixed(1) +
          '  kepala ' + m.kepala.toFixed(1) + '  sujud ' + HIT.sujud() + '/2  dasar ' + (basePing ? basePing.toFixed(1) : '-'));
    proses(label, now);
    return true;
  }

  // Gerakan baru dianggap sah kalau bertahan beberapa saat (anti goyang)
  function proses(label, now) {
    if (label === null) {
      if (!nullSejak) nullSejak = now;
      if (now - nullSejak > 250) kandidat = null; // jeda panjang: mulai hitung lagi
      return;
    }
    nullSejak = 0;
    if (label !== kandidat) {
      kandidat = label;
      sejak = now;
      return;
    }
    if (label !== stabil && now - sejak >= (CFG.tahan[label] || 350)) {
      stabil = label;
      saatStabil(label, now);
    }
  }

  function saatStabil(label, now) {
    var R = window.Rakaat;
    if (!R || !hitungAktif) return; // sebelum Mulai sholat: hanya tampil, tidak menghitung
    if (window.Riwayat) window.Riwayat.postur(label);
    HIT.masuk(label, now);
    // Setelah selesai, kamera tetap berjaga 1 menit untuk mendeteksi rakaat berlebih
    if (R.selesai()) {
      clearTimeout(timerMati);
      timerMati = setTimeout(berhenti, 60000);
    }
  }

  function perbaruiMulaiS() {
    if (elMulaiS) {
      elMulaiS.textContent = hitungAktif ? 'Berhenti hitung' : 'Mulai sholat';
      elMulaiS.setAttribute('aria-pressed', String(hitungAktif));
    }
    document.body.classList.toggle('sholat-jalan', hitungAktif);
    if (window.Rakaat) window.Rakaat.segarkan();
  }

  function hentiSholat() {
    hitungAktif = false; kalib = null; HIT.reset();
    if (window.Riwayat) window.Riwayat.batal();
    perbaruiMulaiS();
  }

  // Tombol Mulai sholat: buka kamera kalau belum, lalu mulai menghitung
  async function mulaiSholat() {
    if (window.Suara) window.Suara.buka();
    if (sibuk) return;
    if (hitungAktif) { hentiSholat(); return; }
    if (!aktif) {
      sibuk = true; elBtn.disabled = true; elMulaiS.disabled = true;
      try { await mulai(); } finally { sibuk = false; elBtn.disabled = false; elMulaiS.disabled = false; }
      if (!aktif) return;
    }
    if (window.Rakaat && window.Rakaat.ulang) window.Rakaat.ulang();
    HIT.reset(); halus = null; skala = 1; basePing = null; kalib = { t0: 0, p: [] };
    stabil = null; kandidat = null; terakhirValid = 0;
    clearTimeout(timerMati);
    if (window.Riwayat) window.Riwayat.batal();
    hitungAktif = true;
    if (window.Suara && window.Suara.mulai) window.Suara.mulai();
    perbaruiMulaiS();
  }

  function resetSiklus() { HIT.reset(); }

  function tampilHadap() {
    elDepan.setAttribute('aria-pressed', String(CFG.hadap === 'user'));
    elBelakang.setAttribute('aria-pressed', String(CFG.hadap === 'environment'));
  }

  async function pilihHadap(h) {
    if (CFG.hadap === h || sibuk) return;
    CFG.hadap = h;
    try { localStorage.setItem('hitung-rakaat:hadap', h); } catch (e) { /* abaikan */ }
    tampilHadap();
    if (aktif) {
      berhenti();
      await alihkan();
    }
  }

  elDepan.addEventListener('click', function () { pilihHadap('user'); });
  elBelakang.addEventListener('click', function () { pilihHadap('environment'); });
  if (elLebar) elLebar.addEventListener('click', lebar);
  tampilHadap();

  elBtn.addEventListener('click', alihkan);
  elMulaiS.addEventListener('click', mulaiSholat);
  perbaruiMulaiS();
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && aktif) berhenti();
  });

  window.Kamera = {
    alihkan: alihkan,
    mulaiSholat: mulaiSholat,
    resetSiklus: resetSiklus,
    _proses: proses,
    _klasifikasi: klasifikasi
  };
})();
