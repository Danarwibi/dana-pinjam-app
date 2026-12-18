(function () {
  'use strict';
  const L = window.Logic;
  const KUNCI = 'danapinjam.data';
  const KUNCI_CADANGAN = 'danapinjam.cadangan';
  const $ = (s, el = document) => el.querySelector(s);
  const main = $('#main'), sheet = $('#sheet');

  /* ---------- Format ---------- */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const angka = n => Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const rp = n => (n < 0 ? '−' : '') + 'Rp' + angka(n);
  const uang = n => `<span class="uang">${rp(n)}</span>`;
  const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const tgl = iso => { const [y, m, d] = iso.split('-'); return `${+d} ${BULAN[m - 1]} ${y}`; };
  const bacaUang = s => Number(String(s).replace(/\D/g, '')) || 0;
  const idBaru = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  const STATUS = { lunas: 'Lunas', belum: 'Belum lunas', tempo: 'Jatuh tempo', macet: 'Macet' };
  const badge = s => `<span class="status ${s}">${STATUS[s]}</span>`;

  /* ---------- Data ---------- */
  function muat() {
    const mentah = localStorage.getItem(KUNCI);
    if (!mentah) return L.kosong();
    try { return L.periksa(JSON.parse(mentah)); }
    catch (e) {
      localStorage.setItem(KUNCI + '.rusak', mentah);
      setTimeout(() => toast('Data tersimpan tidak terbaca. Pulihkan dari cadangan di Pengaturan.'), 300);
      return L.kosong();
    }
  }
  let db = muat();

  /* Perubahan baru dipakai hanya jika berhasil disimpan. */
  function simpan(ubah) {
    const baru = JSON.parse(JSON.stringify(db));
    ubah(baru);
    try { localStorage.setItem(KUNCI, JSON.stringify(baru)); }
    catch (e) { toast('Gagal menyimpan. Penyimpanan perangkat mungkin penuh.'); return false; }
    db = baru;
    jadwalkan();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    return true;
  }

  /* ---------- Notifikasi (hanya di aplikasi terpasang) ---------- */
  const cap = window.Capacitor;
  const terpasang = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  const panggil = (plugin, metode, opsi) => cap.nativePromise(plugin, metode, opsi || {});
  let antre = Promise.resolve();
  function jadwalkan() {
    if (!terpasang) return;
    antre = antre.then(async () => {
      const lama = (await panggil('LocalNotifications', 'getPending')).notifications;
      if (lama.length) await panggil('LocalNotifications', 'cancel', { notifications: lama.map(n => ({ id: n.id })) });
      if (!db.pengaturan.pengingat.aktif) return;
      const baru = L.jadwal(db, new Date(), rp);
      if (baru.length) await panggil('LocalNotifications', 'schedule', {
        notifications: baru.map((n, i) => ({ id: i + 1, title: n.judul, body: n.isi, schedule: { at: n.waktu, allowWhileIdle: true } }))
      });
    }).catch(() => toast('Notifikasi gagal dijadwalkan. Buka ulang aplikasi.'));
  }

  const peminjam = id => db.peminjam.find(p => p.id === id);
  const pinjaman = id => db.pinjaman.find(p => p.id === id);
  const hitung = l => L.hitung(l, db.transaksi, L.hariIni());
  const tx = (jenis, jumlah, tanggal, pinjamanId, catatan) =>
    ({ id: idBaru(), jenis, jumlah, tanggal, pinjamanId: pinjamanId || null, catatan: catatan || '', dibuat: Date.now() });

  /* ---------- Tampilan ---------- */
  const ui = { cari: '', status: '', dari: '', sampai: '', jenis: '', periode: 'semua' };

  function rute() {
    const h = location.hash.slice(1);
    if (h.startsWith('p/') && peminjam(h.slice(2))) return { nama: 'beranda', id: h.slice(2) };
    return { nama: ['saldo', 'laba', 'riwayat', 'atur'].includes(h) ? h : 'beranda' };
  }

  function gambar() {
    const r = rute();
    const t = db.pengaturan.tema;
    if (t === 'auto') delete document.documentElement.dataset.tema; else document.documentElement.dataset.tema = t;
    document.querySelectorAll('[data-nav]').forEach(a =>
      a.dataset.nav === r.nama ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
    main.className = r.nama === 'beranda' && db.peminjam.length ? 'lebar' : '';
    main.innerHTML = { beranda: () => vBeranda(r.id), saldo: vSaldo, laba: vLaba, riwayat: vRiwayat, atur: vAtur }[r.nama]();
    if (r.nama === 'beranda' && db.peminjam.length) gambarDaftar();
    if (r.nama === 'riwayat') gambarRiwayat();
  }

  function vBeranda(id) {
    if (!db.peminjam.length) return `<div class="stack"><h1>Dana Pinjam</h1>${ajakanPasang()}
      <div class="panel kosong"><h2>Belum ada peminjam</h2>
      <p class="muted">Tambahkan peminjam, lalu catat pinjamannya. Semua data tersimpan di perangkat ini.</p>
      <button class="btn utama" data-aksi="tambah-peminjam">Tambah peminjam</button>
      ${db.transaksi.length ? '' : '<button class="btn polos" data-aksi="contoh">Coba dengan data contoh</button>'}</div></div>`;
    const semua = db.pinjaman.map(hitung);
    const jml = k => semua.filter(h => h.status !== 'macet').reduce((s, h) => s + h[k], 0);
    const laba = L.labaRugi(db, L.hariIni()).bersih;
    return `<div class="belah ${id ? 'ada-detail' : ''}">
      <section class="kol-daftar stack">
        <div class="baris antara"><h1>Peminjam</h1><button class="btn utama" data-aksi="tambah-peminjam">Tambah</button></div>
        ${ajakanPasang()}
        <div class="hero"><p class="label">Total saldo hutang</p><p class="besar uang">${rp(jml('hutang'))}</p>
          <dl><div><dt class="label">Denda berjalan</dt><dd>${uang(jml('denda'))}</dd></div>
          <div><dt class="label">Dana tersedia</dt><dd>${uang(L.saldo(db.transaksi))}</dd></div>
          <div><dt class="label">${laba < 0 ? 'Rugi' : 'Laba'} bersih</dt><dd>${uang(Math.abs(laba))}</dd></div></dl></div>
        ${perhatian()}
        <input class="cari" type="search" id="cari" placeholder="Cari nama atau telepon" aria-label="Cari peminjam" value="${esc(ui.cari)}">
        <div class="chips" role="group" aria-label="Filter status">${[['', 'Semua'], ['tempo', STATUS.tempo], ['belum', STATUS.belum], ['lunas', STATUS.lunas], ['macet', STATUS.macet]].map(([k, n]) =>
          `<button class="chip" data-status="${k}" aria-pressed="${ui.status === k}">${n} ${k ? semua.filter(h => h.status === k).length : ''}</button>`).join('')}</div>
        <ul class="panel daftar" id="daftar"></ul>
      </section>
      <section class="kol-detail stack ${id ? '' : 'pilih'}">${id ? vDetail(id) : '<div class="panel kosong muted">Pilih peminjam untuk melihat data diri dan pinjamannya.</div>'}</section>
    </div>`;
  }

  /* Versi web: di iPhone, penyimpanan Safari terpisah dari aplikasi di Layar Utama
     dan bisa dihapus Safari, jadi pengguna diminta memasang sebelum mengisi data. */
  const layarUtama = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  let tawaranPasang = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); tawaranPasang = e; if (!sheet.open) gambar(); });
  window.addEventListener('appinstalled', () => { tawaranPasang = null; if (!sheet.open) gambar(); });
  function ajakanPasang() {
    if (terpasang || layarUtama) return '';
    if (ios) return `<div class="panel isi stack pasang"><h2>Pasang dulu sebelum mengisi data</h2>
      <ol><li>Buka halaman ini di Safari, lalu ketuk <strong>Bagikan</strong>. Jika tombolnya tidak terlihat, ketuk menu <strong>•••</strong> dulu.</li>
      <li>Pilih <strong>Tambah ke Layar Utama</strong>, lalu <strong>Tambah</strong>.</li>
      <li>Buka <strong>Dana Pinjam</strong> dari Layar Utama.</li></ol>
      <p class="small muted">Data yang diisi di Safari tidak ikut pindah ke aplikasi dan bisa terhapus.</p></div>`;
    if (tawaranPasang) return `<div class="panel isi stack pasang"><h2>Pasang di perangkat ini</h2>
      <p class="muted">Aplikasi muncul di layar utama dan bisa dibuka tanpa internet.</p>
      <button class="btn" data-aksi="pasang">Pasang aplikasi</button></div>`;
    return '';
  }

  function perhatian() {
    const sebelum = db.pengaturan.pengingat.sebelum;
    const aktif = db.pinjaman.map(hitung).filter(h => h.status === 'tempo' || h.status === 'belum');
    const lewat = aktif.filter(h => h.lewat > 0).length, kini = aktif.filter(h => h.lewat === 0).length, dekat = aktif.filter(h => h.lewat < 0 && -h.lewat <= sebelum).length;
    const teks = [lewat && `${lewat} pinjaman lewat jatuh tempo`, kini && `${kini} jatuh tempo hari ini`, dekat && `${dekat} jatuh tempo dalam ${sebelum} hari`].filter(Boolean);
    return teks.length ? `<p class="ingat"><strong>Perlu ditagih:</strong> ${teks.join(', ')}.</p>` : '';
  }

  function gambarDaftar() {
    const q = ui.cari.trim().toLowerCase();
    const urut = { tempo: 0, belum: 1, kosong: 2, macet: 3, lunas: 4 };
    const aktif = rute().id;
    const baris = [];
    for (const p of db.peminjam) {
      if (q && !(p.nama + ' ' + p.telepon).toLowerCase().includes(q)) continue;
      const milik = db.pinjaman.filter(l => l.peminjamId === p.id);
      for (const l of milik) { const h = hitung(l); if (!ui.status || h.status === ui.status) baris.push({ p, l, h, u: urut[h.status], d: l.jatuhTempo }); }
      if (!milik.length && !ui.status) baris.push({ p, u: urut.kosong, d: '' });
    }
    baris.sort((a, b) => a.u - b.u || a.d.localeCompare(b.d) || a.p.nama.localeCompare(b.p.nama));
    $('#daftar').innerHTML = baris.map(({ p, l, h }) => `<li><a class="item" href="#p/${p.id}" ${p.id === aktif ? 'aria-current="true"' : ''}>
      <div class="atas"><strong>${esc(p.nama)}</strong>${h ? badge(h.status) : ''}</div>
      ${h ? `<p class="hutang">${uang(h.hutang)}<span class="small muted">saldo hutang</span></p>${fakta(l, h)}` : '<p class="muted small">Belum ada pinjaman</p>'}</a></li>`).join('')
      || '<li class="kosong muted">Tidak ada peminjam yang cocok.</li>';
  }

  const fakta = (l, h) => `<dl class="fakta tgl">
    <div><dt>Tanggal pinjam</dt><dd>${tgl(l.tanggal)}</dd></div>
    <div><dt>Jatuh tempo</dt><dd>${tgl(l.jatuhTempo)}</dd></div>
    <div><dt>Denda berjalan</dt><dd class="${h.denda ? 'naik' : ''}">${uang(h.denda)}</dd></div></dl>`;

  function teksAturan(d) {
    if (d.tipe === 'tanpa') return 'Tanpa denda';
    return (d.tipe === 'nominal' ? rp(d.nilai) : String(d.nilai).replace('.', ',') + '% sisa pokok') + ' per hari' +
      (d.tenggang ? `, setelah tenggang ${d.tenggang} hari` : '');
  }
  function teksBunga(b) {
    if (b.tipe === 'tanpa') return 'Tanpa bunga';
    const bulan = b.periode === 'bulan';
    return (b.tipe === 'nominal' ? rp(b.nilai) : String(b.nilai).replace('.', ',') + '% dari pokok') + (bulan ? ' per bulan' : ', sekali');
  }
  function rincian(l, h) {
    const b = (k, v, c) => `<dt ${c ? 'class="jumlah"' : ''}>${k}</dt><dd ${c ? 'class="jumlah"' : ''}>${v}</dd>`;
    return `<dl class="data angka ringkas">${b('Pokok dipinjam', uang(l.pokok)) + b('Bunga', uang(h.pengembalian - l.pokok)) + b('Total pengembalian', uang(h.pengembalian), 1) +
      b('Pokok dibayar', uang(h.dibayarPokok)) + b('Bunga dibayar', uang(h.dibayarBunga)) + b('Sisa pokok', uang(h.sisaPokok)) + b('Sisa bunga', uang(h.bunga)) +
      b(h.laba < 0 ? 'Rugi saat ini' : 'Laba diterima', uang(Math.abs(h.laba)), 1) +
      (h.status === 'lunas' || h.status === 'macet' ? '' : b('Perkiraan laba', uang(h.perkiraanLaba)))}</dl>`;
  }
  function teksTempo(h) {
    if (h.status === 'lunas') return 'Pokok, bunga, dan denda sudah lunas';
    if (h.status === 'macet') return 'Ditandai macet. Denda tidak bertambah lagi';
    if (h.lewat > 0) return `Lewat ${h.lewat} hari`;
    return h.lewat === 0 ? 'Jatuh tempo hari ini' : `${-h.lewat} hari lagi`;
  }

  function vDetail(id) {
    const p = peminjam(id);
    const milik = db.pinjaman.filter(l => l.peminjamId === id).sort((a, b) => b.tanggal.localeCompare(a.tanggal));
    const data = [['Telepon', p.telepon], ['Alamat', p.alamat], ['No. identitas', p.identitas], ['Catatan', p.catatan]].filter(x => x[1]);
    return `<a class="kembali" href="#beranda">← Semua peminjam</a>
      <div class="panel isi stack"><h1>${esc(p.nama)}</h1>
        ${data.length ? `<dl class="data">${data.map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl>` : '<p class="muted">Data diri belum dilengkapi.</p>'}
        <div class="baris rata"><button class="btn utama" data-aksi="tambah-pinjaman" data-id="${id}">Catat pinjaman</button>
        <button class="btn" data-aksi="ubah-peminjam" data-id="${id}">Ubah data diri</button></div>
      </div>
      ${milik.map(l => { const h = hitung(l);
        const bayar = db.transaksi.filter(t => t.pinjamanId === l.id && t.jenis !== 'pencairan').sort(terbaru);
        return `<article class="panel"><div class="isi stack">
          <div class="baris antara"><h2>Pinjaman ${uang(l.pokok)}</h2>${badge(h.status)}</div>
          <div><p class="hutang">${uang(h.hutang)}<span class="small muted">saldo hutang</span></p>${fakta(l, h)}</div>
          ${rincian(l, h)}
          <p class="small muted">${teksTempo(h)}. Bunga: ${teksBunga(l.bunga)}. Denda: ${teksAturan(l.denda)}.</p>
          <div class="baris rata">${h.status === 'lunas' ? '' : `<button class="btn utama" data-aksi="bayar" data-id="${l.id}">Catat pembayaran</button>`}
          <button class="btn" data-aksi="ubah-pinjaman" data-id="${l.id}">Ubah pinjaman</button></div></div>
          ${bayar.length ? `<ul class="daftar" style="border-top:1px solid var(--line)">${bayar.map(t => barisTx(t, true)).join('')}</ul>` : ''}</article>`; }).join('')}`;
  }

  const terbaru = (a, b) => b.tanggal.localeCompare(a.tanggal) || b.dibuat - a.dibuat;
  function barisTx(t, ringkas) {
    const j = L.JENIS[t.jenis], l = t.pinjamanId && pinjaman(t.pinjamanId);
    const ket = [tgl(t.tanggal), !ringkas && l ? peminjam(l.peminjamId).nama : '', t.catatan].filter(Boolean).map(esc).join(' · ');
    return `<li><button class="item" data-aksi="lihat-tx" data-id="${t.id}"><div class="atas"><div><strong>${j.label}</strong><p class="small muted tgl">${ket}</p></div>
      <strong class="uang">${j.arah > 0 ? '+' : '−'}${rp(t.jumlah)}</strong></div></button></li>`;
  }

  function vSaldo() {
    const jml = j => db.transaksi.filter(t => t.jenis === j).reduce((s, t) => s + t.jumlah, 0);
    const manual = db.transaksi.filter(t => t.jenis === 'masuk' || t.jenis === 'keluar').sort(terbaru);
    return `<div class="stack"><h1>Saldo dana</h1>
      <div class="hero"><p class="label">Dapat dipinjamkan</p><p class="besar uang">${rp(L.saldo(db.transaksi))}</p></div>
      <div class="baris rata"><button class="btn utama" data-aksi="dana" data-jenis="masuk">Catat saldo masuk</button>
      <button class="btn" data-aksi="dana" data-jenis="keluar">Catat saldo keluar</button></div>
      <div class="panel isi"><dl class="data">${Object.keys(L.JENIS).map(k => `<dt>${L.JENIS[k].label}</dt><dd style="text-align:right">${L.JENIS[k].arah > 0 ? '+' : '−'}${uang(jml(k))}</dd>`).join('')}</dl></div>
      <h2>Saldo masuk dan keluar</h2>
      ${manual.length ? `<ul class="panel daftar">${manual.map(t => barisTx(t)).join('')}</ul>` : '<p class="panel kosong muted">Belum ada catatan. Mulai dengan mencatat modal sebagai saldo masuk.</p>'}</div>`;
  }

  function vLaba() {
    const kini = L.hariIni();
    const dari = { semua: '', bulan: kini.slice(0, 8) + '01', tahun: kini.slice(0, 5) + '01-01' }[ui.periode];
    const r = L.labaRugi(db, kini, dari, '');
    const semua = db.pinjaman.map(l => ({ l, h: hitung(l), p: peminjam(l.peminjamId) })).sort((a, b) => b.l.tanggal.localeCompare(a.l.tanggal));
    const sisa = semua.filter(x => x.h.status === 'tempo' || x.h.status === 'belum').reduce((s, x) => s + x.h.perkiraanLaba - x.h.laba, 0);
    return `<div class="stack"><h1>Laba rugi</h1>
      <div class="field"><label for="periode">Periode</label><select id="periode">${[['semua', 'Semua waktu'], ['bulan', 'Bulan ini'], ['tahun', 'Tahun ini']].map(([k, n]) => `<option value="${k}" ${k === ui.periode ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="hero"><p class="label">${r.bersih < 0 ? 'Rugi bersih' : 'Laba bersih'}</p><p class="besar uang">${rp(Math.abs(r.bersih))}</p></div>
      <div class="panel isi stack"><dl class="data angka"><dt>Bunga diterima</dt><dd>+${uang(r.bunga)}</dd><dt>Denda diterima</dt><dd>+${uang(r.denda)}</dd><dt>Rugi pinjaman macet</dt><dd>${uang(-r.rugi)}</dd>
        <dt class="jumlah">${r.bersih < 0 ? 'Rugi' : 'Laba'} bersih</dt><dd class="jumlah">${uang(Math.abs(r.bersih))}</dd></dl>
        <p class="small muted">Hanya uang yang sudah diterima yang dihitung sebagai laba. Pembayaran pokok dan saldo keluar tidak dihitung.</p></div>
      <div class="panel isi"><dl class="data angka"><dt>Perkiraan laba yang belum diterima</dt><dd><strong>${uang(sisa)}</strong></dd></dl></div>
      <h2>Per pinjaman, semua waktu</h2>
      ${semua.length ? `<ul class="panel daftar">${semua.map(({ l, h, p }) => `<li><a class="item" href="#p/${p.id}"><div class="atas"><strong>${esc(p.nama)}</strong>${badge(h.status)}</div>
        <dl class="data angka small"><dt>Pokok</dt><dd>${uang(l.pokok)}</dd><dt>Total pengembalian</dt><dd>${uang(h.pengembalian)}</dd><dt>${h.laba < 0 ? 'Rugi' : 'Laba diterima'}</dt><dd><strong>${uang(Math.abs(h.laba))}</strong></dd></dl></a></li>`).join('')}</ul>`
        : '<p class="panel kosong muted">Belum ada pinjaman.</p>'}</div>`;
  }

  function vRiwayat() {
    return `<div class="stack"><h1>Riwayat transaksi</h1>
      <div class="panel isi stack"><div class="dua">
        <div class="field"><label for="f-dari">Dari tanggal</label><input type="date" id="f-dari" data-filter="dari" value="${ui.dari}"></div>
        <div class="field"><label for="f-sampai">Sampai tanggal</label><input type="date" id="f-sampai" data-filter="sampai" value="${ui.sampai}"></div>
        <div class="field"><label for="f-jenis">Jenis</label><select id="f-jenis" data-filter="jenis"><option value="">Semua jenis</option>
        ${Object.keys(L.JENIS).map(k => `<option value="${k}" ${ui.jenis === k ? 'selected' : ''}>${L.JENIS[k].label}</option>`).join('')}</select></div></div></div>
      <div class="stack" id="hasil" aria-live="polite"></div></div>`;
  }
  function gambarRiwayat() {
    const ada = ui.dari || ui.sampai || ui.jenis;
    const list = L.saring(db.transaksi, ui).sort(terbaru);
    const hapus = ada ? '<button class="btn polos" data-aksi="hapus-filter">Hapus filter</button>' : '';
    const arah = a => list.filter(t => L.JENIS[t.jenis].arah === a).reduce((s, t) => s + t.jumlah, 0);
    $('#hasil').innerHTML = ui.dari && ui.sampai && ui.dari > ui.sampai
      ? `<div class="panel kosong"><p>Tanggal awal melewati tanggal akhir.</p>${hapus}</div>`
      : list.length ? `<div class="baris antara"><p class="muted">${list.length} transaksi · masuk ${uang(arah(1))} · keluar ${uang(arah(-1))}</p>${hapus}</div><ul class="panel daftar">${list.map(t => barisTx(t)).join('')}</ul>`
      : `<div class="panel kosong"><p>${ada ? 'Tidak ada transaksi yang cocok dengan filter.' : 'Belum ada transaksi.'}</p>${hapus}</div>`;
  }

  function teksPengingat() {
    const g = db.pengaturan.pengingat;
    const kapan = (g.sebelum ? `${g.sebelum} hari sebelum, ` : '') + 'pada hari jatuh tempo, lalu hari ke-1, 3, 7, 14, 21, dan 28 jika belum lunas';
    if (!terpasang) return `Beranda menampilkan pinjaman yang jatuh tempo dalam ${g.sebelum} hari. Versi web tidak bisa mengirim notifikasi saat aplikasi tertutup, jadi buka aplikasi secara berkala.`;
    return g.aktif ? `Notifikasi aktif pukul ${g.jam}: ${kapan}.` : 'Notifikasi mati.';
  }
  function formPengingat() {
    const g = db.pengaturan.pengingat;
    buka({
      judul: 'Pengingat jatuh tempo', tombol: 'Simpan',
      isi: (terpasang ? `<label class="cek"><input type="checkbox" name="aktif" ${g.aktif ? 'checked' : ''}><span>Kirim notifikasi di ponsel ini<br><span class="small muted">Nama peminjam dan jumlah hutang bisa terlihat di layar kunci.</span></span></label>` + field('jam', 'Pukul', { jenis: 'time', nilai: g.jam }) : '') +
        field('sebelum', 'Ingatkan berapa hari sebelumnya', { mode: 'numeric', nilai: g.sebelum }),
      async onKirim(form) {
        const s = {}, n = form.sebelum.value.trim(), jam = terpasang ? form.jam.value : g.jam, aktif = terpasang && form.aktif.checked;
        if (!/^\d{1,2}$/.test(n) || +n > 30) s.sebelum = 'Isi 0 sampai 30 hari.';
        if (!/^\d{2}:\d{2}$/.test(jam)) s.jam = 'Isi jam.';
        if (!bersih(form, s)) return;
        if (aktif) {
          let izin;
          try { izin = (await panggil('LocalNotifications', 'requestPermissions')).display; } catch (e) { izin = 'gagal'; }
          if (izin !== 'granted') return tolak('Notifikasi belum diizinkan', 'Izinkan notifikasi untuk Dana Pinjam di pengaturan ponsel, lalu aktifkan lagi di sini.');
        }
        if (simpan(d => { d.pengaturan.pengingat = { aktif, sebelum: +n, jam }; })) selesai('Pengingat disimpan');
      }
    });
  }

  function vAtur() {
    const akhir = localStorage.getItem(KUNCI_CADANGAN);
    const tema = db.pengaturan.tema;
    return `<div class="stack"><h1>Pengaturan</h1>
      <div class="panel isi field"><label for="tema">Tema</label><select id="tema">${[['auto', 'Ikuti perangkat'], ['terang', 'Terang'], ['gelap', 'Gelap']].map(([k, n]) => `<option value="${k}" ${k === tema ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="panel isi stack"><div><h2>Bunga dan denda bawaan</h2><p class="muted">Bunga: ${teksBunga(db.pengaturan.bunga)}. Denda: ${teksAturan(db.pengaturan.denda)}. Dipakai sebagai isian awal pinjaman baru.</p></div>
        <button class="btn" data-aksi="atur-denda">Ubah bunga dan denda bawaan</button></div>
      <div class="panel isi stack"><div><h2>Pengingat jatuh tempo</h2><p class="muted">${teksPengingat()}</p></div>
        <button class="btn" data-aksi="atur-pengingat">Ubah pengingat</button></div>
      <div class="panel isi stack"><div><h2>Cadangan</h2><p class="muted">Data hanya ada di perangkat ini. Simpan cadangan secara berkala agar tidak hilang. File cadangan memuat data diri peminjam dan tidak dienkripsi.</p>
        <p class="small">${akhir ? 'Cadangan terakhir dibuat ' + tgl(akhir) : 'Belum pernah dicadangkan'}</p></div>
        <div class="baris rata"><button class="btn utama" data-aksi="cadangkan">Buat cadangan</button><button class="btn" data-aksi="pulihkan">Pulihkan</button></div>
        <input type="file" id="file" accept=".json,application/json" hidden></div>
      <div class="panel isi stack"><div><h2>Hapus semua data</h2><p class="muted">Menghapus semua peminjam, pinjaman, dan transaksi.</p></div>
        <button class="btn" data-aksi="hapus-semua">Hapus semua data</button></div></div>`;
  }

  /* ---------- Formulir ---------- */
  let kirim = null;
  function buka({ judul, isi, tombol, onKirim, batal = 'Batal', siap }) {
    kirim = onKirim;
    sheet.innerHTML = `<form class="stack" novalidate><h2 id="sheet-judul">${judul}</h2>${isi}
      <div class="baris rata"><button type="button" class="btn" data-aksi="tutup">${batal}</button>${tombol ? `<button class="btn utama">${tombol}</button>` : ''}</div></form>`;
    if (!sheet.open) sheet.showModal();
    sheet.scrollTop = 0;
    if (siap) siap($('form', sheet));
  }
  const tutup = () => { kirim = null; if (sheet.open) sheet.close(); };
  function selesai(pesan) { tutup(); gambar(); toast(pesan); }

  function field(nama, label, o = {}) {
    const a = `id="i-${nama}" name="${nama}" aria-describedby="e-${nama}"`;
    const v = esc(o.nilai == null ? '' : o.nilai);
    const kontrol = o.jenis === 'area' ? `<textarea ${a} maxlength="500">${v}</textarea>`
      : o.pilihan ? `<select ${a}>${o.pilihan.map(([k, n]) => `<option value="${k}" ${k === o.nilai ? 'selected' : ''}>${n}</option>`).join('')}</select>`
      : o.jenis === 'uang' ? `<input ${a} inputmode="numeric" autocomplete="off" data-uang placeholder="Rp0" value="${o.nilai ? rp(o.nilai) : ''}">`
      : `<input ${a} type="${o.jenis || 'text'}" autocomplete="off" maxlength="200" ${o.mode ? `inputmode="${o.mode}"` : ''} ${o.max ? `max="${o.max}"` : ''} value="${v}">`;
    return `<div class="field" data-field="${nama}"><label for="i-${nama}">${label}</label>${kontrol}<p class="salah" id="e-${nama}"></p></div>`;
  }
  /* Menampilkan semua kesalahan sekaligus; true jika tidak ada. */
  function bersih(form, salah) {
    form.querySelectorAll('[data-field]').forEach(f => {
      const m = salah[f.dataset.field] || '';
      $('.salah', f).textContent = m;
      $('input,select,textarea', f).setAttribute('aria-invalid', m ? 'true' : 'false');
    });
    const pertama = $('[aria-invalid="true"]', form);
    if (pertama) pertama.focus();
    return !pertama;
  }
  const cekTanggal = v => !L.tanggalValid(v) ? 'Isi tanggal.' : v > L.hariIni() ? 'Tanggal tidak boleh di masa depan.' : '';

  const fieldDenda = d => field('tipe', 'Denda keterlambatan', { nilai: d.tipe, pilihan: [['tanpa', 'Tanpa denda'], ['nominal', 'Nominal tetap per hari'], ['persen', 'Persen dari sisa pokok per hari']] }) +
    `<div class="dua" data-denda>${field('nominal', 'Denda per hari', { jenis: 'uang', nilai: d.tipe === 'nominal' ? d.nilai : 0 })}
    ${field('persen', 'Persen per hari', { mode: 'decimal', nilai: d.tipe === 'persen' ? String(d.nilai).replace('.', ',') : '' })}
    ${field('tenggang', 'Masa tenggang (hari)', { mode: 'numeric', nilai: d.tenggang })}</div>`;
  const fieldBunga = b => field('btipe', 'Bunga atau margin', { nilai: b.tipe === 'tanpa' ? 'tanpa' : b.tipe + '-' + b.periode, pilihan: [['tanpa', 'Tanpa bunga'], ['nominal-sekali', 'Nominal, sekali untuk seluruh pinjaman'], ['persen-sekali', 'Persen dari pokok, sekali'], ['nominal-bulan', 'Nominal tetap per bulan'], ['persen-bulan', 'Persen dari pokok per bulan']] }) +
    field('bnominal', 'Jumlah bunga', { jenis: 'uang', nilai: b.tipe === 'nominal' ? b.nilai : 0 }) +
    field('bpersen', 'Persen bunga', { mode: 'decimal', nilai: b.tipe === 'persen' ? String(b.nilai).replace('.', ',') : '' });
  const bacaPersen = s => { const t = s.trim().replace(',', '.'); return /^\d+(\.\d+)?$/.test(t) ? Number(t) : 0; };
  function bacaBunga(form, salah) {
    const [tipe, periode = 'sekali'] = form.btipe.value.split('-');
    if (tipe === 'tanpa') return { tipe, nilai: 0, periode };
    const nilai = tipe === 'nominal' ? bacaUang(form.bnominal.value) : bacaPersen(form.bpersen.value);
    if (tipe === 'nominal' && !nilai) salah.bnominal = 'Isi bunga lebih dari nol.';
    if (tipe === 'persen' && !(nilai > 0 && nilai <= 100)) salah.bpersen = 'Isi angka antara 0 dan 100, misalnya 10.';
    return { tipe, nilai, periode };
  }
  function siapBunga(form) {
    const atur = () => {
      const t = form.btipe.value;
      $('[data-field="bnominal"]', form).style.display = t.startsWith('nominal') ? '' : 'none';
      $('[data-field="bpersen"]', form).style.display = t.startsWith('persen') ? '' : 'none';
    };
    form.btipe.addEventListener('change', atur); atur(); siapDenda(form);
  }
  /* Total pengembalian langsung terlihat saat formulir diisi. */
  function siapPratinjau(form) {
    siapBunga(form);
    const segar = () => {
      const s = {}, bunga = bacaBunga(form, s), l = { id: '-', pokok: bacaUang(form.pokok.value), tanggal: form.tanggal.value, jatuhTempo: form.tempo.value, bunga, denda: { tipe: 'tanpa', nilai: 0, tenggang: 0 } };
      const bisa = l.pokok && !Object.keys(s).length && L.tanggalValid(l.tanggal) && L.tanggalValid(l.jatuhTempo) && l.jatuhTempo >= l.tanggal;
      const n = bisa ? L.hitung(l, [], l.jatuhTempo).pengembalian : 0;
      $('#pratinjau', form).innerHTML = bisa ? `<dt>Pokok</dt><dd>${uang(l.pokok)}</dd><dt>Bunga${bunga.periode === 'bulan' ? ` ${L.lamaBulan(l)} bulan` : ''}, perkiraan laba</dt><dd>${uang(n - l.pokok)}</dd><dt class="jumlah">Total pengembalian</dt><dd class="jumlah">${uang(n)}</dd>`
        : '<dt>Total pengembalian</dt><dd>Lengkapi isian</dd>';
    };
    form.addEventListener('input', segar); form.addEventListener('change', segar); segar();
  }
  function siapDenda(form) {
    const atur = () => {
      const t = form.tipe.value;
      $('[data-denda]', form).hidden = t === 'tanpa';
      $('[data-denda]', form).style.display = t === 'tanpa' ? 'none' : '';
      $('[data-field="nominal"]', form).style.display = t === 'nominal' ? '' : 'none';
      $('[data-field="persen"]', form).style.display = t === 'persen' ? '' : 'none';
    };
    form.tipe.addEventListener('change', atur); atur();
  }
  function bacaDenda(form, salah) {
    const tipe = form.tipe.value;
    if (tipe === 'tanpa') return { tipe, nilai: 0, tenggang: 0 };
    const nilai = tipe === 'nominal' ? bacaUang(form.nominal.value) : bacaPersen(form.persen.value);
    if (tipe === 'nominal' && !nilai) salah.nominal = 'Isi denda lebih dari nol.';
    if (tipe === 'persen' && !(nilai > 0 && nilai <= 100)) salah.persen = 'Isi angka antara 0 dan 100, misalnya 0,5.';
    const tg = form.tenggang.value.trim() || '0';
    if (!/^\d{1,3}$/.test(tg)) salah.tenggang = 'Isi jumlah hari, 0 sampai 999.';
    return { tipe, nilai, tenggang: Number(tg) || 0 };
  }

  function formPeminjam(id) {
    const p = id ? peminjam(id) : {};
    buka({
      judul: id ? 'Ubah data diri' : 'Tambah peminjam', tombol: 'Simpan',
      isi: field('nama', 'Nama', { nilai: p.nama }) + field('telepon', 'Telepon (opsional)', { jenis: 'tel', nilai: p.telepon }) +
        field('alamat', 'Alamat (opsional)', { jenis: 'area', nilai: p.alamat }) + field('identitas', 'Nomor identitas (opsional)', { nilai: p.identitas }) +
        field('catatan', 'Catatan (opsional)', { jenis: 'area', nilai: p.catatan }) +
        (id ? `<button type="button" class="btn polos" data-aksi="hapus-peminjam" data-id="${id}">Hapus peminjam</button>` : ''),
      onKirim(form) {
        const v = {}; ['nama', 'telepon', 'alamat', 'identitas', 'catatan'].forEach(k => v[k] = form[k].value.trim());
        if (!bersih(form, v.nama ? {} : { nama: 'Isi nama peminjam.' })) return;
        const tujuan = id || idBaru();
        if (!simpan(d => id ? Object.assign(d.peminjam.find(x => x.id === id), v) : d.peminjam.push({ id: tujuan, ...v }))) return;
        if (!id) history.pushState(null, '', '#p/' + tujuan);
        selesai(id ? 'Data diri diperbarui' : 'Peminjam ditambahkan');
      }
    });
  }

  function formPinjaman(peminjamId) {
    const kini = L.hariIni(), ada = L.saldo(db.transaksi);
    buka({
      judul: `Catat pinjaman untuk ${esc(peminjam(peminjamId).nama)}`, tombol: 'Simpan pinjaman', siap: siapPratinjau,
      isi: field('pokok', 'Jumlah pokok', { jenis: 'uang' }) +
        `<div class="dua">${field('tanggal', 'Tanggal pinjam', { jenis: 'date', nilai: kini, max: kini })}${field('tempo', 'Jatuh tempo', { jenis: 'date', nilai: L.isoDariHari(L.hari(kini) + 30) })}</div>` +
        fieldBunga(db.pengaturan.bunga) + '<dl class="data angka ringkas" id="pratinjau" aria-live="polite"></dl>' + fieldDenda(db.pengaturan.denda) +
        `<label class="cek"><input type="checkbox" name="potong" checked><span>Kurangi dari dana tersedia (${uang(ada)})<br><span class="small muted">Matikan untuk pinjaman lama yang modalnya belum dicatat di sini.</span></span></label>`,
      onKirim(form) {
        const s = {}, pokok = bacaUang(form.pokok.value), tanggal = form.tanggal.value, jatuhTempo = form.tempo.value, potong = form.potong.checked;
        if (!pokok) s.pokok = 'Isi jumlah lebih dari nol.';
        else if (potong && pokok > ada) s.pokok = `Dana tersedia hanya ${rp(ada)}. Catat saldo masuk dulu atau matikan pilihan di bawah.`;
        if (cekTanggal(tanggal)) s.tanggal = cekTanggal(tanggal);
        if (!L.tanggalValid(jatuhTempo)) s.tempo = 'Isi tanggal jatuh tempo.';
        else if (jatuhTempo < tanggal) s.tempo = 'Tidak boleh sebelum tanggal pinjam.';
        const bunga = bacaBunga(form, s), denda = bacaDenda(form, s);
        if (!bersih(form, s)) return;
        const id = idBaru();
        if (simpan(d => { d.pinjaman.push({ id, peminjamId, pokok, tanggal, jatuhTempo, bunga, denda, macet: null }); if (potong) d.transaksi.push(tx('pencairan', pokok, tanggal, id)); })) selesai('Pinjaman dicatat');
      }
    });
  }

  function formUbahPinjaman(id) {
    const l = pinjaman(id);
    buka({
      judul: 'Ubah pinjaman', tombol: 'Simpan', siap: siapBunga,
      isi: `<p class="muted">Bunga dan denda dihitung ulang dari awal dengan aturan yang baru.</p>` + field('tempo', 'Jatuh tempo', { jenis: 'date', nilai: l.jatuhTempo }) + fieldBunga(l.bunga) + fieldDenda(l.denda) +
        (l.macet || hitung(l).sisaPokok ? `<button type="button" class="btn polos" data-aksi="macet" data-id="${id}">${l.macet ? 'Batalkan status macet' : 'Tandai macet'}</button>` : '') +
        `<button type="button" class="btn polos" data-aksi="hapus-pinjaman" data-id="${id}">Hapus pinjaman</button>`,
      onKirim(form) {
        const s = {}, jatuhTempo = form.tempo.value;
        if (!L.tanggalValid(jatuhTempo)) s.tempo = 'Isi tanggal jatuh tempo.';
        else if (jatuhTempo < l.tanggal) s.tempo = 'Tidak boleh sebelum tanggal pinjam.';
        const bunga = bacaBunga(form, s), denda = bacaDenda(form, s);
        if (bersih(form, s) && simpan(d => Object.assign(d.pinjaman.find(x => x.id === id), { jatuhTempo, bunga, denda }))) selesai('Pinjaman diperbarui');
      }
    });
  }

  function formBayar(id, awal) {
    const l = pinjaman(id), kini = L.hariIni(), h = hitung(l);
    const mode = [h.bunga && ['bunga', 'Bunga saja'], h.sisaPokok && ['pokok', 'Pokok saja'], ['lunas', 'Lunasi semua'], ['gabungan', 'Atur sendiri']].filter(Boolean);
    const a = awal || { tanggal: kini, mode: mode[0][0], bunga: l.bunga.periode === 'bulan' ? Math.min(h.bunga, L.bungaSatuan(l)) : h.bunga };
    /* Pembayaran pokok bertanggal mundur ikut mengubah denda, jadi denda dihitung dari keadaan setelahnya. */
    const setelah = (pokok, tanggal) => L.hitung(l, pokok && L.tanggalValid(tanggal) ? db.transaksi.concat(tx('pokok', Math.min(pokok, h.sisaPokok), tanggal, id)) : db.transaksi, kini);
    const baca = form => {
      const m = form.mode.value, v = { mode: m, tanggal: form.tanggal.value, catatan: form.catatan.value.trim(), pokok: 0, bunga: 0, denda: 0 };
      if (m === 'lunas') { const n = setelah(h.sisaPokok, v.tanggal); return Object.assign(v, { pokok: h.sisaPokok, bunga: n.bunga, denda: n.denda }); }
      for (const k of ['pokok', 'bunga', 'denda']) if (m === k || m === 'gabungan') v[k] = bacaUang(form[k].value);
      return v;
    };
    buka({
      judul: `Pembayaran ${esc(peminjam(l.peminjamId).nama)}`, tombol: 'Periksa pembayaran',
      isi: `<fieldset><legend>Peminjam membayar</legend><div class="pilihan">${mode.map(([k, n]) => `<label><input type="radio" name="mode" value="${k}" ${a.mode === k ? 'checked' : ''}>${n}</label>`).join('')}</div></fieldset>` +
        field('tanggal', 'Tanggal bayar', { jenis: 'date', nilai: a.tanggal, max: kini }) +
        field('bunga', 'Bayar bunga', { jenis: 'uang', nilai: a.bunga }) + field('pokok', 'Bayar pokok', { jenis: 'uang', nilai: a.pokok }) + field('denda', 'Bayar denda', { jenis: 'uang', nilai: a.denda }) +
        `<dl class="data angka ringkas" id="tagihan"></dl>` + field('catatan', 'Catatan (opsional)', { nilai: a.catatan }),
      siap(form) {
        const segar = () => {
          const v = baca(form), n = setelah(v.pokok, v.tanggal);
          for (const k of ['pokok', 'bunga', 'denda']) $(`[data-field="${k}"]`, form).style.display = v.mode === k || v.mode === 'gabungan' ? '' : 'none';
          $('#tagihan', form).innerHTML = `<dt>Sisa pokok</dt><dd>${uang(h.sisaPokok)}</dd><dt>Sisa bunga</dt><dd>${uang(n.bunga)}</dd><dt>Denda berjalan</dt><dd>${uang(n.denda)}</dd>
            <dt class="jumlah">Dibayar sekarang</dt><dd class="jumlah">${uang(v.pokok + v.bunga + v.denda)}</dd>`;
        };
        form.addEventListener('input', segar); segar();
      },
      onKirim(form) {
        const s = {}, v = baca(form), maks = setelah(v.pokok, v.tanggal);
        if (cekTanggal(v.tanggal)) s.tanggal = cekTanggal(v.tanggal);
        else if (v.tanggal < l.tanggal) s.tanggal = 'Tidak boleh sebelum tanggal pinjam.';
        if (!v.pokok && !v.bunga && !v.denda) s[v.mode === 'gabungan' ? 'bunga' : v.mode] = 'Isi jumlah pembayaran.';
        if (v.pokok > h.sisaPokok) s.pokok = `Melebihi sisa pokok ${rp(h.sisaPokok)}.`;
        if (v.bunga > maks.bunga) s.bunga = `Melebihi sisa bunga ${rp(maks.bunga)}.`;
        if (v.denda > maks.denda) s.denda = `Melebihi denda ${rp(maks.denda)}.`;
        if (!bersih(form, s)) return;
        const tambah = ['bunga', 'pokok', 'denda'].filter(k => v[k]).map(k => tx(k, v[k], v.tanggal, id, v.catatan));
        const n = L.hitung(l, db.transaksi.concat(tambah), kini);
        buka({
          judul: 'Simpan pembayaran ini?', tombol: 'Simpan pembayaran', batal: 'Kembali',
          isi: `<dl class="data angka"><dt>Peminjam</dt><dd>${esc(peminjam(l.peminjamId).nama)}</dd><dt>Tanggal</dt><dd>${tgl(v.tanggal)}</dd>
            ${[['Bunga', v.bunga], ['Pokok', v.pokok], ['Denda', v.denda]].filter(x => x[1]).map(([k, x]) => `<dt>${k}</dt><dd>${uang(x)}</dd>`).join('')}
            <dt class="jumlah">Total</dt><dd class="jumlah">${uang(v.pokok + v.bunga + v.denda)}</dd></dl>
            <p>Setelah ini: sisa pokok ${uang(n.sisaPokok)}, bunga ${uang(n.bunga)}, denda ${uang(n.denda)}. ${badge(n.status)}</p><p class="small muted">Aplikasi hanya mencatat. Tidak ada uang yang dipindahkan.</p>`,
          siap: f => { $('[data-aksi="tutup"]', f).dataset.aksi = 'kembali'; $('[data-aksi="kembali"]', f).onclick = () => formBayar(id, v); },
          onKirim() { if (simpan(d => d.transaksi.push(...tambah))) selesai(n.status === 'lunas' ? 'Pembayaran dicatat. Pinjaman lunas' : 'Pembayaran dicatat'); }
        });
      }
    });
  }

  function tandaiMacet(id) {
    const l = pinjaman(id), h = hitung(l);
    if (l.macet) { if (simpan(d => { d.pinjaman.find(x => x.id === id).macet = null; })) selesai('Status macet dibatalkan'); return; }
    tanya('Tandai pinjaman macet?', `Sisa pokok ${uang(h.sisaPokok)} dihitung sebagai rugi. Denda berhenti bertambah mulai hari ini. Pembayaran berikutnya tetap bisa dicatat, dan status ini bisa dibatalkan.`, 'Tandai macet',
      () => { if (simpan(d => { d.pinjaman.find(x => x.id === id).macet = L.hariIni(); })) selesai('Pinjaman ditandai macet'); });
  }

  function formDana(jenis) {
    const kini = L.hariIni(), ada = L.saldo(db.transaksi);
    buka({
      judul: jenis === 'masuk' ? 'Catat saldo masuk' : 'Catat saldo keluar', tombol: 'Simpan',
      isi: `<p class="muted">Dana tersedia ${uang(ada)}</p>` + field('jumlah', 'Jumlah', { jenis: 'uang' }) + field('tanggal', 'Tanggal', { jenis: 'date', nilai: kini, max: kini }) + field('catatan', 'Catatan (opsional)'),
      onKirim(form) {
        const s = {}, n = bacaUang(form.jumlah.value), t = form.tanggal.value;
        if (!n) s.jumlah = 'Isi jumlah lebih dari nol.';
        else if (jenis === 'keluar' && n > ada) s.jumlah = `Melebihi dana tersedia ${rp(ada)}.`;
        if (cekTanggal(t)) s.tanggal = cekTanggal(t);
        if (bersih(form, s) && simpan(d => d.transaksi.push(tx(jenis, n, t, null, form.catatan.value.trim())))) selesai('Transaksi dicatat');
      }
    });
  }

  function lihatTx(id) {
    const t = db.transaksi.find(x => x.id === id), l = t.pinjamanId && pinjaman(t.pinjamanId);
    buka({
      judul: L.JENIS[t.jenis].label, batal: 'Tutup',
      isi: `<dl class="data"><dt>Jumlah</dt><dd><strong>${uang(t.jumlah)}</strong></dd><dt>Tanggal</dt><dd>${tgl(t.tanggal)}</dd>${l ? `<dt>Peminjam</dt><dd>${esc(peminjam(l.peminjamId).nama)}</dd>` : ''}${t.catatan ? `<dt>Catatan</dt><dd>${esc(t.catatan)}</dd>` : ''}</dl>` +
        (t.jenis === 'pencairan' ? '<p class="muted">Untuk menghapus pencairan, hapus pinjamannya dari halaman peminjam.</p>' : `<button type="button" class="btn polos" data-aksi="hapus-tx" data-id="${id}">Hapus transaksi</button>`)
    });
  }

  function tanya(judul, pesan, tombol, lanjut) { buka({ judul, isi: `<p>${pesan}</p>`, tombol, onKirim: lanjut }); }
  const tolak = (judul, pesan) => buka({ judul, isi: `<p>${pesan}</p>`, batal: 'Tutup' });

  function hapusTx(id) {
    const sisa = db.transaksi.filter(t => t.id !== id);
    if (L.saldo(sisa) < 0 && L.saldo(sisa) < L.saldo(db.transaksi)) return tolak('Transaksi tidak dapat dihapus', 'Dana tersedia akan menjadi minus. Catat saldo masuk terlebih dahulu.');
    tanya('Hapus transaksi?', 'Saldo dan status pinjaman dihitung ulang. Tindakan ini tidak dapat dibatalkan.', 'Hapus transaksi',
      () => { if (simpan(d => { d.transaksi = d.transaksi.filter(t => t.id !== id); })) selesai('Transaksi dihapus'); });
  }
  function hapusPinjaman(id) {
    const sisa = db.transaksi.filter(t => t.pinjamanId !== id);
    if (L.saldo(sisa) < 0 && L.saldo(sisa) < L.saldo(db.transaksi)) return tolak('Pinjaman tidak dapat dihapus', 'Dana tersedia akan menjadi minus. Catat saldo masuk terlebih dahulu.');
    tanya('Hapus pinjaman?', 'Pencairan dan semua pembayarannya ikut terhapus dari riwayat. Tindakan ini tidak dapat dibatalkan.', 'Hapus pinjaman',
      () => { if (simpan(d => { d.pinjaman = d.pinjaman.filter(l => l.id !== id); d.transaksi = d.transaksi.filter(t => t.pinjamanId !== id); })) selesai('Pinjaman dihapus'); });
  }
  function hapusPeminjam(id) {
    if (db.pinjaman.some(l => l.peminjamId === id)) return tolak('Peminjam masih punya catatan pinjaman', 'Hapus pinjamannya terlebih dahulu jika peminjam ini memang ingin dihapus.');
    tanya('Hapus peminjam?', `Data diri ${esc(peminjam(id).nama)} akan dihapus. Tindakan ini tidak dapat dibatalkan.`, 'Hapus peminjam',
      () => { if (simpan(d => { d.peminjam = d.peminjam.filter(p => p.id !== id); })) { history.replaceState(null, '', '#beranda'); selesai('Peminjam dihapus'); } });
  }

  async function cadangkan() {
    const nama = `dana-pinjam-${L.hariIni()}.json`;
    const file = new File([JSON.stringify(db, null, 1)], nama, { type: 'application/json' });
    if (terpasang) {
      try {
        const { uri } = await panggil('Filesystem', 'writeFile', { path: nama, data: await file.text(), directory: 'CACHE', encoding: 'utf8' });
        await panggil('Share', 'share', { title: nama, files: [uri] });
      } catch (e) { if (!/cancel/i.test(e.message || '')) toast('Cadangan gagal dibuat. Coba lagi.'); return; }
      try { localStorage.setItem(KUNCI_CADANGAN, L.hariIni()); } catch (e) { /* hanya penanda */ }
      gambar(); return toast('File cadangan dibuat');
    }
    const sentuh = matchMedia('(pointer: coarse)').matches;
    try {
      if (sentuh && navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file] });
      else {
        const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = nama; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      }
    } catch (e) { if (e.name !== 'AbortError') toast('Cadangan gagal dibuat. Coba lagi.'); return; }
    try { localStorage.setItem(KUNCI_CADANGAN, L.hariIni()); } catch (e) { /* hanya penanda */ }
    gambar(); toast('File cadangan dibuat');
  }
  async function pulihkan(file) {
    let data;
    try { data = L.periksa(JSON.parse(await file.text())); }
    catch (e) { return tolak('File tidak dapat dipulihkan', e instanceof SyntaxError ? 'File ini bukan cadangan Dana Pinjam.' : esc(e.message)); }
    tanya('Ganti semua data?', `File berisi ${data.peminjam.length} peminjam, ${data.pinjaman.length} pinjaman, dan ${data.transaksi.length} transaksi. Data di perangkat ini akan diganti seluruhnya.`, 'Ganti data',
      () => { if (simpan(d => Object.assign(d, data))) selesai('Data dipulihkan'); });
  }

  function contoh() {
    const k = L.hari(L.hariIni()), t = n => L.isoDariHari(k + n);
    simpan(d => {
      d.transaksi.push(tx('masuk', 20000000, t(-90), null, 'Modal awal'));
      [['Siti Rahma', '0812-0000-0001', 3000000, -45, -12, { tipe: 'nominal', nilai: 10000, tenggang: 0 }, 1000000, -20, { tipe: 'persen', nilai: 10, periode: 'sekali' }, 0],
       ['Budi Santoso', '0812-0000-0002', 5000000, -20, 10, { tipe: 'persen', nilai: 0.5, tenggang: 3 }, 0, 0, { tipe: 'persen', nilai: 5, periode: 'bulan' }, 250000],
       ['Dewi Lestari', '0812-0000-0003', 1500000, -60, -30, { tipe: 'tanpa', nilai: 0, tenggang: 0 }, 1500000, -32, { tipe: 'nominal', nilai: 200000, periode: 'sekali' }, 200000]].forEach(([nama, telepon, pokok, a, b, denda, bayar, tb, bunga, bb]) => {
        const p = idBaru(), l = idBaru();
        d.peminjam.push({ id: p, nama, telepon, alamat: '', identitas: '', catatan: 'Data contoh' });
        d.pinjaman.push({ id: l, peminjamId: p, pokok, tanggal: t(a), jatuhTempo: t(b), bunga, denda, macet: null });
        d.transaksi.push(tx('pencairan', pokok, t(a), l));
        if (bayar) d.transaksi.push(tx('pokok', bayar, t(tb), l));
        if (bb) d.transaksi.push(tx('bunga', bb, t(tb), l));
      });
    });
    gambar(); toast('Data contoh ditambahkan');
  }

  let waktuToast;
  function toast(m) {
    const el = $('#toast'); el.textContent = m; el.classList.add('tampil');
    clearTimeout(waktuToast); waktuToast = setTimeout(() => el.classList.remove('tampil'), 3500);
  }

  /* ---------- Peristiwa ---------- */
  const AKSI = {
    'tambah-peminjam': () => formPeminjam(), 'ubah-peminjam': formPeminjam, 'hapus-peminjam': hapusPeminjam,
    'tambah-pinjaman': formPinjaman, 'ubah-pinjaman': formUbahPinjaman, 'hapus-pinjaman': hapusPinjaman, macet: tandaiMacet,
    bayar: id => formBayar(id), dana: (id, el) => formDana(el.dataset.jenis), 'lihat-tx': lihatTx, 'hapus-tx': hapusTx,
    tutup, cadangkan, contoh, pulihkan: () => $('#file').click(),
    'atur-pengingat': formPengingat,
    pasang: async () => { const t = tawaranPasang; if (!t) return; tawaranPasang = null; t.prompt(); await t.userChoice; gambar(); },
    'hapus-filter': () => { ui.dari = ui.sampai = ui.jenis = ''; gambar(); },
    'atur-denda': () => buka({
      judul: 'Bunga dan denda bawaan', tombol: 'Simpan', isi: fieldBunga(db.pengaturan.bunga) + fieldDenda(db.pengaturan.denda), siap: siapBunga,
      onKirim(form) { const s = {}, b = bacaBunga(form, s), a = bacaDenda(form, s); if (bersih(form, s) && simpan(d => { d.pengaturan.bunga = b; d.pengaturan.denda = a; })) selesai('Bunga dan denda bawaan disimpan'); }
    }),
    'hapus-semua': () => tanya('Hapus semua data?', 'Semua peminjam, pinjaman, dan transaksi akan hilang dari perangkat ini. Tindakan ini tidak dapat dibatalkan. Buat cadangan dulu jika data masih diperlukan.', 'Hapus semua data',
      () => { if (simpan(d => { d.peminjam = []; d.pinjaman = []; d.transaksi = []; })) selesai('Semua data dihapus'); })
  };
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-aksi]');
    if (b && AKSI[b.dataset.aksi]) return AKSI[b.dataset.aksi](b.dataset.id, b);
    const c = e.target.closest('[data-status]');
    if (c) { ui.status = c.dataset.status; document.querySelectorAll('[data-status]').forEach(x => x.setAttribute('aria-pressed', x === c)); gambarDaftar(); }
  });
  document.addEventListener('input', e => {
    const el = e.target;
    if (el.id === 'cari') { ui.cari = el.value; gambarDaftar(); }
    if (el.dataset.filter) { ui[el.dataset.filter] = el.value; gambarRiwayat(); }
  });
  /* Pemisah ribuan saat mengetik; posisi kursor dijaga dari kanan. Dibatasi 13 digit. */
  document.addEventListener('input', e => {
    const el = e.target;
    if (!el.hasAttribute('data-uang')) return;
    const kanan = el.value.length - el.selectionStart;
    const n = Number(el.value.replace(/\D/g, '').slice(0, 13));
    el.value = n ? rp(n) : '';
    const pos = Math.max(0, el.value.length - kanan);
    el.setSelectionRange(pos, pos);
  }, true);
  document.addEventListener('change', e => {
    if (e.target.id === 'periode') { ui.periode = e.target.value; gambar(); $('#periode').focus(); }
    if (e.target.id === 'tema') { const v = e.target.value; if (simpan(d => { d.pengaturan.tema = v; })) gambar(); }
    if (e.target.id === 'file' && e.target.files[0]) { pulihkan(e.target.files[0]); e.target.value = ''; }
  });
  sheet.addEventListener('submit', e => { e.preventDefault(); if (kirim) kirim(e.target); });
  sheet.addEventListener('close', () => { kirim = null; });
  window.addEventListener('hashchange', () => { tutup(); gambar(); window.scrollTo(0, 0); });
  window.addEventListener('storage', e => { if (e.key === KUNCI) { db = muat(); tutup(); gambar(); } });
  /* Denda dan status mengikuti pergantian hari saat aplikasi dibuka kembali. */
  let hariTampil = L.hariIni();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) jadwalkan(); if (!document.hidden && L.hariIni() !== hariTampil) { hariTampil = L.hariIni(); if (!sheet.open) gambar(); } });

  gambar();
  jadwalkan();
  if (!terpasang && 'serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
