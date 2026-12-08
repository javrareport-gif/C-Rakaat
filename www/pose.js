(function (root) {
  'use strict';

  // Ekstraksi fitur pose (3D worldLandmarks + 2D landmarks) dan klasifikasi gerakan sholat
  // dengan hysteresis + kalibrasi adaptif tanpa wajib melihat pergelangan kaki.
  // Modul murni (tanpa DOM/kamera) agar bisa dites di Node.

  var CFG = {
    alfa: 0.55,          // kehalusan EMA (0..1)
    minVisTorso: 0.35,   // minimal visibility bahu/pinggul
    minVisKepala: 0.2,   // minimal visibility hidung/telinga
    kalibDurasi: 1500,   // durasi kalibrasi awal cepat (ms)
    kalibMinSampel: 5,
    adaptifAlfa: 0.03,   // penyesuaian pelan baseline berdiri saat berdiri tegak bersih
    nullResetMs: 250,    // jeda transisi sebelum kandidat direset
    batasJalanX: 1.35,   // batas kecepatan geser horizontal (panjang torso/detik) untuk tolak gerakan berjalan
    tahan: {
      sujud: 380,
      duduk: 240,        // cukup cepat menangkap duduk singkat di antara dua sujud
      berdiri: 380,
      ruku: 380
    },
    // Ambang klasifikasi (sudut dalam derajat dari vertikal: 0 = tegak, 90 = mendatar)
    // Fitur tinggi dinormalisasi terhadap panjang torso berdiri (baseTorso).
    // hipDrop = (hipY - baseHipY) / baseTorso  (0 = tinggi berdiri, >0 = turun)
    // headDrop = (headY - baseHeadY) / baseTorso
    // headRelHip = (hipY - headY) / baseTorso  (>0 = kepala di atas pinggul, <=0 = kepala sejajar/di bawah pinggul)
    berdiri: {
      masukSudut: 25,
      keluarSudut: 35,
      masukHipDrop: 0.32,
      keluarHipDrop: 0.45,
      minHeadRelHip: 0.65
    },
    ruku: {
      masukSudut: 52,
      keluarSudut: 40,
      maxHipDrop: 0.55,  // pinggul masih relatif tinggi (belum turun duduk/sujud)
      minHeadRelHip: -0.35
    },
    duduk: {
      masukSudut: 36,
      keluarSudut: 48,
      masukHipDrop: 0.58,
      keluarHipDrop: 0.45,
      minHeadRelHip: 0.45
    },
    sujud: {
      // Sujud: kepala turun jauh mendekati lantai / sejajar atau di bawah pinggul, atau badan condong + pinggul rendah
      masukHipDrop: 0.72,
      masukHeadDrop: 1.35,
      maxHeadRelHip: 0.38,
      keluarHeadRelHip: 0.52,
      keluarHeadDrop: 1.15,
      condongSudut: 45
    }
  };

  function vis(p) {
    return p && typeof p.visibility === 'number' ? p.visibility : 1;
  }

  // Ambil titik tengah tertimbang dari dua landmark (mis. bahu kiri+kanan, pinggul kiri+kanan)
  function tengah(lm, i1, i2, minVis) {
    var a = lm[i1], b = lm[i2];
    var va = a ? vis(a) : 0;
    var vb = b ? vis(b) : 0;
    var okA = a && va >= minVis;
    var okB = b && vb >= minVis;
    if (!okA && !okB) return null;
    if (okA && okB) {
      var tw = va + vb;
      return {
        x: (a.x * va + b.x * vb) / tw,
        y: (a.y * va + b.y * vb) / tw,
        z: ((a.z || 0) * va + (b.z || 0) * vb) / tw,
        vis: tw / 2
      };
    }
    var p = okA ? a : b;
    return { x: p.x, y: p.y, z: p.z || 0, vis: okA ? va : vb };
  }

  function pilihKepala(lm, minVis) {
    // 0: hidung, 7: telinga kiri, 8: telinga kanan
    var terbaik = null;
    var idx = [0, 7, 8];
    for (var i = 0; i < idx.length; i++) {
      var p = lm[idx[i]];
      if (!p) continue;
      var v = vis(p);
      if (v >= minVis && (!terbaik || v > terbaik.vis)) {
        terbaik = { x: p.x, y: p.y, z: p.z || 0, vis: v };
      }
    }
    return terbaik;
  }

  // Deteksi berdiri saat badan atas terpotong di atas layar (hanya kaki sampai lutut/pinggul terlihat)
  function deteksiBerdiriTerpotong(lm2d, W, H) {
    var lutut = tengah(lm2d, 25, 26, CFG.minVisTorso);
    var ankle = tengah(lm2d, 27, 28, CFG.minVisTorso);
    var ping = tengah(lm2d, 23, 24, CFG.minVisTorso);
    if (!lutut || !ankle) return null;

    // Pastikan kaki berdiri tegak: lutut di atas ankle, tidak terlalu condong
    var shinDx = Math.abs(lutut.x - ankle.x) * W;
    var shinDy = (ankle.y - lutut.y) * H;
    if (shinDy < 20) return null;
    var sudutKaki = Math.atan2(shinDx, shinDy) * 180 / Math.PI;
    if (sudutKaki > 28) return null;

    // Pastikan badan atas memang terpotong / tidak terlihat utuh di atas frame
    var bahu = tengah(lm2d, 11, 12, CFG.minVisTorso);
    var kep = pilihKepala(lm2d, CFG.minVisKepala);
    var atasTerpotong = !bahu || !kep || (bahu.y * H <= 0.06 * H) || (kep.y * H <= 0.06 * H);
    if (!atasTerpotong) return null;

    // Jika pinggul terlihat, pastikan pinggul juga di atas lutut (bukan sedang duduk)
    if (ping) {
      var pahaDy = (lutut.y - ping.y) * H;
      if (pahaDy < shinDy * 0.45) return null; // pinggul terlalu dekat lutut (kemungkinan duduk)
    }

    var estTorso = shinDy / 0.85;
    var estHipY = ping ? ping.y * H : (lutut.y * H - shinDy * 0.9);
    var estHipX = (ping ? ping.x : lutut.x) * W;
    return {
      terpotong: true,
      sudut: sudutKaki,
      pakai3D: false,
      hipX: estHipX,
      hipY: estHipY,
      shoulderY: estHipY - estTorso,
      headY: estHipY - estTorso * 1.35,
      torso2d: estTorso,
      vis: (lutut.vis + ankle.vis) / 2
    };
  }

  // Ekstrak fitur geometris dari 2D landmarks (+ 3D worldLandmarks jika ada)
  // Mendukung dua kondisi:
  //  1. Badan atas utuh (tahan sarung/mukena saat kaki tertutup)
  //  2. Berdiri terpotong di atas frame (hanya kaki sampai lutut/pinggul terlihat)
  function ekstrakFitur(lm2d, lm3d, W, H) {
    if (!lm2d || lm2d.length < 25) return null;
    W = W || 1;
    H = H || 1;

    var berdiriPotong = deteksiBerdiriTerpotong(lm2d, W, H);
    if (berdiriPotong) return berdiriPotong;

    var bahu2 = tengah(lm2d, 11, 12, CFG.minVisTorso);
    var ping2 = tengah(lm2d, 23, 24, CFG.minVisTorso);
    var kep2 = pilihKepala(lm2d, CFG.minVisKepala);
    if (!bahu2 || !ping2 || !kep2) return null;

    var torso2d = Math.hypot((bahu2.x - ping2.x) * W, (bahu2.y - ping2.y) * H);
    if (torso2d < 1e-4) return null;

    // Sudut torso: utamakan 3D worldLandmarks (bebas distorsi sudut kamera serong)
    var sudut = null;
    var pakai3D = false;
    if (lm3d && lm3d.length >= 25) {
      var bahu3 = tengah(lm3d, 11, 12, CFG.minVisTorso);
      var ping3 = tengah(lm3d, 23, 24, CFG.minVisTorso);
      if (bahu3 && ping3) {
        var dx = bahu3.x - ping3.x;
        var dy = bahu3.y - ping3.y; // di MediaPipe worldLandmarks, Y negatif = ke atas
        var dz = bahu3.z - ping3.z;
        var mag = Math.hypot(dx, dy, dz);
        if (mag > 0.05) {
          var cosTheta = Math.max(-1, Math.min(1, -dy / mag));
          sudut = Math.acos(cosTheta) * 180 / Math.PI;
          pakai3D = true;
        }
      }
    }
    if (sudut === null) {
      sudut = Math.atan2(Math.abs(bahu2.x - ping2.x) * W, -(bahu2.y - ping2.y) * H) * 180 / Math.PI;
    }

    return {
      terpotong: false,
      sudut: sudut,
      pakai3D: pakai3D,
      hipX: ping2.x * W,
      hipY: ping2.y * H,
      shoulderY: bahu2.y * H,
      headY: kep2.y * H,
      torso2d: torso2d,
      vis: (bahu2.vis + ping2.vis) / 2
    };
  }

  function buatPengenal(opsi) {
    var cfg = opsi ? Object.assign({}, CFG, opsi) : CFG;
    var halus = null;
    var base = null; // { hipY, shoulderY, headY, torso }
    var kalib = null;
    var kandidat = null;
    var sejak = 0;
    var nullSejak = 0;
    var stabil = null;
    var prevHipX = null;
    var prevNow = 0;

    function reset() {
      halus = null;
      base = null; // { hipY, shoulderY, headY, torso, torsoAsli }
      kalib = { t0: 0, hip: [], sh: [], head: [], torso: [], asli: false };
      kandidat = null;
      sejak = 0;
      nullSejak = 0;
      stabil = null;
      prevHipX = null;
      prevNow = 0;
    }

    function median(arr) {
      var s = arr.slice().sort(function (a, b) { return a - b; });
      return s[Math.floor(s.length / 2)];
    }

    function halusi(f) {
      if (!halus) {
        halus = {
          sudut: f.sudut,
          hipY: f.hipY,
          shoulderY: f.shoulderY,
          headY: f.headY,
          torso2d: f.torso2d
        };
        return halus;
      }
      var a = cfg.alfa;
      halus.sudut += a * (f.sudut - halus.sudut);
      halus.hipY += a * (f.hipY - halus.hipY);
      halus.shoulderY += a * (f.shoulderY - halus.shoulderY);
      halus.headY += a * (f.headY - halus.headY);
      halus.torso2d += a * (f.torso2d - halus.torso2d);
      return halus;
    }

    function perbaruiKalibrasi(m, f, now) {
      if (!kalib) return;
      if (!kalib.t0) kalib.t0 = now;
      // Sampel berdiri tegak (utuh atau terpotong bagian atas)
      var headRel = (m.hipY - m.headY) / m.torso2d;
      if (m.sudut < 28 && headRel > 0.9) {
        kalib.hip.push(m.hipY);
        kalib.sh.push(m.shoulderY);
        kalib.head.push(m.headY);
        kalib.torso.push(m.torso2d);
        if (!f.terpotong) kalib.asli = true;
      }
      if (now - kalib.t0 >= cfg.kalibDurasi) {
        if (kalib.hip.length >= cfg.kalibMinSampel) {
          base = {
            hipY: median(kalib.hip),
            shoulderY: median(kalib.sh),
            headY: median(kalib.head),
            torso: median(kalib.torso),
            torsoAsli: kalib.asli
          };
        }
        kalib = null;
      }
    }

    // Kalibrasi adaptif & bertahap:
    // - Jika berdiri terpotong, kunci base dari tinggi pinggul/lutut + estimasi torso, lalu
    //   perbarui panjang torso asli begitu badan penuh masuk frame (saat ruku/duduk).
    function adaptasiBerdiri(m, f) {
      var headRel = (m.hipY - m.headY) / m.torso2d;
      if (!base && m.sudut < 25 && headRel > 0.9) {
        base = {
          hipY: m.hipY,
          shoulderY: m.shoulderY,
          headY: m.headY,
          torso: m.torso2d,
          torsoAsli: !f.terpotong
        };
        return;
      }
      if (!base) return;

      // Tahap 2: jika sebelumnya torso hanya estimasi dari kaki, kunci torso asli saat badan atas masuk frame
      if (!base.torsoAsli && !f.terpotong && f.torso2d > 20) {
        base.torso = f.torso2d;
        base.headY = base.hipY - base.torso * 1.35;
        base.shoulderY = base.hipY - base.torso;
        base.torsoAsli = true;
      }

      if (m.sudut >= 20 || headRel <= 1.0) return;
      var hipDrop = (m.hipY - base.hipY) / base.torso;
      if (Math.abs(hipDrop) < 0.25 && stabil === 'berdiri') {
        var k = cfg.adaptifAlfa;
        base.hipY += k * (m.hipY - base.hipY);
        if (!f.terpotong) {
          base.shoulderY += k * (m.shoulderY - base.shoulderY);
          base.headY += k * (m.headY - base.headY);
          base.torso += k * (m.torso2d - base.torso);
          base.torsoAsli = true;
        }
      }
    }

    function hitungMetrik(m) {
      var skala = base ? base.torso : m.torso2d;
      var refHip = base ? base.hipY : m.hipY;
      var refHead = base ? base.headY : m.headY;
      return {
        sudut: m.sudut,
        hipDrop: (m.hipY - refHip) / skala,
        headDrop: (m.headY - refHead) / skala,
        headRelHip: (m.hipY - m.headY) / skala,
        terkalibrasi: !!base
      };
    }

    function klasifikasi(metrik) {
      var s = metrik.sudut;
      var hd = metrik.hipDrop;
      var kd = metrik.headDrop;
      var kh = metrik.headRelHip;

      // 1. Cek hysteresis mempertahankan state stabil saat ini agar tidak mudah goyang
      if (stabil === 'sujud') {
        if (kh < cfg.sujud.keluarHeadRelHip && (kd > cfg.sujud.keluarHeadDrop || hd >= cfg.duduk.masukHipDrop)) {
          return 'sujud';
        }
      } else if (stabil === 'berdiri') {
        if (s < cfg.berdiri.keluarSudut && hd < cfg.berdiri.keluarHipDrop && kh > cfg.berdiri.minHeadRelHip) {
          return 'berdiri';
        }
      } else if (stabil === 'ruku') {
        if (s > cfg.ruku.keluarSudut && hd < cfg.ruku.maxHipDrop && kh > cfg.ruku.minHeadRelHip) {
          return 'ruku';
        }
      } else if (stabil === 'duduk') {
        if (s < cfg.duduk.keluarSudut && hd > cfg.duduk.keluarHipDrop && kh > cfg.duduk.minHeadRelHip) {
          return 'duduk';
        }
      }

      // 2. Klasifikasi masuk (prioritas: sujud -> ruku -> berdiri -> duduk)
      if (metrik.terkalibrasi) {
        if (hd >= 0.55 && kh <= cfg.sujud.maxHeadRelHip &&
            (kd >= cfg.sujud.masukHeadDrop || (s >= cfg.sujud.condongSudut && hd >= cfg.sujud.masukHipDrop))) {
          return 'sujud';
        }
        if (s >= cfg.ruku.masukSudut && hd <= cfg.ruku.maxHipDrop && kh >= cfg.ruku.minHeadRelHip) {
          return 'ruku';
        }
        if (s <= cfg.berdiri.masukSudut && hd <= cfg.berdiri.masukHipDrop && kh >= cfg.berdiri.minHeadRelHip) {
          return 'berdiri';
        }
        if (s <= cfg.duduk.masukSudut && hd >= cfg.duduk.masukHipDrop && kh >= cfg.duduk.minHeadRelHip) {
          return 'duduk';
        }
      } else {
        // Sebelum kalibrasi berdiri terkunci: JANGAN PERNAH menebak sujud/ruku/duduk!
        // Mencegah orang membungkuk menaruh HP / jalan ke sajadah terhitung sujud.
        if (s <= cfg.berdiri.masukSudut && kh >= 0.9) return 'berdiri';
      }
      return null;
    }

    function prosesFrame(lm2d, lm3d, W, H, now) {
      var f = ekstrakFitur(lm2d, lm3d, W, H);
      if (!f) {
        prevHipX = null;
        return { valid: false, label: null, stabil: stabil, berubah: false, kalibrasi: !!kalib, metrik: null };
      }

      // Deteksi gerakan berjalan melintasi kamera (translasi horizontal cepat)
      var sedangJalan = false;
      if (prevHipX !== null && prevNow > 0 && now > prevNow) {
        var dtS = Math.max(0.016, (now - prevNow) / 1000);
        var skalaRef = base ? base.torso : Math.max(40, f.torso2d);
        var vX = Math.abs(f.hipX - prevHipX) / skalaRef / dtS;
        if (vX > cfg.batasJalanX) sedangJalan = true;
      }
      prevHipX = f.hipX;
      prevNow = now;

      var m = halusi(f);
      if (!sedangJalan) {
        perbaruiKalibrasi(m, f, now);
        if (!kalib) adaptasiBerdiri(m, f);
      }
      var metrik = hitungMetrik(m);
      var label = sedangJalan ? null : (f.terpotong ? 'berdiri' : klasifikasi(metrik));

      var berubah = false;
      if (label === null) {
        if (!nullSejak) nullSejak = now;
        if (now - nullSejak > cfg.nullResetMs) kandidat = null;
      } else {
        nullSejak = 0;
        if (label !== kandidat) {
          kandidat = label;
          sejak = now;
        } else if (label !== stabil && now - sejak >= (cfg.tahan[label] || 280)) {
          stabil = label;
          berubah = true;
        }
      }

      return {
        valid: true,
        label: label,
        stabil: stabil,
        berubah: berubah,
        kalibrasi: !!kalib,
        pakai3D: f.pakai3D,
        metrik: metrik
      };
    }

    function gap() {
      stabil = null;
      kandidat = null;
      halus = null;
      nullSejak = 0;
      prevHipX = null;
    }

    return {
      reset: reset,
      gap: gap,
      prosesFrame: prosesFrame,
      base: function () { return base; },
      stabil: function () { return stabil; }
    };
  }

  var api = {
    CFG: CFG,
    ekstrakFitur: ekstrakFitur,
    buatPengenal: buatPengenal
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Pose = api;
})(typeof window !== 'undefined' ? window : this);
