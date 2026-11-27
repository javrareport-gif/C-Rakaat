(function () {
  'use strict';

  var SHOLAT = [
    { id: 'subuh',   nama: 'Subuh',   total: 2, warna: '#1d2145' },
    { id: 'dzuhur',  nama: 'Dzuhur',  total: 4, warna: '#e9f1f6' },
    { id: 'ashar',   nama: 'Ashar',   total: 4, warna: '#f1dfb0' },
    { id: 'maghrib', nama: 'Maghrib', total: 3, warna: '#4a1f2e' },
    { id: 'isya',    nama: 'Isya',    total: 4, warna: '#0d1424' }
  ];
  var KEY = 'hitung-rakaat:v1';

  var elPilih = document.getElementById('pilih');
  var elTap = document.getElementById('tap');
  var elAngka = document.getElementById('angka');
  var elDari = document.getElementById('dari');
  var elTitik = document.getElementById('titik');
  var elStatus = document.getElementById('status');
  var metaTema = document.querySelector('meta[name="theme-color"]');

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
    if (window.Kamera) window.Kamera.resetSiklus();
  }

  function teksStatus(sh, n) {
    if (n === 0) return 'Ketuk lingkaran setiap selesai satu rakaat (setelah sujud kedua).';
    if (n === sh.total) return 'Rakaat terakhir selesai. Tasyahud akhir, lalu salam.';
    if (sh.total > 2 && n === 2) return 'Rakaat 2 selesai. Duduk tasyahud awal, lalu berdiri.';
    return 'Berdiri untuk rakaat ke-' + (n + 1) + '.';
  }

  var state = muat();

  function render() {
    var sh = cari(state.sholat);
    var selesai = state.count === sh.total;

    document.body.setAttribute('data-sholat', sh.id);
    if (metaTema) metaTema.setAttribute('content', sh.warna);

    var tombol = elPilih.querySelectorAll('button');
    for (var i = 0; i < tombol.length; i++) {
      tombol[i].setAttribute('aria-pressed', String(tombol[i].getAttribute('data-id') === sh.id));
    }

    elAngka.textContent = state.count;
    elDari.textContent = selesai ? 'selesai' : 'dari ' + sh.total + ' rakaat';
    elTap.classList.toggle('selesai', selesai);
    elTap.setAttribute('aria-label', 'Rakaat ' + state.count + ' dari ' + sh.total + (selesai ? ', selesai' : ', ketuk untuk tambah'));

    elTitik.innerHTML = '';
    for (var d = 0; d < sh.total; d++) {
      var t = document.createElement('i');
      if (d < state.count) t.className = 'isi';
      elTitik.appendChild(t);
    }

    elStatus.textContent = teksStatus(sh, state.count);
    simpan();
  }

  // Tombol pilihan sholat
  SHOLAT.forEach(function (sh) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = sh.nama;
    b.setAttribute('data-id', sh.id);
    b.addEventListener('click', function () {
      if (state.sholat === sh.id) return;
      state = { sholat: sh.id, count: 0 };
      resetSiklus();
      getar(20);
      render();
    });
    elPilih.appendChild(b);
  });

  function tambah() {
    var sh = cari(state.sholat);
    if (state.count >= sh.total) return;
    state.count += 1;
    getar(state.count === sh.total ? [40, 60, 40] : 30);
    render();
  }

  elTap.addEventListener('click', function () {
    resetSiklus();
    tambah();
  });

  // Dipakai modul kamera untuk menambah rakaat otomatis
  window.Rakaat = {
    tambah: tambah,
    selesai: function () { return state.count >= cari(state.sholat).total; }
  };

  document.getElementById('undo').addEventListener('click', function () {
    if (state.count > 0) {
      state.count -= 1;
      resetSiklus();
      render();
    }
  });

  document.getElementById('reset').addEventListener('click', function () {
    state.count = 0;
    resetSiklus();
    render();
  });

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
