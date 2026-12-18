/* Aturan hitung. Murni: tidak menyentuh tampilan maupun penyimpanan. */
(function (root) {
  'use strict';

  const JENIS = {
    masuk: { label: 'Saldo masuk', arah: 1 },
    keluar: { label: 'Saldo keluar', arah: -1 },
    pencairan: { label: 'Pencairan pinjaman', arah: -1 },
    pokok: { label: 'Pembayaran pokok', arah: 1 },
    bunga: { label: 'Pembayaran bunga', arah: 1 },
    denda: { label: 'Pembayaran denda', arah: 1 }
  };
  const TIPE_DENDA = ['tanpa', 'nominal', 'persen'];

  function hari(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return Math.round(Date.UTC(y, m - 1, d) / 86400000);
  }
  function isoDariHari(n) { return new Date(n * 86400000).toISOString().slice(0, 10); }
  function tanggalValid(s) {
    return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
      !isNaN(Date.parse(s + 'T00:00:00Z')) && isoDariHari(hari(s)) === s;
  }
  function hariIni() {
    const t = new Date();
    return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
  }

  function dendaPerHari(aturan, sisa) {
    if (sisa <= 0) return 0;
    if (aturan.tipe === 'nominal') return aturan.nilai;
    if (aturan.tipe === 'persen') return sisa * aturan.nilai / 100;
    return 0;
  }

  /* Tanggal yang sama n bulan kemudian; 31 Jan + 1 bulan = akhir Februari. */
  function tambahBulan(iso, n) {
    const [y, m, d] = iso.split('-').map(Number);
    const akhir = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
    return new Date(Date.UTC(y, m - 1 + n, Math.min(d, akhir))).toISOString().slice(0, 10);
  }

  /* Bunga tetap: total dikunci dari pokok awal dan lama pinjaman sampai jatuh
     tempo. Pelunasan lebih awal atau terlambat tidak mengubahnya. */
  function lamaBulan(pinjaman) {
    let n = 1;
    while (tambahBulan(pinjaman.tanggal, n) < pinjaman.jatuhTempo) n++;
    return n;
  }
  function bungaSatuan(pinjaman) {
    const b = pinjaman.bunga;
    if (!b || b.tipe === 'tanpa') return 0;
    return Math.round(b.tipe === 'nominal' ? b.nilai : pinjaman.pokok * b.nilai / 100);
  }
  function totalBungaTetap(pinjaman) {
    const satuan = bungaSatuan(pinjaman);
    return satuan && pinjaman.bunga.periode === 'bulan' ? satuan * lamaBulan(pinjaman) : satuan;
  }

  /* Denda dihitung per hari setelah jatuh tempo + masa tenggang, memakai sisa
     pokok di awal hari itu, dan berhenti ketika pokok lunas. */
  function hitung(pinjaman, transaksi, asOf) {
    const bayar = transaksi.filter(t => t.pinjamanId === pinjaman.id);
    const pokokTx = bayar.filter(t => t.jenis === 'pokok').sort((a, b) => a.tanggal < b.tanggal ? -1 : a.tanggal > b.tanggal ? 1 : 0);
    const jumlah = j => bayar.filter(t => t.jenis === j).reduce((s, t) => s + t.jumlah, 0);
    const dibayarPokok = jumlah('pokok');
    const dibayarDenda = jumlah('denda');
    const dibayarBunga = jumlah('bunga');
    /* Pinjaman macet: denda berhenti bertambah sejak ditandai. */
    const kini = pinjaman.macet ? Math.min(hari(asOf), hari(pinjaman.macet)) : hari(asOf);
    const tempo = hari(pinjaman.jatuhTempo);

    let sisa = pinjaman.pokok;
    let posisi = tempo + (pinjaman.denda.tenggang || 0);
    let akrual = 0;
    for (const t of pokokTx) {
      const d = Math.min(hari(t.tanggal), kini);
      if (d > posisi) {
        akrual += dendaPerHari(pinjaman.denda, sisa) * (d - posisi);
        posisi = d;
      }
      sisa -= t.jumlah;
    }
    if (kini > posisi) akrual += dendaPerHari(pinjaman.denda, sisa) * (kini - posisi);

    const totalDenda = Math.round(akrual);
    const sisaPokok = Math.max(0, pinjaman.pokok - dibayarPokok);
    const denda = Math.max(0, totalDenda - dibayarDenda);
    const totalBunga = totalBungaTetap(pinjaman);
    const bunga = Math.max(0, totalBunga - dibayarBunga);
    const rencanaBunga = Math.max(dibayarBunga, totalBunga);
    const status = sisaPokok + bunga + denda === 0 ? 'lunas' : pinjaman.macet ? 'macet' : kini >= tempo ? 'tempo' : 'belum';
    const rugi = status === 'macet' ? sisaPokok : 0;
    return {
      sisaPokok, bunga, denda, totalBunga, totalDenda, dibayarPokok, dibayarBunga, dibayarDenda, status, rugi,
      lewat: hari(asOf) - tempo, hutang: sisaPokok + bunga, pengembalian: pinjaman.pokok + rencanaBunga,
      laba: dibayarBunga + dibayarDenda - rugi,
      perkiraanLaba: status === 'macet' ? dibayarBunga + dibayarDenda - rugi : rencanaBunga + Math.max(totalDenda, dibayarDenda)
    };
  }

  /* Laba = bunga dan denda yang sudah diterima. Rugi = sisa pokok pinjaman macet,
     dicatat pada tanggal ditandai macet. Pokok bukan laba. */
  function labaRugi(d, asOf, dari, sampai) {
    const masuk = t => (!dari || t >= dari) && (!sampai || t <= sampai);
    const terima = j => d.transaksi.filter(t => t.jenis === j && masuk(t.tanggal)).reduce((s, t) => s + t.jumlah, 0);
    const bunga = terima('bunga'), denda = terima('denda');
    const rugi = d.pinjaman.filter(l => l.macet && masuk(l.macet)).reduce((s, l) => s + hitung(l, d.transaksi, asOf).rugi, 0);
    return { bunga, denda, rugi, bersih: bunga + denda - rugi };
  }

  /* Notifikasi yang akan datang, terdekat dulu. iOS membatasi 64 jadwal per
     aplikasi; daftar disusun ulang setiap kali data berubah atau aplikasi dibuka. */
  function jadwal(d, sekarang, rupiah) {
    const g = d.pengaturan.pengingat;
    const hasil = [];
    for (const l of d.pinjaman) {
      const nama = d.peminjam.find(p => p.id === l.peminjamId).nama;
      for (const n of new Set([-g.sebelum, 0, 1, 3, 7, 14, 21, 28])) {
        const tanggal = isoDariHari(hari(l.jatuhTempo) + n);
        const waktu = new Date(tanggal + 'T' + g.jam + ':00');
        if (waktu <= sekarang) continue;
        const h = hitung(l, d.transaksi, tanggal);
        if (h.status === 'lunas' || h.status === 'macet') continue;
        hasil.push({
          waktu, pinjamanId: l.id, peminjamId: l.peminjamId,
          judul: n < 0 ? `${nama} jatuh tempo ${-n} hari lagi` : n === 0 ? `${nama} jatuh tempo hari ini` : `${nama} lewat ${n} hari`,
          isi: `Saldo hutang ${rupiah(h.hutang)}` + (h.denda ? `, denda ${rupiah(h.denda)}` : '')
        });
      }
    }
    return hasil.sort((a, b) => a.waktu - b.waktu).slice(0, 60);
  }

  function saldo(transaksi) {
    return transaksi.reduce((s, t) => s + JENIS[t.jenis].arah * t.jumlah, 0);
  }

  function saring(transaksi, f) {
    return transaksi.filter(t =>
      (!f.dari || t.tanggal >= f.dari) && (!f.sampai || t.tanggal <= f.sampai) && (!f.jenis || t.jenis === f.jenis));
  }

  function kosong() {
    return {
      versi: 1, peminjam: [], pinjaman: [], transaksi: [],
      pengaturan: { tema: 'auto', denda: { tipe: 'tanpa', nilai: 0, tenggang: 0 }, bunga: { tipe: 'tanpa', nilai: 0, periode: 'sekali' }, pengingat: { aktif: false, sebelum: 3, jam: '08:00' } }
    };
  }

  /* Memeriksa file cadangan sebelum menggantikan data yang ada. */
  function periksa(d) {
    const gagal = m => { throw new Error(m); };
    const id = x => typeof x === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(x);
    const uang = x => Number.isSafeInteger(x) && x > 0;
    const teks = x => typeof x === 'string' ? x.slice(0, 500) : '';
    const aturan = a => {
      if (!a || !TIPE_DENDA.includes(a.tipe) || !Number.isFinite(a.nilai) || a.nilai < 0 ||
        !Number.isInteger(a.tenggang) || a.tenggang < 0) gagal('Aturan denda di file tidak valid.');
      return { tipe: a.tipe, nilai: a.nilai, tenggang: a.tenggang };
    };
    /* Data dari versi sebelum ada bunga dianggap tanpa bunga. */
    const bunga = b => {
      if (b === undefined) return { tipe: 'tanpa', nilai: 0, periode: 'sekali' };
      if (!b || !TIPE_DENDA.includes(b.tipe) || !Number.isFinite(b.nilai) || b.nilai < 0 || !['sekali', 'bulan'].includes(b.periode))
        gagal('Aturan bunga di file tidak valid.');
      return { tipe: b.tipe, nilai: b.nilai, periode: b.periode };
    };
    if (!d || d.versi !== 1 || ![d.peminjam, d.pinjaman, d.transaksi].every(Array.isArray)) gagal('Ini bukan file cadangan Dana Pinjam.');
    const semuaId = new Set();
    const unik = x => { if (!id(x) || semuaId.has(x)) gagal('Ada ID yang rusak atau ganda di file.'); semuaId.add(x); return x; };
    const hasil = kosong();
    hasil.peminjam = d.peminjam.map(p => {
      if (!p || !teks(p.nama).trim()) gagal('Ada peminjam tanpa nama di file.');
      return { id: unik(p.id), nama: teks(p.nama), telepon: teks(p.telepon), alamat: teks(p.alamat), identitas: teks(p.identitas), catatan: teks(p.catatan) };
    });
    const pem = new Set(hasil.peminjam.map(p => p.id));
    hasil.pinjaman = d.pinjaman.map(l => {
      if (!l || !pem.has(l.peminjamId) || !uang(l.pokok) || !tanggalValid(l.tanggal) || !tanggalValid(l.jatuhTempo) || l.jatuhTempo < l.tanggal || (l.macet && !tanggalValid(l.macet)))
        gagal('Ada pinjaman yang tidak valid di file.');
      return { id: unik(l.id), peminjamId: l.peminjamId, pokok: l.pokok, tanggal: l.tanggal, jatuhTempo: l.jatuhTempo, denda: aturan(l.denda), bunga: bunga(l.bunga), macet: l.macet || null };
    });
    const pin = new Set(hasil.pinjaman.map(p => p.id));
    hasil.transaksi = d.transaksi.map(t => {
      const terkait = t && ['pencairan', 'pokok', 'bunga', 'denda'].includes(t.jenis);
      if (!t || !Object.prototype.hasOwnProperty.call(JENIS, t.jenis) || !uang(t.jumlah) || !tanggalValid(t.tanggal) || (terkait && !pin.has(t.pinjamanId)))
        gagal('Ada transaksi yang tidak valid di file.');
      return { id: unik(t.id), jenis: t.jenis, jumlah: t.jumlah, tanggal: t.tanggal, pinjamanId: terkait ? t.pinjamanId : null, catatan: teks(t.catatan), dibuat: Number(t.dibuat) || 0 };
    });
    const s = d.pengaturan || {};
    hasil.pengaturan.tema = ['auto', 'terang', 'gelap'].includes(s.tema) ? s.tema : 'auto';
    if (s.denda) hasil.pengaturan.denda = aturan(s.denda);
    hasil.pengaturan.bunga = bunga(s.bunga);
    const g = s.pengingat;
    if (g && Number.isInteger(g.sebelum) && g.sebelum >= 0 && g.sebelum <= 30 && /^([01]\d|2[0-3]):[0-5]\d$/.test(g.jam))
      hasil.pengaturan.pengingat = { aktif: g.aktif === true, sebelum: g.sebelum, jam: g.jam };
    return hasil;
  }

  root.Logic = { JENIS, hari, isoDariHari, tanggalValid, hariIni, tambahBulan, lamaBulan, bungaSatuan, hitung, labaRugi, jadwal, saldo, saring, kosong, periksa };
})(typeof window !== 'undefined' ? window : globalThis);
