(function () {
  'use strict';

  var SHOLAT = [
    { id: 'subuh',   nama: 'Subuh',   arab: 'صلاة الفجر',  total: 2, warna: '#060e0b' },
    { id: 'dzuhur',  nama: 'Dzuhur',  arab: 'صلاة الظهر',  total: 4, warna: '#071018' },
    { id: 'ashar',   nama: 'Ashar',   arab: 'صلاة العصر',  total: 4, warna: '#120d06' },
    { id: 'maghrib', nama: 'Maghrib', arab: 'صلاة المغرب', total: 3, warna: '#130910' },
    { id: 'isya',    nama: 'Isya',    arab: 'صلاة العشاء', total: 4, warna: '#050e0d' }
  ];
  var KEY = 'hitung-rakaat:v1';
  var NS = 'http://www.w3.org/2000/svg';
  var JARI = 86;
  var KELILING = 2 * Math.PI * JARI;

  var elPilih = document.getElementById('pilih');
  var elCincin = document.getElementById('cincin');
  var elWrap = document.getElementById('cincinWrap');
  var elAngka = document.getElementById('angka');
  var elDari = document.getElementById('dari');
  var elStatus = document.getElementById('status');
  var elArabJudul = document.getElementById('arabJudul');
  var elSubJudul = document.getElementById('subJudul');
  var elRhSkor = document.getElementById('rhSkor');
  var elRhGrid = document.getElementById('rhGrid');
  var btnTema = document.getElementById('btnTema');
  var lblTema = document.getElementById('lblTema');
  var metaTema = document.querySelector('meta[name="theme-color"]');

  function sinkronTema() {
    var dark = document.documentElement.getAttribute('data-theme') === 'dark';
    if (lblTema) lblTema.textContent = dark ? 'Light' : 'Dark';
    if (metaTema) metaTema.setAttribute('content', dark ? '#0E0E0E' : '#F4F4F2');
  }
  if (btnTema) {
    btnTema.addEventListener('click', function () {
      var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      try { localStorage.setItem('hitung-rakaat:tema', next); } catch (e) { /* abaikan */ }
      sinkronTema();
    });
  }
  sinkronTema();

  function cari(id) {
    for (var i = 0; i < SHOLAT.length; i++) {
      if (SHOLAT[i].id === id) return SHOLAT[i];
    }
    return null;
  }

  function muat() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY));
      var sh = s && cari(s.sholat);
      if (sh && Number.isInteger(s.count) && s.count >= 0 && s.count <= sh.total) return s;
    } catch (e) { /* abaikan, pakai bawaan */ }
    return { sholat: 'subuh', count: 0 };
  }

  function simpan() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* abaikan */ }
  }

  function getar(pola) {
    try { if (navigator.vibrate) navigator.vibrate(pola); } catch (e) { /* abaikan */ }
  }

  function resetSiklus() {
    if (window.Riwayat) window.Riwayat.batal();
    if (window.Kamera) window.Kamera.resetSiklus();
  }

  var peringatanSampai = 0;
  var timerPeringatan = 0;

  function hapusPeringatan() {
    peringatanSampai = 0;
    clearTimeout(timerPeringatan);
  }

  function teksStatus(sh, n) {
    var kameraOn = document.body.classList.contains('kamera-on');
    if (n === 0) {
      if (document.body.classList.contains('sholat-jalan')) return 'Dihitung otomatis. Takbir, lalu sholat seperti biasa.';
      return kameraOn
        ? 'Kamera siap. Rakaat baru dihitung setelah kamu ketuk Mulai sholat.'
        : 'Taruh HP di samping, ketuk Mulai sholat. Rakaat dihitung otomatis.';
    }
    if (n === sh.total) return 'Rakaat terakhir selesai. Tasyahud akhir, lalu salam.';
    if (sh.total > 2 && n === 2) return 'Rakaat 2 selesai. Duduk tasyahud awal, lalu berdiri.';
    return 'Rakaat ' + n + ' selesai. Lanjut ke rakaat ke-' + (n + 1) + '.';
  }

  // Cincin dibagi per rakaat, tiap potongan menyala saat rakaat selesai
  function bangunCincin(total) {
    elCincin.innerHTML = '';
    var seg = KELILING / total;
    var celah = Math.max(16, seg * 0.12);
    var panjang = seg - celah;
    for (var i = 0; i < total; i++) {
      var c = document.createElementNS(NS, 'circle');
      c.setAttribute('cx', 100);
      c.setAttribute('cy', 100);
      c.setAttribute('r', JARI);
      c.setAttribute('class', 'seg');
      c.setAttribute('transform', 'rotate(-90 100 100)');
      c.setAttribute('stroke-dasharray', panjang + ' ' + (KELILING - panjang));
      c.setAttribute('stroke-dashoffset', -(i * seg + celah / 2));
      elCincin.appendChild(c);
    }
  }

  var state = muat();

  function render() {
    var sh = cari(state.sholat);
    var selesai = state.count === sh.total;

    document.body.setAttribute('data-sholat', sh.id);

    var tombol = elPilih.querySelectorAll('button');
    for (var i = 0; i < tombol.length; i++) {
      tombol[i].setAttribute('aria-pressed', String(tombol[i].getAttribute('data-id') === sh.id));
    }

    if (elCincin.getAttribute('data-total') !== String(sh.total)) {
      bangunCincin(sh.total);
      elCincin.setAttribute('data-total', String(sh.total));
    }
    var seg = elCincin.children;
    for (var j = 0; j < seg.length; j++) {
      seg[j].setAttribute('class', j < state.count ? 'seg isi' : 'seg');
    }

    elWrap.classList.toggle('selesai', selesai);
    elWrap.setAttribute('aria-label', 'Rakaat ' + state.count + ' dari ' + sh.total);
    elAngka.textContent = state.count;
    elDari.textContent = selesai ? 'selesai' : 'dari ' + sh.total + ' rakaat';
    if (elArabJudul) elArabJudul.textContent = sh.arab;
    if (elSubJudul) elSubJudul.textContent = 'Sholat ' + sh.nama + ' \u00B7 ' + sh.total + ' rakaat';
    if (elRhGrid && window.Riwayat && window.Riwayat.hariIni) {
      var hi = window.Riwayat.hariIni();
      if (elRhSkor) elRhSkor.textContent = hi.selesai + '/5 tertunaikan';
      var gh = '';
      var ikonYa = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.8"/><path d="M8.3 12.3l2.4 2.4 5-5.2"/></svg>';
      var ikonBelum = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7.5" stroke-dasharray="2.5 3.5"/></svg>';
      for (var k = 0; k < SHOLAT.length; k++) {
        var item = SHOLAT[k], tJam = hi.jam[item.id];
        gh += '<span class="' + (tJam ? 'ya' : '') + '">' + (tJam ? ikonYa : ikonBelum) + '<small>' + item.nama + '</small></span>';
      }
      elRhGrid.innerHTML = gh;
    }
    var bahaya = Date.now() < peringatanSampai;
    elWrap.classList.toggle('bahaya', bahaya);
    elStatus.classList.toggle('bahaya', bahaya);
    elStatus.textContent = bahaya
      ? 'Rakaat berlebih! Kalau sudah terlanjur berdiri, lanjutkan rakaat ini lalu jangan lupa sujud sahwi (sunnah).'
      : teksStatus(sh, state.count);
    simpan();
  }

  function pilihSholat(id, getaran) {
    if (state.sholat === id || !cari(id)) return;
    state = { sholat: id, count: 0 };
    hapusPeringatan();
    resetSiklus();
    if (getaran) getar(20);
    render();
  }

  // Tombol pilihan sholat
  SHOLAT.forEach(function (sh) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = sh.nama;
    b.setAttribute('data-id', sh.id);
    b.addEventListener('click', function () { pilihSholat(sh.id, true); });
    elPilih.appendChild(b);
  });

  // Rakaat hanya bertambah lewat deteksi kamera
  function tambah() {
    var sh = cari(state.sholat);
    if (state.count >= sh.total) return;
    state.count += 1;
    elAngka.classList.remove('lompat');
    void elAngka.offsetWidth;
    elAngka.classList.add('lompat');
    getar(state.count === sh.total ? [40, 60, 40] : 30);
    if (window.Suara) window.Suara.rakaat(state.count, sh.total);
    if (window.Riwayat) window.Riwayat.rakaat(state.count, sh.total, state.sholat);
    render();
  }

  // Dipanggil kamera saat terdeteksi rakaat berlebih
  function melebihi() {
    hapusPeringatan();
    peringatanSampai = Date.now() + 12000;
    timerPeringatan = setTimeout(function () {
      peringatanSampai = 0;
      render();
    }, 12000);
    if (window.Suara) window.Suara.alarm();
    if (window.Riwayat) window.Riwayat.alarm();
    getar([300, 120, 300, 120, 300]);
    render();
  }

  window.Rakaat = {
    tambah: tambah,
    ulang: ulang,
    melebihi: melebihi,
    selesai: function () { return state.count >= cari(state.sholat).total; },
    segarkan: render,
    pilih: pilihSholat,
    id: function () { return state.sholat; },
    sedang: function () { var sh = cari(state.sholat); return state.count > 0 && state.count < sh.total; }
  };

  // Koreksi kalau kamera salah hitung
  document.getElementById('undo').addEventListener('click', function () {
    if (state.count > 0) {
      state.count -= 1;
      hapusPeringatan();
      resetSiklus();
      render();
    }
  });

  function ulang() {
    state.count = 0;
    hapusPeringatan();
    resetSiklus();
    render();
  }
  document.getElementById('reset').addEventListener('click', ulang);

  // Jaga layar tetap menyala saat sholat (kalau didukung)
  async function jagaLayar() {
    try {
      if ('wakeLock' in navigator && document.visibilityState === 'visible') {
        await navigator.wakeLock.request('screen');
      }
    } catch (e) { /* abaikan */ }
  }
  document.addEventListener('visibilitychange', jagaLayar);
  jagaLayar();

  render();
})();
