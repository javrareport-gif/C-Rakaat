(function () {
  'use strict';

  // Waktu sholat dihitung di HP (tanpa internet). Metode Kemenag: Subuh 20, Isya 18,
  // Ashar Syafi'i, ihtiyat 2 menit untuk Dzuhur dan Maghrib.
  var KEY = 'hitung-rakaat:lokasi';
  var BAWAAN = { lat: -6.2, lng: 106.8 }; // Jakarta, dipakai sampai GPS berhasil
  var R = Math.PI / 180;
  var NAMA = { subuh: 'Subuh', dzuhur: 'Dzuhur', ashar: 'Ashar', maghrib: 'Maghrib', isya: 'Isya' };

  var KEYD = 'hitung-rakaat:daerah';
  var DAFTAR = ('Banda Aceh|5.55|95.32;Lhokseumawe|5.18|97.14;Medan|3.59|98.67;Pematangsiantar|2.96|99.06;Padang|-0.95|100.35;Bukittinggi|-0.31|100.37;' +
    'Pekanbaru|0.51|101.45;Dumai|1.67|101.45;Batam|1.05|104.03;Tanjungpinang|0.92|104.45;Jambi|-1.61|103.61;Palembang|-2.98|104.76;Bengkulu|-3.80|102.26;' +
    'Bandar Lampung|-5.43|105.26;Pangkalpinang|-2.13|106.11;Serang|-6.12|106.15;Cilegon|-6.00|106.02;Tangerang|-6.18|106.63;Jakarta|-6.20|106.85;' +
    'Depok|-6.40|106.82;Bekasi|-6.24|106.99;Bogor|-6.60|106.80;Bandung|-6.91|107.61;Cirebon|-6.71|108.56;Tasikmalaya|-7.33|108.22;Purwokerto|-7.43|109.24;' +
    'Semarang|-6.97|110.42;Surakarta (Solo)|-7.57|110.82;Yogyakarta|-7.80|110.36;Madiun|-7.63|111.52;Kediri|-7.82|112.01;Malang|-7.98|112.63;Surabaya|-7.25|112.75;' +
    'Jember|-8.17|113.70;Banyuwangi|-8.22|114.37;Denpasar|-8.65|115.22;Mataram|-8.58|116.12;Kupang|-10.18|123.58;Pontianak|-0.03|109.33;Palangkaraya|-2.21|113.92;' +
    'Banjarmasin|-3.32|114.59;Balikpapan|-1.24|116.83;Samarinda|-0.50|117.15;Tarakan|3.30|117.63;Manado|1.47|124.84;Gorontalo|0.54|123.06;Palu|-0.90|119.87;' +
    'Makassar|-5.15|119.43;Mamuju|-2.68|118.89;Kendari|-3.97|122.51;Ambon|-3.70|128.18;Ternate|0.79|127.38;Sorong|-0.88|131.26;Manokwari|-0.86|134.06;' +
    'Jayapura|-2.53|140.72;Merauke|-8.50|140.40').split(';').map(function (s) {
    var p = s.split('|');
    return { nama: p[0], lat: +p[1], lng: +p[2] };
  });

  var lok = BAWAAN, sumber = 'Jakarta', manual = null;
  function muatLokasi() {
    manual = null; lok = BAWAAN; sumber = 'Jakarta';
    try {
      var m = JSON.parse(localStorage.getItem(KEYD));
      if (m && m.nama && isFinite(m.lat) && isFinite(m.lng)) { manual = m; lok = m; sumber = m.nama; return; }
    } catch (e) { /* abaikan */ }
    try {
      var s = JSON.parse(localStorage.getItem(KEY));
      if (s && isFinite(s.lat) && isFinite(s.lng)) { lok = s; sumber = 'lokasi tersimpan'; }
    } catch (e) { /* abaikan */ }
  }
  muatLokasi();

  function hitung(tgl, lat, lng) {
    var D = Date.UTC(tgl.getFullYear(), tgl.getMonth(), tgl.getDate(), 12) / 86400000 + 2440587.5 - 2451545;
    var g = (357.529 + 0.98560028 * D) * R, q = 280.459 + 0.98564736 * D;
    var L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * R;
    var e = (23.439 - 0.00000036 * D) * R;
    var dek = Math.asin(Math.sin(e) * Math.sin(L));
    var ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / R / 15;
    var eq = q / 15 - (((ra % 24) + 24) % 24);
    eq = eq - 24 * Math.round(eq / 24);
    var tengah = 12 - lng / 15 - eq;
    function sudut(a) { // jam dari tengah hari sampai matahari di bawah sudut a
      var c = (-Math.sin(a * R) - Math.sin(dek) * Math.sin(lat * R)) / (Math.cos(dek) * Math.cos(lat * R));
      return Math.acos(Math.max(-1, Math.min(1, c))) / R / 15;
    }
    var asr = -Math.atan(1 / (1 + Math.tan(Math.abs(lat * R - dek))));
    var mulai = Date.UTC(tgl.getFullYear(), tgl.getMonth(), tgl.getDate());
    function t(jam) { return mulai + jam * 3600000; }
    return {
      subuh: t(tengah - sudut(20) + 2 / 60),
      syuruq: t(tengah - sudut(0.833)),
      dzuhur: t(tengah + 2 / 60),
      ashar: t(tengah + sudut(asr / R) + 2 / 60),
      maghrib: t(tengah + sudut(0.833) + 2 / 60),
      isya: t(tengah + sudut(18) + 2 / 60)
    };
  }

  // Sholat yang sedang berlaku + rentang waktunya
  function sekarang(now) {
    var h = new Date(now), b = hitung(h, lok.lat, lok.lng);
    var kemarin = hitung(new Date(now - 864e5), lok.lat, lok.lng), besok = hitung(new Date(now + 864e5), lok.lat, lok.lng);
    if (now < b.subuh) return { id: 'isya', dari: kemarin.isya, sampai: b.subuh };
    if (now < b.syuruq) return { id: 'subuh', dari: b.subuh, sampai: b.syuruq };
    if (now < b.dzuhur) return { id: 'dzuhur', dari: b.syuruq, sampai: b.dzuhur }; // menunggu Dzuhur
    if (now < b.ashar) return { id: 'dzuhur', dari: b.dzuhur, sampai: b.ashar };
    if (now < b.maghrib) return { id: 'ashar', dari: b.ashar, sampai: b.maghrib };
    if (now < b.isya) return { id: 'maghrib', dari: b.maghrib, sampai: b.isya };
    return { id: 'isya', dari: b.isya, sampai: besok.subuh };
  }

  function jam(ms) {
    var d = new Date(ms);
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }

  var elWaktu = document.getElementById('waktu');
  var elHijri = document.getElementById('hijri');
  var terakhir = null; // sholat otomatis terakhir yang sudah dipakai

  function teksHijri(now) {
    try {
      return new Intl.DateTimeFormat('id-ID-u-ca-islamic', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(now));
    } catch (e) {
      return new Date(now).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
    }
  }

  function cek() {
    var A = window.Rakaat;
    if (!A) return;
    var now = Date.now();
    var w = sekarang(now);
    if (elHijri) elHijri.textContent = teksHijri(now);
    if (elWaktu) elWaktu.textContent = NAMA[w.id] + ' ' + jam(w.dari) + '\u2013' + jam(w.sampai) + ' \u00B7 ' + sumber;
    if (w.id === terakhir) return;
    // jangan pindah sendiri kalau hitungan sedang berjalan
    if (A.sedang() || document.body.classList.contains('kamera-on') && A.sedang()) return;
    terakhir = w.id;
    A.pilih(w.id, false);
  }

  function ambilLokasi() {
    if (manual || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(function (p) {
      lok = { lat: p.coords.latitude, lng: p.coords.longitude };
      sumber = 'GPS';
      try { localStorage.setItem(KEY, JSON.stringify(lok)); } catch (e) { /* abaikan */ }
      terakhir = null;
      cek();
    }, function () { /* tetap pakai lokasi sebelumnya */ },
    { enableHighAccuracy: false, timeout: 20000, maximumAge: 6 * 3600000 });
  }

  cek();
  ambilLokasi();
  setInterval(cek, 30000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) cek(); });
  // Pilih daerah manual (offline). d = null untuk kembali ke GPS.
  function setDaerah(d) {
    try {
      if (d) localStorage.setItem(KEYD, JSON.stringify(d)); else localStorage.removeItem(KEYD);
    } catch (e) { /* abaikan */ }
    muatLokasi();
    terakhir = null;
    cek();
    if (!d) ambilLokasi();
  }

  window.Waktu = { sekarang: sekarang, daftar: DAFTAR, setDaerah: setDaerah, manual: function () { return manual; }, info: function () { return sumber; } };
})();
