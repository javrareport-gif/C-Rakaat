(function () {
  'use strict';

  var CFG = {
    fps: 15,            // frame yang dianalisis per detik
    jedaSiap: 5000,     // waktu 5 detik jalan dari HP ke sajadah setelah ketuk Mulai sholat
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
  var elCanvasNative = document.getElementById('canvasNative');
  var ctxNative = elCanvasNative ? elCanvasNative.getContext('2d') : null;
  var elOverlay = document.getElementById('overlay');
  var elInfo = document.getElementById('infoKamera');
  var elDebug = document.getElementById('debugKamera');
  var elPostur = document.getElementById('postur');
  var elTeksPostur = document.getElementById('teksPostur');
  var elTasbihSujud = document.getElementById('tasbihSujud');
  var elDepan = document.getElementById('hadapDepan');
  var elBelakang = document.getElementById('hadapBelakang');
  var ctx = elOverlay.getContext('2d');

  var landmarker = null;
  var stream = null;
  var nativeInfo = null; // { zoomMin, zoomMax, hasTorch, hasUltraWide } saat pakai Camera2 native
  var nativeListener = null;
  var nativeImg = new Image();
  var nativeFrameSeq = 0;
  var lastNativeSeq = -1;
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
  var elLblMulai = document.getElementById('lblMulaiSholat');
  var hitungAktif = false; // true setelah tombol Mulai sholat ditekan
  var siapSampai = 0;      // masa jeda jalan ke sajadah (deteksi belum menghitung)
  var timerSiap = 0;
  var intervalSiap = 0;
  var terakhirValid = 0;
  var elZoomPod = document.getElementById('zoomPod');
  var elZoomBar = document.getElementById('zoomBar');
  var elFlash = document.getElementById('btnFlash');
  var lensaId = null, zoomNilai = 1, flashAktif = false, pesan = '', pesanSampai = 0;
  try {
    lensaId = localStorage.getItem('hitung-rakaat:lensa') || null;
    var zSimpan = parseFloat(localStorage.getItem('hitung-rakaat:zoom'));
    if (zSimpan > 0) zoomNilai = zSimpan;
  } catch (e) { /* abaikan */ }

  function info(t) { elInfo.textContent = t; }
  function debug(t) { elDebug.textContent = t; }

  function postur(kode, teks) {
    elPostur.setAttribute('data-postur', kode);
    elTeksPostur.textContent = teks;
  }

  function perbaruiSujudUI() {
    if (elTasbihSujud) elTasbihSujud.setAttribute('data-sujud', String(HIT.sujud()));
  }

  function tampilan(on) {
    elBtn.setAttribute('aria-pressed', String(on));
    document.getElementById('lblKamera').textContent = on ? 'Tutup' : 'Kamera';
    document.body.classList.toggle('kamera-on', on);
    if (!on) { postur('', 'Kamera mati'); hentiSholat(); perbaruiSujudUI(); }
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
        numPoses: 1,
        minPoseDetectionConfidence: 0.62,
        minPosePresenceConfidence: 0.62,
        minTrackingConfidence: 0.62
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

  function nativePlugin() {
    var C = window.Capacitor;
    return (C && C.Plugins && C.Plugins.KameraAsli) || null;
  }

  function formatZoom(z) {
    var r = Math.round(z * 10) / 10;
    return (Number.isInteger(r) ? String(r) : String(r).replace('.', ',')) + '×';
  }

  // Hitung daftar preset zoom adaptif sesuai rentang kemampuan kamera HP (mis. 0,6x..5x)
  function hitungPresetZoom(minZ, maxZ) {
    var daftar = [];
    function tambahUnik(v) {
      var r = Math.round(v * 10) / 10;
      if (r < minZ - 0.01 || r > maxZ + 0.01) return;
      for (var i = 0; i < daftar.length; i++) {
        if (Math.abs(daftar[i] - r) < 0.08) return;
      }
      daftar.push(r);
    }
    if (minZ < 0.95) tambahUnik(minZ);
    tambahUnik(1);
    if (maxZ >= 2) tambahUnik(2);
    if (maxZ >= 3) tambahUnik(3);
    if (maxZ >= 4.5) tambahUnik(Math.min(5, maxZ));
    if (maxZ > 5.5) tambahUnik(maxZ);
    if (!daftar.length) daftar.push(Math.round(minZ * 10) / 10);
    return daftar.sort(function (a, b) { return a - b; });
  }

  async function terapkanZoom(z) {
    var np = nativePlugin();
    if (np && nativeInfo) {
      try {
        var clamped = Math.max(nativeInfo.zoomMin, Math.min(nativeInfo.zoomMax, z));
        await np.setZoom({ zoom: clamped });
        zoomNilai = Math.round(clamped * 10) / 10;
        try { localStorage.setItem('hitung-rakaat:zoom', String(zoomNilai)); } catch (e) { /* abaikan */ }
      } catch (e) { /* abaikan */ }
      perbaruiZoomBar();
      return;
    }
    try {
      if (!stream) return;
      var tr = stream.getVideoTracks()[0];
      var cap = tr && tr.getCapabilities ? tr.getCapabilities() : null;
      if (!cap || !cap.zoom) return;
      var target = Math.max(cap.zoom.min, Math.min(cap.zoom.max, z));
      await tr.applyConstraints({ advanced: [{ zoom: target }] });
      zoomNilai = Math.round(target * 10) / 10;
      try { localStorage.setItem('hitung-rakaat:zoom', String(zoomNilai)); } catch (e) { /* abaikan */ }
    } catch (e) { /* abaikan */ }
    perbaruiZoomBar();
  }

  function perbaruiZoomBar() {
    if (!elZoomBar) return;
    var btns = elZoomBar.querySelectorAll('button[data-z]');
    for (var i = 0; i < btns.length; i++) {
      var v = parseFloat(btns[i].getAttribute('data-z'));
      btns[i].setAttribute('aria-pressed', String(Math.abs(v - zoomNilai) < 0.08));
    }
  }

  async function bangunZoomBar() {
    if (!elZoomBar) return;
    if (!stream && !nativeInfo) return;
    elZoomBar.innerHTML = '';

    var zMin = 1, zMax = 1, adaZoom = false;
    var cap = null;
    if (nativeInfo) {
      zMin = nativeInfo.zoomMin || 1;
      zMax = nativeInfo.zoomMax || 1;
      adaZoom = zMax > zMin + 0.05;
    } else if (stream) {
      var tr = stream.getVideoTracks()[0];
      cap = tr && tr.getCapabilities ? tr.getCapabilities() : null;
      if (cap && cap.zoom && cap.zoom.max > cap.zoom.min) {
        zMin = cap.zoom.min;
        zMax = cap.zoom.max;
        adaZoom = true;
      }
    }
    var adaTombol = false;

    if (adaZoom) {
      var presets = hitungPresetZoom(zMin, zMax);
      zoomNilai = Math.max(zMin, Math.min(zMax, zoomNilai));
      if (presets.length > 1 || presets[0] < 0.95) {
        presets.forEach(function (v) {
          var b = document.createElement('button');
          b.type = 'button';
          b.setAttribute('data-z', String(v));
          b.textContent = formatZoom(v);
          b.addEventListener('click', function () { terapkanZoom(v); });
          elZoomBar.appendChild(b);
          adaTombol = true;
        });
      }
      await terapkanZoom(zoomNilai);
    }

    // Fallback multi-lensa WebView (hanya jika tidak pakai Camera2 native)
    if (!nativeInfo && CFG.hadap === 'environment' && (!adaZoom || zMin >= 0.95)) {
      var dev = [];
      try {
        var semua = (await navigator.mediaDevices.enumerateDevices()).filter(function (d) {
          return d.kind === 'videoinput';
        });
        dev = semua.filter(function (d) {
          return !/front|depan|user|selfie/i.test(d.label || '');
        });
        if (dev.length < 2 && semua.length >= 3) dev = semua;
      } catch (e) { /* abaikan */ }
      if (dev.length >= 2) {
        var bLensa = document.createElement('button');
        bLensa.type = 'button';
        bLensa.className = 'lensa-pil';
        bLensa.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.2"/></svg><span>' + (lensaId ? 'Ganti lensa (' + dev.length + ')' : 'Lensa 0,5–0,6× (' + dev.length + ')') + '</span>';
        bLensa.setAttribute('aria-pressed', String(!!lensaId));
        bLensa.addEventListener('click', function () { gantiLensa(dev); });
        elZoomBar.appendChild(bLensa);
        adaTombol = true;
      }
    }
    if (!adaTombol && CFG.hadap === 'environment') {
      var infoZ = document.createElement('span');
      infoZ.className = 'zoom-info';
      infoZ.textContent = '1× (WebView HP hanya buka 1 lensa)';
      elZoomBar.appendChild(infoZ);
      adaTombol = true;
    }
    elZoomBar.hidden = !adaTombol;
    if (elZoomPod) elZoomPod.hidden = !adaTombol;
  }

  async function gantiLensa(dev) {
    if (sibuk || !aktif) return;
    if (hitungAktif) { pesanKu('Ganti lensa sebelum Mulai sholat.'); return; }
    var i = -1;
    dev.forEach(function (d, n) { if (d.deviceId === lensaId) i = n; });
    var berikut = i + 1;
    lensaId = berikut < dev.length ? dev[berikut].deviceId : null;
    try { if (lensaId) localStorage.setItem('hitung-rakaat:lensa', lensaId); else localStorage.removeItem('hitung-rakaat:lensa'); } catch (e) { /* abaikan */ }
    berhenti();
    await alihkan();
    pesanKu(lensaId ? 'Lensa ' + (berikut + 1) + ' dari ' + dev.length + ': ' + dev[berikut].label : 'Lensa bawaan.');
  }

  function tampilFlash() {
    if (elFlash) elFlash.setAttribute('aria-pressed', String(flashAktif));
    document.body.classList.toggle('flash-layar', flashAktif && aktif && CFG.hadap === 'user');
  }

  async function terapkanFlash() {
    if (!aktif) { tampilFlash(); return; }
    var np = nativePlugin();
    if (np && nativeInfo) {
      if (nativeInfo.hasTorch) {
        try {
          await np.setFlash({ on: flashAktif });
          document.body.classList.remove('flash-layar');
          tampilFlash();
          return;
        } catch (e) { /* lanjut ke fallback */ }
      }
      if (CFG.hadap === 'user') {
        tampilFlash();
        if (flashAktif) pesanKu('Cahaya layar aktif (kamera depan tidak punya LED).');
      } else if (flashAktif) {
        flashAktif = false;
        tampilFlash();
        pesanKu('Flash LED tidak tersedia di kamera ini.');
      }
      return;
    }
    if (!stream) { tampilFlash(); return; }
    var tr = stream.getVideoTracks()[0];
    var cap = tr && tr.getCapabilities ? tr.getCapabilities() : null;
    if (cap && cap.torch) {
      try {
        await tr.applyConstraints({ advanced: [{ torch: flashAktif }] });
        document.body.classList.remove('flash-layar');
        tampilFlash();
        return;
      } catch (e) { /* lanjut ke fallback */ }
    }
    if (CFG.hadap === 'user') {
      tampilFlash();
      if (flashAktif) pesanKu('Cahaya layar aktif (kamera depan tidak punya LED).');
    } else if (flashAktif) {
      flashAktif = false;
      tampilFlash();
      pesanKu('HP ini tidak mendukung kontrol flash LED dari aplikasi.');
    }
  }

  async function alihkanFlash() {
    if (!aktif) { pesanKu('Buka kamera dulu untuk menyalakan flash.'); return; }
    flashAktif = !flashAktif;
    await terapkanFlash();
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

    var np = nativePlugin();
    if (np && elCanvasNative && ctxNative) {
      try {
        nativeFrameSeq = 0;
        lastNativeSeq = -1;
        nativeImg.onload = function () {
          if (!aktif) return;
          if (elCanvasNative.width !== nativeImg.naturalWidth || elCanvasNative.height !== nativeImg.naturalHeight) {
            elCanvasNative.width = nativeImg.naturalWidth;
            elCanvasNative.height = nativeImg.naturalHeight;
          }
          ctxNative.drawImage(nativeImg, 0, 0);
          nativeFrameSeq += 1;
        };
        if (nativeListener && nativeListener.remove) { try { nativeListener.remove(); } catch (e) {} }
        nativeListener = await np.addListener('frame', function (ev) {
          if (aktif && ev && ev.dataUrl) nativeImg.src = ev.dataUrl;
        });
        nativeInfo = await np.mulai({ facing: CFG.hadap });
        elVideo.hidden = true;
        elCanvasNative.hidden = false;
        elLayar.classList.remove('cermin');
      } catch (e) {
        nativeInfo = null;
        info('Izin kamera ditolak atau kamera native gagal dibuka.');
        return;
      }
    } else {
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

      if (elCanvasNative) elCanvasNative.hidden = true;
      elVideo.hidden = false;
      elVideo.srcObject = stream;
      try { await elVideo.play(); } catch (e) { /* abaikan */ }
      elLayar.classList.toggle('cermin', CFG.hadap === 'user');
    }

    await bangunZoomBar();
    if (nativeInfo && nativeInfo.camDebug) debug('cam: ' + nativeInfo.camDebug);
    if (!nativeInfo) setTimeout(function () { if (aktif && stream) bangunZoomBar(); }, 300);

    POSE.reset();
    HIT.reset();
    terakhirValid = 0;
    lastVideoTime = -1;
    aktif = true;
    if (flashAktif) await terapkanFlash();

    tampilkanBox(true);
    tampilan(true);
    info('Atur HP supaya seluruh badan terlihat dari samping. Ketuk Mulai sholat kalau sudah siap.');
    postur('cari', 'Mencari badan');
    rafId = requestAnimationFrame(loop);
  }

  function berhenti() {
    aktif = false;
    flashAktif = false;
    tampilFlash();
    cancelAnimationFrame(rafId);
    clearTimeout(timerMati);
    var np = nativePlugin();
    if (nativeInfo && np) {
      try { np.berhenti(); } catch (e) { /* abaikan */ }
      nativeInfo = null;
    }
    if (nativeListener && nativeListener.remove) {
      try { nativeListener.remove(); } catch (e) { /* abaikan */ }
      nativeListener = null;
    }
    if (stream) {
      stream.getTracks().forEach(function (t) {
        try { t.applyConstraints({ advanced: [{ torch: false }] }); } catch (e) { /* abaikan */ }
        t.stop();
      });
      stream = null;
    }
    if (elZoomBar) { elZoomBar.hidden = true; elZoomBar.innerHTML = ''; }
    if (elZoomPod) elZoomPod.hidden = true;
    if (elCanvasNative) elCanvasNative.hidden = true;
    elVideo.hidden = false;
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

    var sumber = null;
    if (nativeInfo && elCanvasNative) {
      if (elCanvasNative.width < 2 || nativeFrameSeq === lastNativeSeq) return;
      lastNativeSeq = nativeFrameSeq;
      sumber = elCanvasNative;
    } else {
      if (elVideo.readyState < 2 || elVideo.currentTime === lastVideoTime) return;
      lastVideoTime = elVideo.currentTime;
      sumber = elVideo;
    }

    var hasil;
    try { hasil = landmarker.detectForVideo(sumber, now); } catch (e) { return; }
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
    if (hitungAktif && Date.now() >= siapSampai) HIT.tik(now);
  }

  function analisis2(lm, lm3, now) {
    var W = nativeInfo && elCanvasNative ? elCanvasNative.width : elVideo.videoWidth;
    var Ht = nativeInfo && elCanvasNative ? elCanvasNative.height : elVideo.videoHeight;
    if (elOverlay.width !== W || elOverlay.height !== Ht) {
      elOverlay.width = W;
      elOverlay.height = Ht;
    }
    ctx.clearRect(0, 0, W, Ht);

    if (!lm) {
      info('Badan belum terlihat. Geser HP atau mundur sedikit.');
      postur('cari', 'Mencari badan');
      debug(nativeInfo && nativeInfo.camDebug ? 'cam: ' + nativeInfo.camDebug : '');
      return false;
    }

    var pk = rata(lm, SISI.kiri) >= rata(lm, SISI.kanan) ? SISI.kiri : SISI.kanan;
    gambar(lm, pk, W, Ht);

    var sedangJeda = hitungAktif && Date.now() < siapSampai;
    if (sedangJeda) {
      var sisa = Math.max(1, Math.ceil((siapSampai - Date.now()) / 1000));
      info('Menuju sajadah... deteksi aktif dalam ' + sisa + ' detik.');
      postur('cari', 'Siap-siap ' + sisa + ' dtk');
      debug(nativeInfo && nativeInfo.camDebug ? 'cam: ' + nativeInfo.camDebug : '');
      return true;
    }

    var res = POSE.prosesFrame(lm, lm3, W, Ht, now);
    if (!res.valid) {
      info('Badan belum terlihat utuh dari samping. Geser HP atau mundur sedikit.');
      postur('cari', 'Badan belum utuh');
      debug(nativeInfo && nativeInfo.camDebug ? 'cam: ' + nativeInfo.camDebug : '');
      return false;
    }

    var mt = res.metrik;
    info(Date.now() < pesanSampai ? pesan : (res.kalibrasi ? 'Berdiri tegak 1,5 detik untuk kalibrasi, lalu takbir.' : ''));
    postur(res.label || 'pindah', res.label || 'Berpindah');
    debug('sudut ' + Math.round(mt.sudut) + (res.pakai3D ? '°3D' : '°2D') +
          '  turun ' + mt.hipDrop.toFixed(1) + '  kep ' + mt.headRelHip.toFixed(1) +
          '  sujud ' + HIT.sujud() + '/2' + (mt.terkalibrasi ? '  OK' : '  kalib') +
          (nativeInfo && nativeInfo.camDebug ? '  [' + nativeInfo.camDebug + ']' : ''));
    if (res.berubah && res.stabil) saatStabil(res.stabil, now);
    perbaruiSujudUI();
    return true;
  }

  function saatStabil(label, now) {
    var R = window.Rakaat;
    if (!R || !hitungAktif || Date.now() < siapSampai) return; // selama jeda jalan ke sajadah: tidak menghitung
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
      if (elLblMulai) elLblMulai.textContent = hitungAktif ? 'Berhenti hitung' : 'Mulai sholat';
      else elMulaiS.textContent = hitungAktif ? 'Berhenti hitung' : 'Mulai sholat';
      elMulaiS.setAttribute('aria-pressed', String(hitungAktif));
    }
    document.body.classList.toggle('sholat-jalan', hitungAktif);
    if (window.Rakaat) window.Rakaat.segarkan();
  }

  function bersihkanTimerSiap() {
    clearTimeout(timerSiap);
    clearInterval(intervalSiap);
    siapSampai = 0;
  }

  function hentiSholat() {
    bersihkanTimerSiap();
    hitungAktif = false; POSE.reset(); HIT.reset();
    perbaruiSujudUI();
    if (window.Riwayat) window.Riwayat.batal();
    perbaruiMulaiS();
  }

  // Tombol Mulai sholat: buka kamera kalau belum, beri jeda 5 detik jalan ke sajadah, lalu mulai menghitung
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
    bersihkanTimerSiap();
    POSE.reset(); HIT.reset();
    perbaruiSujudUI();
    terakhirValid = 0;
    clearTimeout(timerMati);
    if (window.Riwayat) window.Riwayat.batal();
    hitungAktif = true;
    siapSampai = Date.now() + CFG.jedaSiap;
    perbaruiMulaiS();

    function cetakHitungMundur() {
      if (!hitungAktif || Date.now() >= siapSampai) return;
      var s = Math.max(1, Math.ceil((siapSampai - Date.now()) / 1000));
      info('Menuju sajadah... deteksi aktif dalam ' + s + ' detik.');
      postur('cari', 'Siap-siap ' + s + ' dtk');
    }
    cetakHitungMundur();
    intervalSiap = setInterval(cetakHitungMundur, 400);
    timerSiap = setTimeout(function () {
      clearInterval(intervalSiap);
      if (!hitungAktif) return;
      siapSampai = 0;
      POSE.reset();
      HIT.reset();
      terakhirValid = 0;
      if (window.Suara && window.Suara.mulai) window.Suara.mulai();
      info('Deteksi aktif. Berdiri tegak untuk kalibrasi, lalu takbir.');
    }, CFG.jedaSiap);
  }

  function resetSiklus() { HIT.reset(); perbaruiSujudUI(); }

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
  if (elFlash) elFlash.addEventListener('click', alihkanFlash);
  tampilHadap();
  tampilFlash();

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
