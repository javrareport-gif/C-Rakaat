(function () {
  'use strict';

  var elSheet = document.getElementById('sheet');
  var elIsi = document.getElementById('isi');
  var tabs = document.querySelectorAll('#tab [data-tab]');
  var tab = 'hasil';

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function renderDaerah(cari) {
    var W = window.Waktu, m = W.manual(), q = (cari || '').toLowerCase();
    var h = '<input id="cariDaerah" class="cari" type="search" placeholder="Cari kota..." value="' + esc(cari || '') + '" autocomplete="off">' +
      '<p class="catatan">Daftar kota ini ada di dalam app, jadi bisa dipilih tanpa internet. Sekarang: <b>' + esc(W.info()) + '</b></p>' +
      '<div class="daftar"><button type="button" data-d="" aria-pressed="' + (!m) + '">Otomatis (GPS)</button>';
    W.daftar.forEach(function (d, i) {
      if (q && d.nama.toLowerCase().indexOf(q) < 0) return;
      h += '<button type="button" data-d="' + i + '" aria-pressed="' + (!!m && m.nama === d.nama) + '">' + esc(d.nama) + '</button>';
    });
    elIsi.innerHTML = h + '</div>';
    var inp = document.getElementById('cariDaerah');
    if (cari) { inp.focus(); inp.setSelectionRange(cari.length, cari.length); }
  }

  function renderSuara() {
    var S = window.Suara;
    var btn = function (j, t) { return '<button type="button" data-s="' + j + '">' + t + '</button>'; };
    elIsi.innerHTML = '<p class="catatan">Mesin suara: <b>' + esc(S.mesin()) + '</b><br>Tombol ini bunyi walau suara sedang dimatikan.</p>' +
      '<h3>Suara rakaat</h3><div class="daftar">' + btn(1, 'Wahidun rakaat') + btn(2, 'Itsnaani rakaat') + btn(3, 'Tsalaatsatun rakaat') + btn(4, "Arba'atun rakaat") + '</div>' +
      '<h3>Nada</h3><div class="daftar">' + btn('ting', 'Ting rakaat') + btn('selesai', 'Ting selesai') + btn('nada', 'Nada alarm') + '</div>' +
      '<h3>Alarm lengkap</h3><div class="daftar">' + btn('alarm', 'Nada + kalimat Inggris') + '</div>' +
      '<p class="catatan">Suara rakaat diputar dari file bawaan, tidak bergantung mesin TTS HP. Pastikan volume media nyala. Mau suara sendiri? Ganti <b>rakaat-1.mp3</b> sampai <b>rakaat-4.mp3</b> di folder <b>www/audio</b>.</p>';
  }

  function render() {
    for (var i = 0; i < tabs.length; i++) tabs[i].setAttribute('aria-pressed', String(tabs[i].getAttribute('data-tab') === tab));
    if (tab === 'hasil') elIsi.innerHTML = window.Riwayat.html();
    else if (tab === 'daerah') renderDaerah('');
    else renderSuara();
    elIsi.scrollTop = 0;
  }

  function buka(t) {
    tab = t || tab;
    render();
    if (!elSheet.open) elSheet.showModal();
  }
  function tutup() {
    if (elSheet.open) elSheet.close();
  }

  document.getElementById('btnMenu').addEventListener('click', function () { buka(); });
  document.getElementById('tutup').addEventListener('click', tutup);
  // Fallback light-dismiss jika browser belum mendukung atribut closedby="any"
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    var luar = false;
    var diLuar = function (e) {
      var r = elSheet.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    elSheet.addEventListener('pointerdown', function (e) { luar = diLuar(e); });
    elSheet.addEventListener('pointerup', function (e) { if (luar && diLuar(e)) tutup(); });
  }
  for (var i = 0; i < tabs.length; i++) {
    tabs[i].addEventListener('click', function () { tab = this.getAttribute('data-tab'); render(); });
  }

  var btnWaktu = document.getElementById('btnWaktu');
  var btnRingkas = document.getElementById('btnRingkasHari');
  if (btnWaktu) btnWaktu.addEventListener('click', function () { buka('daerah'); });
  if (btnRingkas) btnRingkas.addEventListener('click', function () { buka('hasil'); });

  elIsi.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'hapusRiwayat') {
      if (b.getAttribute('data-yakin')) {
        window.Riwayat.hapus();
        if (window.Rakaat) window.Rakaat.segarkan();
        render();
      } else { b.setAttribute('data-yakin', '1'); b.textContent = 'Yakin? Ketuk lagi'; }
    } else if (b.hasAttribute('data-s')) {
      window.Suara.uji(b.getAttribute('data-s'));
    } else if (b.hasAttribute('data-d')) {
      var d = b.getAttribute('data-d');
      window.Waktu.setDaerah(d === '' ? null : window.Waktu.daftar[+d]);
      renderDaerah(document.getElementById('cariDaerah').value);
    }
  });
  elIsi.addEventListener('input', function (e) { if (e.target.id === 'cariDaerah') renderDaerah(e.target.value); });
  window.Menu = { buka: buka };
})();
