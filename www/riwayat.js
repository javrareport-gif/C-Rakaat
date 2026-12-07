(function () {
  'use strict';

  // Catatan sholat di HP (localStorage): durasi total, per rakaat, per gerakan, alarm.
  var KEY = 'hitung-rakaat:riwayat';
  var MAKS = 120;
  var NAMA = { subuh: 'Subuh', dzuhur: 'Dzuhur', ashar: 'Ashar', maghrib: 'Maghrib', isya: 'Isya' };
  var URUT = ['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya'];
  var GERAK = ['berdiri', 'ruku', 'sujud', 'duduk'];
  var HARI = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

  var sesi = null, cur = null, curT = 0, lastR = 0;

  function muat() {
    try { var a = JSON.parse(localStorage.getItem(KEY)); if (Array.isArray(a)) return a; } catch (e) { /* abaikan */ }
    return [];
  }
  function simpan(a) { try { localStorage.setItem(KEY, JSON.stringify(a.slice(-MAKS))); } catch (e) { /* abaikan */ } }

  function mulaiSesi(now) {
    sesi = { t: now, s: window.Rakaat ? window.Rakaat.id() : '', d: 0, r: [], p: {}, a: 0 };
    GERAK.forEach(function (g) { sesi.p[g] = [0, 0]; });
    lastR = now;
  }

  function tutupGerak(now) {
    if (sesi && cur && sesi.p[cur]) { sesi.p[cur][0] += now - curT; sesi.p[cur][1] += 1; }
  }

  // Dipanggil kamera tiap gerakan stabil berganti
  function postur(label) {
    if (GERAK.indexOf(label) < 0) return;
    if (window.Rakaat && window.Rakaat.selesai()) return;
    var now = Date.now();
    if (!sesi) mulaiSesi(now);
    tutupGerak(now);
    cur = label; curT = now;
  }

  function rakaat(n, total, id) {
    var now = Date.now();
    if (!sesi) mulaiSesi(now);
    sesi.s = id || sesi.s;
    sesi.r.push(now - lastR);
    lastR = now;
    if (n >= total) {
      tutupGerak(now);
      sesi.d = now - sesi.t;
      var a = muat(); a.push(sesi); simpan(a);
      sesi = null; cur = null;
    }
  }

  function batal() { sesi = null; cur = null; }

  // Alarm yang bunyi tak lama setelah sholat selesai dihitung ke sholat terakhir
  function alarm() {
    var a = muat(), x = a[a.length - 1];
    if (x && Date.now() - (x.t + x.d) < 180000) { x.a = (x.a || 0) + 1; simpan(a); }
  }

  function hapus() { simpan([]); }

  function fm(ms) { var s = Math.round(ms / 1000); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  function dtk(ms) { return (ms / 1000).toFixed(1) + ' dtk'; }
  function jam(ms) { var d = new Date(ms); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function hariKey(ms) { var d = new Date(ms); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); }
  function rata(arr) { return arr.length ? arr.reduce(function (s, x) { return s + x; }, 0) / arr.length : 0; }
  function kartu(nilai, label) { return '<div class="stat"><b>' + nilai + '</b><span>' + label + '</span></div>'; }

  function html() {
    var L = muat();
    if (!L.length) return '<p class="kosong">Belum ada sholat tercatat. Mulai deteksi, selesaikan satu sholat, dan hasilnya muncul di sini.</p>';
    var out = '', now = Date.now(), i;

    // Hari ini
    var hariIni = {};
    L.forEach(function (x) { if (hariKey(x.t) === hariKey(now)) hariIni[x.s] = x; });
    out += '<h3>Hari ini</h3><div class="hari">';
    var svgYa = '<svg class="ik-hari" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.8"/><path d="M8.3 12.3l2.4 2.4 5-5.2"/></svg>';
    var svgBelum = '<svg class="ik-hari redup" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7.5" stroke-dasharray="2.5 3.5"/></svg>';
    URUT.forEach(function (id) {
      var x = hariIni[id];
      out += '<div class="' + (x ? 'ya' : '') + '">' + (x ? svgYa : svgBelum) + '<span>' + NAMA[id] + '</span><small>' + (x ? jam(x.t) : '-') + '</small></div>';
    });
    out += '</div>';

    // 7 hari terakhir
    out += '<h3>7 hari terakhir</h3><div class="batang">';
    for (i = 6; i >= 0; i--) {
      var tgl = now - i * 864e5, n = L.filter(function (x) { return hariKey(x.t) === hariKey(tgl); }).length;
      out += '<div><i style="height:' + Math.min(44, n * 9 + 2) + 'px"></i><b>' + n + '</b><span>' + HARI[new Date(tgl).getDay()] + '</span></div>';
    }
    out += '</div>';

    // Ringkasan
    var durasi = L.map(function (x) { return x.d; });
    var semuaR = [], alarm = 0;
    L.forEach(function (x) { semuaR = semuaR.concat(x.r || []); alarm += x.a || 0; });
    out += '<h3>Ringkasan</h3><div class="grid">' +
      kartu(L.length, 'sholat tercatat') +
      kartu(Math.round(durasi.reduce(function (s, x) { return s + x; }, 0) / 60000) + ' mnt', 'total waktu') +
      kartu(fm(rata(durasi)), 'rata-rata per sholat') +
      kartu(fm(Math.min.apply(null, durasi)), 'tercepat') +
      kartu(fm(Math.max.apply(null, durasi)), 'terlama') +
      kartu(dtk(rata(semuaR)), 'rata-rata per rakaat') +
      kartu(alarm, 'alarm berbunyi') + '</div>';

    // Gerakan
    var totalWaktu = 0, g = {};
    GERAK.forEach(function (k) { g[k] = [0, 0]; });
    L.forEach(function (x) { GERAK.forEach(function (k) { if (x.p && x.p[k]) { g[k][0] += x.p[k][0]; g[k][1] += x.p[k][1]; } }); });
    GERAK.forEach(function (k) { totalWaktu += g[k][0]; });
    out += '<h3>Rata-rata tiap gerakan</h3><div class="gerak">';
    GERAK.forEach(function (k) {
      var pct = totalWaktu ? Math.round(g[k][0] / totalWaktu * 100) : 0;
      out += '<div><span>' + k.charAt(0).toUpperCase() + k.slice(1) + '</span><u><i style="width:' + pct + '%"></i></u><b>' + (g[k][1] ? dtk(g[k][0] / g[k][1]) : '-') + '</b><small>' + pct + '%</small></div>';
    });
    out += '</div>';

    // Per sholat
    out += '<h3>Per sholat</h3><div class="tabel">';
    URUT.forEach(function (id) {
      var d = L.filter(function (x) { return x.s === id; }).map(function (x) { return x.d; });
      out += '<div><span>' + NAMA[id] + '</span><b>' + d.length + 'x</b><small>' + (d.length ? 'rata-rata ' + fm(rata(d)) : '-') + '</small></div>';
    });
    out += '</div>';

    // Terbaru
    out += '<h3>Terbaru</h3><div class="tabel">';
    L.slice(-10).reverse().forEach(function (x) {
      var d = new Date(x.t);
      out += '<div><span>' + HARI[d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1) + ' ' + jam(x.t) + '</span><b>' + (NAMA[x.s] || '-') + '</b><small>' + fm(x.d) + (x.a ? ' \u00B7 ' + x.a + ' alarm' : '') + '</small></div>';
    });
    out += '</div><button type="button" class="bahaya-btn" id="hapusRiwayat">Hapus riwayat</button>';
    return out;
  }

  function ringkasHariIni() {
    var L = muat(), now = Date.now(), map = {}, n = 0;
    L.forEach(function (x) { if (hariKey(x.t) === hariKey(now)) map[x.s] = jam(x.t); });
    URUT.forEach(function (id) { if (map[id]) n += 1; });
    return { selesai: n, jam: map };
  }

  window.Riwayat = { postur: postur, rakaat: rakaat, batal: batal, alarm: alarm, hapus: hapus, html: html, hariIni: ringkasHariIni };
})();
