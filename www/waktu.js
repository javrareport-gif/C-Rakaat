(function () {
  'use strict';

  // Waktu sholat dihitung di HP (tanpa internet). Metode Kemenag: Subuh 20, Isya 18,
  // Ashar Syafi'i, ihtiyat 2 menit untuk Dzuhur dan Maghrib.
  var KEY = 'hitung-rakaat:lokasi';
  var BAWAAN = { lat: -6.2, lng: 106.8 }; // Jakarta, dipakai sampai GPS berhasil
  var R = Math.PI / 180;
  var NAMA = { subuh: 'Subuh', dzuhur: 'Dzuhur', ashar: 'Ashar', maghrib: 'Maghrib', isya: 'Isya' };

  var lok = BAWAAN, sumber = 'Jakarta';
  try {
    var s = JSON.parse(localStorage.getItem(KEY));
    if (s && isFinite(s.lat) && isFinite(s.lng)) { lok = s; sumber = 'lokasi tersimpan'; }
  } catch (e) { /* abaikan */ }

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
  var terakhir = null; // sholat otomatis terakhir yang sudah dipakai

  function cek() {
    var A = window.Rakaat;
    if (!A) return;
    var w = sekarang(Date.now());
    if (elWaktu) elWaktu.textContent = NAMA[w.id] + ' ' + jam(w.dari) + '\u2013' + jam(w.sampai) + ' \u00B7 ' + sumber;
    if (w.id === terakhir) return;
    // jangan pindah sendiri kalau hitungan sedang berjalan
    if (A.sedang() || document.body.classList.contains('kamera-on') && A.sedang()) return;
    terakhir = w.id;
    A.pilih(w.id, false);
  }

  function ambilLokasi() {
    if (!navigator.geolocation) return;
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
  window.Waktu = { sekarang: sekarang };
})();
