(function () {
  'use strict';

  // Angka ambang untuk mengenali gerakan. Ini tebakan awal dan perlu
  // disetel dengan kamera asli. Lihat baris "sudut / pinggul / kepala"
  // di layar saat mode kamera aktif untuk membantu menyetelnya.
  var CFG = {
    fps: 12,            // frame yang dianalisis per detik
    tahanMs: 450,       // gerakan harus bertahan segini lama baru dianggap sah
    minTerlihat: 0.5,   // minimal keterlihatan badan (0 sampai 1)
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
  var jumlahSujud = 0;

  function info(t) { elInfo.textContent = t; }
  function debug(t) { elDebug.textContent = t; }

  function postur(kode, teks) {
    elPostur.setAttribute('data-postur', kode);
    elTeksPostur.textContent = teks;
  }

  function tampilan(on) {
    elBtn.setAttribute('aria-pressed', String(on));
    document.getElementById('lblKamera').textContent = on ? 'Stop' : 'Mulai';
    document.body.classList.toggle('kamera-on', on);
    if (!on) postur('', 'Kamera mati');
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
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: CFG.hadap, width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false
      });
    } catch (e) {
      info('Izin kamera ditolak atau kamera tidak tersedia. Izinkan kamera di pengaturan aplikasi.');
      return;
    }

    elVideo.srcObject = stream;
    try { await elVideo.play(); } catch (e) { /* abaikan */ }
    elLayar.classList.toggle('cermin', CFG.hadap === 'user');

    kandidat = null;
    sejak = 0;
    stabil = null;
    jumlahSujud = 0;
    lastVideoTime = -1;
    aktif = true;

    tampilkanBox(true);
    tampilan(true);
    info('Atur HP supaya seluruh badan terlihat dari samping.');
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
    if (kepala < CFG.sujudKepala) return 'sujud';
    if (sudut > CFG.rukuSudut && pinggul > CFG.rukuPinggul) return 'ruku';
    if (sudut < CFG.berdiriSudut && pinggul > CFG.berdiriPinggul) return 'berdiri';
    if (sudut < CFG.dudukSudut && pinggul < CFG.dudukPinggul) return 'duduk';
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

  function analisis(lm, now) {
    var W = elVideo.videoWidth;
    var H = elVideo.videoHeight;
    if (elOverlay.width !== W || elOverlay.height !== H) {
      elOverlay.width = W;
      elOverlay.height = H;
    }
    ctx.clearRect(0, 0, W, H);

    if (!lm) {
      info('Badan belum terlihat. Geser HP atau mundur sedikit.');
      postur('cari', 'Mencari badan');
      debug('');
      return;
    }

    var pilihan = pilihSisi(lm);
    var p = pilihan.idx;
    gambar(lm, p, W, H);

    if (pilihan.vis < CFG.minTerlihat) {
      info('Badan belum terlihat utuh dari samping. Geser HP atau mundur sedikit.');
      postur('cari', 'Badan belum utuh');
      debug('keterlihatan ' + pilihan.vis.toFixed(2));
      return;
    }

    var s = lm[p.s];
    var h = lm[p.h];
    var a = lm[p.a];
    var n = lm[0];

    var panjang = Math.hypot((s.x - h.x) * W, (s.y - h.y) * H); // panjang badan atas
    if (panjang < 20) {
      info('Badan terlalu kecil di layar. Dekatkan HP.');
      return;
    }

    var dx = Math.abs(s.x - h.x) * W;
    var dy = (s.y - h.y) * H;
    var sudut = Math.atan2(dx, -dy) * 180 / Math.PI;  // 0 = tegak, 90 = mendatar
    var pinggul = (a.y - h.y) * H / panjang;          // tinggi pinggul dari kaki
    var kepala = (a.y - n.y) * H / panjang;           // tinggi kepala dari kaki

    var label = klasifikasi(sudut, pinggul, kepala);
    info('');
    postur(label || 'pindah', label || 'Berpindah');
    debug('sudut ' + Math.round(sudut) + '  pinggul ' + pinggul.toFixed(1) +
          '  kepala ' + kepala.toFixed(1) + '  sujud ' + jumlahSujud + '/2');
    proses(label, now);
  }

  // Gerakan baru dianggap sah kalau bertahan beberapa saat (anti goyang)
  function proses(label, now) {
    if (label === null) return;
    if (label !== kandidat) {
      kandidat = label;
      sejak = now;
      return;
    }
    if (label !== stabil && now - sejak >= CFG.tahanMs) {
      stabil = label;
      saatStabil(label);
    }
  }

  // Satu rakaat = dua sujud. Kalau sujud kedua terlewat tapi sudah
  // berdiri setelah sujud pertama, tetap dihitung satu rakaat.
  function saatStabil(label) {
    var R = window.Rakaat;
    if (!R) return;
    if (window.Riwayat) window.Riwayat.postur(label);

    // Rakaat terakhir sudah selesai. Seharusnya duduk tasyahud akhir.
    // Kalau malah berdiri/ruku tanpa duduk, itu rakaat berlebih: alarm.
    if (R.selesai()) {
      if (label === 'duduk') {
        sudahDuduk = true;
        clearTimeout(timerAlarm);
      } else if ((label === 'berdiri' || label === 'ruku') && !sudahDuduk &&
                 Date.now() - terakhirAlarm > 10000) {
        clearTimeout(timerAlarm);
        // jeda singkat supaya peralihan sujud ke duduk tidak memicu alarm palsu
        timerAlarm = setTimeout(function () {
          if (sudahDuduk || !R.selesai() || stabil === 'duduk' || stabil === 'sujud') return;
          terakhirAlarm = Date.now();
          R.melebihi();
        }, label === 'ruku' ? 0 : 350);
      }
      return;
    }

    if (label === 'sujud') {
      jumlahSujud += 1;
      if (jumlahSujud >= 2) {
        jumlahSujud = 0;
        R.tambah(true);
      }
    } else if (label === 'berdiri' && jumlahSujud >= 1) {
      jumlahSujud = 0;
      R.tambah(true);
    }

    // Setelah selesai, kamera tetap berjaga 1 menit untuk mendeteksi rakaat berlebih
    if (R.selesai()) {
      clearTimeout(timerMati);
      timerMati = setTimeout(berhenti, 60000);
    }
  }

  function resetSiklus() { jumlahSujud = 0; sudahDuduk = false; clearTimeout(timerAlarm); }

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
  tampilHadap();

  elBtn.addEventListener('click', alihkan);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && aktif) berhenti();
  });

  window.Kamera = {
    alihkan: alihkan,
    resetSiklus: resetSiklus,
    _proses: proses,
    _klasifikasi: klasifikasi
  };
})();
