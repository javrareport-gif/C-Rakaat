(function () {
  'use strict';

  var CFG = {
    fps: 15,            // frame yang dianalisis per detik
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

  var POSE = window.Pose.buatPengenal();
  var HIT = window.Hitungan.buat({
    tambah: function (x) { window.Rakaat.tambah(x); },
    selesai: function () { return window.Rakaat.selesai(); },
    melebihi: function () { window.Rakaat.melebihi(); }
  });
  var elMulaiS = document.getElementById('btnMulaiSholat');
  var hitungAktif = false; // true setelah tombol Mulai sholat ditekan
  var terakhirValid = 0;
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
        baseOptions: { modelAssetPath: 'models/pose_landmarker_full.task', delegate: delegate },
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

    POSE.reset();
    HIT.reset();
    terakhirValid = 0;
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
    var lm3 = hasil && hasil.worldLandmarks && hasil.worldLandmarks[0];
    analisis(lm, lm3, now);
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

  function gambar(lm, p, W, H) {
    var warna = getComputedStyle(document.body).getPropertyValue('--accent').trim() || '#ffffff';
    var urut = [p.s, p.h, p.k, p.a].filter(function (i) {
      return lm[i] && (lm[i].visibility || 0) >= 0.25;
    });
    ctx.lineWidth = Math.max(3, W / 120);
    ctx.strokeStyle = warna;
    ctx.fillStyle = warna;
    if (urut.length >= 2) {
      ctx.beginPath();
      urut.forEach(function (i, j) {
        var x = lm[i].x * W;
        var y = lm[i].y * H;
        if (j === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }
    urut.concat([0]).forEach(function (i) {
      if (!lm[i] || (lm[i].visibility || 0) < 0.2) return;
      ctx.beginPath();
      ctx.arc(lm[i].x * W, lm[i].y * H, ctx.lineWidth * 1.6, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function analisis(lm, lm3, now) {
    var ok = analisis2(lm, lm3, now);
    if (ok) {
      // badan sempat hilang cukup lama (>= 4 detik): gerakan di antaranya tidak terlihat
      if (terakhirValid && now - terakhirValid > 4000 && hitungAktif) {
        HIT.gap();
        POSE.gap();
      }
      terakhirValid = now;
    }
    if (hitungAktif) HIT.tik(now);
  }

  function analisis2(lm, lm3, now) {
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

    var res = POSE.prosesFrame(lm, lm3, W, Ht, now);
    if (!res.valid) {
      info('Badan belum terlihat utuh dari samping. Geser HP atau mundur sedikit.');
      postur('cari', 'Badan belum utuh');
      debug('');
      return false;
    }

    var mt = res.metrik;
    info(Date.now() < pesanSampai ? pesan : (res.kalibrasi ? 'Berdiri tegak 1,5 detik untuk kalibrasi, lalu takbir.' : ''));
    postur(res.label || 'pindah', res.label || 'Berpindah');
    debug('sudut ' + Math.round(mt.sudut) + (res.pakai3D ? '°3D' : '°2D') +
          '  turun ' + mt.hipDrop.toFixed(1) + '  kep ' + mt.headRelHip.toFixed(1) +
          '  sujud ' + HIT.sujud() + '/2' + (mt.terkalibrasi ? '  OK' : '  kalib'));
    if (res.berubah && res.stabil) saatStabil(res.stabil, now);
    return true;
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
    hitungAktif = false; POSE.reset(); HIT.reset();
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
    POSE.reset(); HIT.reset();
    terakhirValid = 0;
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
    resetSiklus: resetSiklus
  };
})();
