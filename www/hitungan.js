(function (root) {
  'use strict';

  // Mesin hitung rakaat (tanpa kamera/DOM, jadi bisa dites). Dipanggil kamera tiap gerakan
  // stabil berganti (masuk) dan tiap frame (tik). Satu rakaat dihitung dari beberapa bukti
  // supaya tidak ada rakaat yang terlewat:
  //  1. dua sujud (jalur normal)
  //  2. sujud lalu berdiri (sujud kedua tak terbaca / duduk di antaranya terlalu singkat)
  //  3. sujud lalu duduk lama tanpa sujud kedua (tasyahud, sujud kedua tak terbaca)
  //  4. ruku lalu badan hilang dari kamera, lalu muncul berdiri/duduk (sujud tak terlihat)
  //  5. ruku lagi tanpa sujud di antaranya (rakaat sebelumnya tak terbaca sama sekali)
  var CFG = { jedaDuduk: 7000, alarmBerdiri: 350, jedaAlarm: 10000, ruku2: 700 };

  function buat(R) {
    var j, sudahRuku, sempat, adaGap, sudahDuduk, stabil, tStabil, rukuCek, terakhirAlarm;

    function reset() {
      j = 0; sudahRuku = false; sempat = false; adaGap = false; sudahDuduk = false;
      stabil = null; tStabil = 0; rukuCek = null; terakhirAlarm = -1e9;
    }
    reset();

    function hitung() {
      j = 0; sudahRuku = false; sempat = false; adaGap = false; rukuCek = null;
      R.tambah(true);
      if (R.selesai()) sudahDuduk = (stabil === 'duduk');
    }

    function masuk(label, now) {
      stabil = label; tStabil = now;
      if (R.selesai()) { if (label === 'duduk') sudahDuduk = true; return; }
      if (label === 'sujud') {
        j += 1;
        if (j >= 2) hitung();
      } else if (label === 'berdiri') {
        if (j >= 1) hitung();
        else if (sudahRuku && adaGap) hitung();
        else if (sudahRuku) sempat = true;
      } else if (label === 'duduk') {
        if (j === 0 && sudahRuku && adaGap) hitung();
      } else if (label === 'ruku') {
        if (sudahRuku && sempat && j === 0) rukuCek = now;
        sudahRuku = true;
      }
    }

    function tik(now) {
      if (R.selesai()) {
        if (!sudahDuduk && now - terakhirAlarm > CFG.jedaAlarm &&
            ((stabil === 'berdiri' && now - tStabil >= CFG.alarmBerdiri) || stabil === 'ruku')) {
          terakhirAlarm = now;
          R.melebihi();
        }
        return;
      }
      if (stabil === 'duduk' && j === 1 && now - tStabil >= CFG.jedaDuduk) hitung();
      if (rukuCek !== null) {
        if (stabil !== 'ruku') rukuCek = null;
        else if (now - rukuCek >= CFG.ruku2) { hitung(); sudahRuku = true; }
      }
    }

    return {
      masuk: masuk, tik: tik, reset: reset,
      gap: function () { adaGap = true; },
      sujud: function () { return j; }
    };
  }

  var api = { buat: buat, CFG: CFG };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Hitungan = api;
})(typeof window !== 'undefined' ? window : this);
