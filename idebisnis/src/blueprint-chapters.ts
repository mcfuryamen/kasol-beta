import type { ChapterSection } from "./snack-box-content";

/* Jumlah dan urutan bab mengikuti cara tiap usaha benar-benar berjalan,
   bukan template seragam. Snack Box Rumahan memakai konten lengkapnya
   sendiri (10 bab + worksheet); outline di bawah untuk blueprint lain
   disusun dari konteks bisnisnya masing-masing:
   Dimsum Frozen 9 bab, Kopi Gerobakan 8 bab, Laundry Kiloan 11 bab,
   Toko Kelontong Modern 9 bab, Agen Rosok & Bank Sampah 8 bab.
   Jumlah checklist per bab di sini harus sinkron dengan
   CHECKLIST_COUNTS di server/src/actions.ts. */

export type BlueprintSlug =
  | "snack-box-rumahan"
  | "dimsum-frozen"
  | "kopi-gerobak"
  | "laundry-kiloan"
  | "toko-kelontong"
  | "rosok-lapak";

export interface Chapter {
  title: string;
  subtitle: string;
  summary: string;
  sections?: ChapterSection[];
  checklist: string[];
}

export const CHAPTER_OUTLINES: Record<
  Exclude<BlueprintSlug, "snack-box-rumahan">,
  Chapter[]
> = {
  "dimsum-frozen": [
    {
      title: "Pasar Dua Jalur",
      subtitle: "Pembeli kukus siap makan dan reseller frozen itu beda kebutuhan",
      summary:
        "Dimsum frozen hidup dari dua jalur sekaligus: pembeli yang mau langsung makan dan reseller yang butuh stok tahan simpan. Bab ini memetakan keduanya di sekitarmu — siapa yang beli per porsi, siapa yang sanggup ambil per pack secara rutin, dan harga pesaing di tiap jalur sebelum kamu produksi batch pertama.",
      checklist: [
        "Daftar pesaing dimsum kukus dan frozen terdekat beserta harganya",
        "Petakan calon reseller: toko frozen, kantin, dan penjual online sekitar",
        "Bagikan tester kukus dan catat siapa yang bertanya harga pack frozen",
      ],
    },
    {
      title: "Menu, Kemasan & Harga Dua Jalur",
      subtitle: "Varian inti, isi pack, harga eceran vs harga reseller",
      summary:
        "Menu ramping lebih mudah konsisten: siomay ayam-udang sebagai andalan, hakau dan lumpia kulit tahu sebagai pelengkap. Bab ini menyusun isi pack frozen, saus pendamping, minimal order reseller, dan selisih harga eceran–reseller yang tetap menyisakan margin untukmu.",
      checklist: [
        "Kunci 3 varian inti dan isi tiap pack frozen",
        "Tetapkan harga eceran per porsi dan harga reseller per pack",
        "Tulis minimal order dan aturan ongkir untuk reseller",
      ],
    },
    {
      title: "Modal, Freezer & HPP",
      subtitle: "Kapasitas simpan menentukan berapa banyak yang bisa kamu produksi",
      summary:
        "Freezer adalah pabrik sekaligus gudangmu: kapasitasnya menentukan ukuran batch dan berapa lama stok bisa menunggu pembeli. Bab ini menghitung modal alat, biaya listrik freezer, dan HPP per pcs, per porsi kukus, dan per pack frozen supaya dua jalur harganya sama-sama masuk akal.",
      checklist: [
        "Hitung kapasitas freezer dalam pack dan kebutuhan listriknya",
        "Hitung HPP per pcs, per porsi, dan per pack pakai Kalkulator Untung",
        "Pisahkan belanja alat wajib dari yang bisa menyusul",
      ],
    },
    {
      title: "Bahan & Konsistensi Adonan",
      subtitle: "Ayam, udang, dan kulit yang hasilnya sama di tiap batch",
      summary:
        "Rasa dimsum runtuh kalau kualitas ayam dan udang berubah-ubah atau takaran adonan mengandalkan perasaan. Bab ini membahas patokan memilih bahan, supplier cadangan, dan standar timbangan adonan serta isian per pcs supaya batch kesepuluh rasanya sama dengan batch pertama.",
      checklist: [
        "Bandingkan harga dan kualitas 2–3 supplier ayam, udang, dan kulit",
        "Tulis resep standar per batch dengan timbangan gram",
        "Uji satu batch penuh dan catat hasil rasa serta teksturnya",
      ],
    },
    {
      title: "Produksi Batch & Pembekuan",
      subtitle: "Dari adonan, kukus, dinginkan, sampai vacuum dan label tanggal",
      summary:
        "Produksi dimsum berjalan per batch, bukan per pesanan. Urutannya menentukan keamanan dan tekstur: bentuk, kukus, dinginkan dengan benar, bekukan, vacuum, lalu labeli tanggal produksi. Bab ini menyusun alur batch yang bisa dikerjakan sendiri tanpa stok menumpuk di suhu ruang.",
      checklist: [
        "Tulis urutan produksi batch dari adonan sampai masuk freezer",
        "Tetapkan standar cek kualitas sebelum dimsum dibekukan",
        "Buat format label: varian, isi, tanggal produksi, dan tanggal kedaluwarsa",
        "Catat waktu dan hasil satu batch penuh sebagai patokan kapasitas",
      ],
    },
    {
      title: "Stok Frozen & Rantai Dingin",
      subtitle: "Rotasi FIFO, stok pengaman, dan rencana kalau freezer bermasalah",
      summary:
        "Stok frozen hanya bernilai selama rantai dinginnya tidak putus. Bab ini mengatur rotasi first-in-first-out, stok pengaman per varian, cara mengantar tanpa mencairkan isi pack, dan rencana cadangan bila listrik padam atau freezer rusak saat stok sedang penuh.",
      checklist: [
        "Susun rak freezer per varian dengan rotasi FIFO",
        "Tetapkan stok minimum dan stok maksimum tiap varian",
        "Siapkan rencana cadangan listrik padam dan freezer rusak",
      ],
    },
    {
      title: "Jualan Kukus & Reseller",
      subtitle: "WhatsApp, marketplace, titip toko frozen, dan script penawaran",
      summary:
        "Jalur kukus menangkap pembeli harian, jalur reseller menghabiskan stok dalam jumlah besar. Bab ini berisi cara menawarkan pack ke toko frozen dan kantin, script WhatsApp untuk dua jenis pembeli itu, serta aturan tempo pembayaran yang tidak mengunci modal bahanmu.",
      checklist: [
        "Siapkan katalog dua jalur: menu kukus dan daftar harga reseller",
        "Tawarkan pack tester ke 10 calon reseller pertama",
        "Catat sumber tiap order dan syarat bayar tiap reseller",
      ],
    },
    {
      title: "Operasional & KPI",
      subtitle: "Jadwal produksi, stok di kaki5, dan margin per jalur",
      summary:
        "Dua jalur penjualan harus dibaca terpisah: margin kukus bisa sehat sementara margin reseller bocor, atau sebaliknya. Bab ini mengatur jadwal produksi mengikuti stok, pencatatan varian dan stok frozen di kaki5, serta KPI mingguan per jalur termasuk retur dan komplain.",
      checklist: [
        "Buat jadwal produksi berdasarkan stok, bukan tebakan",
        "Aktifkan kaki5 dan isi varian, harga dua jalur, serta stok awal",
        "Review margin, retur, dan stok kedaluwarsa tiap akhir minggu",
      ],
    },
    {
      title: "Target 90 Hari & Checklist Jalan",
      subtitle: "Milestone reseller, risiko rantai dingin, dan keputusan varian",
      summary:
        "Tiga bulan pertama dipakai membuktikan jalur mana yang benar-benar menghidupi usaha: kukus harian, reseller, atau kombinasi keduanya. Bab penutup ini menyusun target bertahap, pencegahan risiko utama, dan checklist eksekusi sampai keputusan menambah freezer atau varian diambil dari data.",
      checklist: [
        "Tulis target porsi kukus dan pack reseller 30/60/90 hari",
        "Siapkan pencegahan risiko freezer dan bahan tidak konsisten",
        "Tentukan batas stok mati sebelum varian dievaluasi ulang",
      ],
    },
  ],
  "kopi-gerobak": [
    {
      title: "Titik Mangkal & Jam Ramai",
      subtitle: "Lokasi dan jam menentukan jualan kopi gerobak lebih dari menu",
      summary:
        "Kopi gerobakan menang di titik dan jam yang tepat: gerbang sekolah pagi hari, area kantor saat istirahat, lapangan olahraga sore hari. Bab ini membantumu mengamati arus orang di beberapa titik calon mangkal, mengecek izin dan retribusi setempat, dan memilih jadwal mangkal yang realistis.",
      checklist: [
        "Amati 3 titik calon mangkal pada jam pagi, siang, dan sore",
        "Catat pesaing minuman di tiap titik beserta harganya",
        "Cek izin mangkal dan biaya retribusi di titik pilihan",
        "Pilih 2 titik utama dan 1 titik cadangan",
      ],
    },
    {
      title: "Menu Ramping & Harga Cup",
      subtitle: "Satu menu andalan, sedikit varian, harga kaki lima",
      summary:
        "Gerobak kecil tidak sanggup membawa menu kafe. Es kopi susu jadi andalan, ditemani kopi hitam dan dua–tiga varian non-kopi untuk pembeli yang tidak minum kopi. Bab ini menyusun menu, ukuran cup, dan harga yang tetap terjangkau pelajar dan pekerja tanpa mengorbankan margin.",
      checklist: [
        "Kunci menu andalan dan maksimal 4 varian pendamping",
        "Tetapkan ukuran cup dan harga tiap menu",
        "Tentukan promo pembuka yang tidak membakar margin",
      ],
    },
    {
      title: "Gerobak, Modal & HPP per Cup",
      subtitle: "Booth lipat, cooler box, sealer, dan titik impas harian",
      summary:
        "Modal kopi gerobakan habis di gerobak atau booth lipat, dispenser, cooler box, dan cup sealer — bukan di mesin espresso mahal. Bab ini merinci belanja awal, menghitung HPP per cup termasuk es dan cup, lalu menerjemahkannya jadi target cup per hari supaya titik mangkalmu terbukti layak.",
      checklist: [
        "Buat daftar belanja gerobak wajib vs menyusul",
        "Hitung HPP per cup dan BEP cup per hari pakai Kalkulator Untung",
        "Siapkan dana cadangan bahan dan es untuk 2 minggu pertama",
      ],
    },
    {
      title: "Bahan & Standar Rasa",
      subtitle: "Base kopi, susu, gula aren, dan takaran yang tidak berubah-ubah",
      summary:
        "Pembeli kembali karena rasa cup hari ini sama dengan kemarin. Bab ini membahas pilihan base kopi, susu dan krimer, gula aren cair, kualitas es batu, serta takaran standar per cup yang ditulis dan ditempel di gerobak supaya siapa pun yang meracik hasilnya sama.",
      checklist: [
        "Bandingkan harga kopi, susu, dan gula aren dari 2–3 supplier",
        "Tulis takaran standar tiap menu dalam mililiter dan gram",
        "Uji rasa menu andalan ke 10 calon pembeli di titik mangkal",
      ],
    },
    {
      title: "SOP Buka, Seduh & Tutup",
      subtitle: "Setup cepat, antrean rapi, stok es dan cup terkendali",
      summary:
        "Jam ramai kopi gerobakan pendek, jadi kecepatan setup dan meracik menentukan berapa cup terjual. Bab ini menyusun urutan buka gerobak, standar kebersihan, cara menangani antrean, pencatatan penjualan di kaki5, sampai rekap kas dan sisa bahan saat tutup.",
      checklist: [
        "Tulis urutan setup gerobak sampai siap jualan",
        "Tetapkan stok minimum es, cup, susu, dan base kopi per sesi",
        "Aktifkan kaki5 dan isi menu serta harga cup",
        "Biasakan rekap kas dan sisa bahan tiap tutup",
      ],
    },
    {
      title: "Jualan di Titik & Pesanan Kantor",
      subtitle: "Jadwal mangkal yang dikenal pembeli dan preorder WhatsApp",
      summary:
        "Pembeli gerobak datang karena tahu kamu mangkal di mana dan jam berapa. Bab ini mengatur jadwal mangkal yang konsisten, penanda gerobak yang mudah dikenali, serta pesanan WhatsApp untuk kantor dan rombongan olahraga yang mengisi jam sepi tanpa menambah titik.",
      checklist: [
        "Umumkan jadwal mangkal tetap di gerobak dan WhatsApp",
        "Siapkan format preorder untuk pesanan kantor/rombongan",
        "Catat sumber penjualan: titik mangkal atau preorder",
      ],
    },
    {
      title: "Catatan Titik & KPI",
      subtitle: "Cup per titik, cup per jam, dan waste susu serta es",
      summary:
        "Titik yang ramai belum tentu menguntungkan kalau waste susu dan esnya besar atau jam ramainya terlalu pendek. Bab ini membaca penjualan per titik dan per jam dari kaki5, menghitung waste, dan memberi patokan kapan bertahan, pindah jam, atau pindah titik.",
      checklist: [
        "Catat cup terjual per titik dan per sesi mangkal",
        "Hitung waste susu, es, dan cup tiap minggu",
        "Review titik terlemah dan putuskan pindah jam atau pindah titik",
      ],
    },
    {
      title: "30 Hari Pertama & Rencana Hujan",
      subtitle: "Uji titik, target cup, dan cadangan saat cuaca buruk",
      summary:
        "Sebulan pertama adalah masa uji titik, bukan masa membuktikan menu. Bab penutup ini menyusun target cup bertahap, rencana cadangan saat hujan berkepanjangan atau titik ditutup, dan batas waktu evaluasi sebelum modal tambahan dikeluarkan untuk gerobak kedua.",
      checklist: [
        "Tulis target cup per hari untuk minggu 1–4",
        "Siapkan titik dan jadwal cadangan untuk musim hujan",
        "Tentukan batas rugi sebelum titik dievaluasi ulang",
      ],
    },
  ],
  "laundry-kiloan": [
    {
      title: "Pasar & Radius Layanan",
      subtitle: "Kos, kontrakan, dan keluarga sibuk dalam radius 1–2 km",
      summary:
        "Laundry kiloan hidup dari pelanggan berulang di radius dekat: penghuni kos dan kontrakan, keluarga sibuk, dan usaha kecil yang butuh cucian bersih tepat waktu. Bab ini memetakan kepadatan calon pelanggan, harga pesaing per kilo, dan celah layanan seperti antar-jemput atau ekspres.",
      checklist: [
        "Petakan kos, kontrakan, dan perumahan dalam radius 2 km",
        "Daftar pesaing laundry beserta harga kiloan dan ekspresnya",
        "Tanya 10 calon pelanggan soal frekuensi dan keluhan laundry lama",
      ],
    },
    {
      title: "Lokasi, Air & Listrik",
      subtitle: "Sewa tempat, debit air, daya listrik, dan pembuangan",
      summary:
        "Laundry gagal sering bukan karena sepi, tapi karena air kecil, listrik tidak kuat, atau biaya sewa memakan margin. Bab ini mengecek kelayakan lokasi sebelum tanda tangan sewa: debit dan kualitas air, daya listrik untuk mesin dan pengering, drainase, serta aturan lingkungan setempat.",
      checklist: [
        "Ukur debit air dan cek kebutuhan tandon serta filter",
        "Hitung total daya mesin cuci, pengering, dan setrika uap",
        "Cek drainase, ventilasi, dan aturan lingkungan untuk usaha laundry",
        "Bandingkan total biaya sewa + utilitas 2–3 lokasi calon",
      ],
    },
    {
      title: "Paket Layanan & Harga",
      subtitle: "Reguler, ekspres, satuan, minimal kilo, dan antar-jemput",
      summary:
        "Harga per kilo saja tidak cukup: pelanggan membandingkan kecepatan, hasil setrika, dan kemudahan antar-jemput. Bab ini menyusun paket reguler dan ekspres, harga satuan untuk bed cover dan jas, minimal order, serta aturan garansi cucian yang jelas sejak awal.",
      checklist: [
        "Tetapkan harga reguler, ekspres, dan layanan satuan",
        "Tulis minimal kilo, tarif antar-jemput, dan radius gratis antar",
        "Susun aturan garansi dan batas tanggung jawab cucian",
      ],
    },
    {
      title: "Mesin, Modal & Biaya per Kilo",
      subtitle: "Kapasitas cuci-kering dan HPP utilitas yang sering bocor",
      summary:
        "Modal laundry terkonsentrasi di mesin cuci, pengering, dan setrika uap, sementara biaya jalanannya habis di air, listrik, deterjen, dan gas. Bab ini menghitung kapasitas kilo per hari dari mesin yang dipilih dan biaya per kilo supaya harga jual tidak sekadar meniru pesaing.",
      checklist: [
        "Hitung kapasitas cuci dan kering per hari dari mesin pilihan",
        "Hitung biaya air, listrik, deterjen, dan gas per kilo",
        "Pisahkan mesin wajib dari tambahan yang menunggu order stabil",
      ],
    },
    {
      title: "Penerimaan & Penandaan",
      subtitle: "Timbang di depan pelanggan, tag pakaian, dan nota yang jelas",
      summary:
        "Sengketa laundry hampir selalu mulai di meja penerimaan: berat dipersoalkan, pakaian tertukar, atau noda lama diklaim baru. Bab ini menyusun cara menimbang di depan pelanggan, memberi tag tiap pakaian, mencatat kondisi khusus, dan menerbitkan nota dari aplikasi Laundry.",
      checklist: [
        "Buat alur terima: timbang, hitung potong, tag, lalu nota",
        "Siapkan format catatan noda, kerusakan, dan permintaan khusus",
        "Aktifkan aplikasi Laundry dan isi layanan serta harga awal",
        "Uji alur penerimaan dengan cucian contoh sampai nota terbit",
      ],
    },
    {
      title: "Alur Cuci, Kering & Setrika",
      subtitle: "Sortir, dosis deterjen, antrean mesin, dan cek kualitas",
      summary:
        "Kualitas laundry ditentukan urutan kerja yang tidak dilompati: sortir warna dan bahan, dosis deterjen sesuai beban, pengeringan tuntas, setrika, lalu cek akhir. Bab ini menyusun alur per batch cucian supaya hasil konsisten dan pakaian tidak tertukar antar pelanggan.",
      checklist: [
        "Tulis standar sortir warna, bahan, dan tingkat kotor",
        "Tetapkan dosis deterjen dan pelembut per beban mesin",
        "Susun antrean mesin berdasarkan janji selesai pelanggan",
        "Buat cek kualitas sebelum cucian masuk tahap packing",
      ],
    },
    {
      title: "Packing, Rak & Serah Terima",
      subtitle: "Label nama, rak per tanggal selesai, dan cek jumlah potong",
      summary:
        "Cucian bersih yang salah rak sama buruknya dengan cucian kotor. Bab ini mengatur packing dan parfum, pelabelan nama dan tanggal, susunan rak supaya mudah ditemukan, serta cek jumlah potong dan pembayaran saat serah terima ke pelanggan.",
      checklist: [
        "Buat format label packing: nama, tanggal masuk, tanggal selesai",
        "Susun rak berdasarkan tanggal selesai dan status bayar",
        "Tulis langkah serah terima dan penanganan komplain di tempat",
      ],
    },
    {
      title: "Antar-Jemput & Pelanggan Berulang",
      subtitle: "Rute jemput, jadwal WhatsApp, dan langganan kos",
      summary:
        "Antar-jemput memperluas radius tanpa membuka cabang, asal rutenya terjadwal dan tidak memakan jam produksi. Bab ini mengatur jadwal jemput per area, format order WhatsApp, penawaran langganan untuk kos dan keluarga, serta cara menjaga pelanggan tetap kembali tiap minggu.",
      checklist: [
        "Buat jadwal dan rute antar-jemput per area",
        "Siapkan format order WhatsApp: nama, alamat, estimasi kilo",
        "Tawarkan paket langganan ke 10 pelanggan pertama",
      ],
    },
    {
      title: "Karyawan, Shift & Standar Kerja",
      subtitle: "Pembagian tugas, target kilo per shift, dan kas harian",
      summary:
        "Begitu order melewati kemampuan satu orang, laundry butuh pembagian tugas yang jelas antara penerimaan, produksi, dan antar-jemput. Bab ini menyusun kebutuhan karyawan per volume kilo, standar kerja tiap posisi, pelatihan karyawan baru, dan pengendalian kas serta nota.",
      checklist: [
        "Petakan tugas per posisi dan target kilo per shift",
        "Tulis standar kerja penerimaan, produksi, dan antar-jemput",
        "Buat rekap kas dan nota harian yang dicek pemilik",
      ],
    },
    {
      title: "Perawatan Mesin & Pengendalian Biaya",
      subtitle: "Filter, servis berkala, dan utilitas per kilo yang terpantau",
      summary:
        "Mesin yang berhenti di hari ramai menghapus keuntungan seminggu. Bab ini menyusun perawatan berkala mesin cuci, pengering, dan setrika uap, pemantauan biaya air dan listrik per kilo, serta dana cadangan perbaikan supaya kerusakan tidak dibayar dari modal bahan.",
      checklist: [
        "Buat jadwal bersihkan filter dan servis berkala tiap mesin",
        "Catat biaya air dan listrik per kilo tiap bulan",
        "Siapkan dana cadangan perbaikan mesin",
      ],
    },
    {
      title: "Target 90 Hari & Ekspansi Kapasitas",
      subtitle: "BEP kilo per hari, KPI layanan, dan kapan tambah mesin",
      summary:
        "Tiga bulan pertama membuktikan apakah volume kilo dan ketepatan waktu cukup menutup sewa dan utilitas. Bab penutup ini menyusun target bertahap, KPI mingguan seperti kilo per hari dan komplain, serta patokan data untuk menambah mesin, karyawan, atau jam operasional.",
      checklist: [
        "Tulis target kilo per hari 30/60/90 hari",
        "Review KPI: kilo masuk, tepat waktu, komplain, dan biaya per kilo",
        "Tentukan patokan data sebelum menambah mesin atau karyawan",
      ],
    },
  ],
  "toko-kelontong": [
    {
      title: "Pasar Sekitar & Kebutuhan Harian",
      subtitle: "Warga sekitar, jam belanja, dan celah dari minimarket",
      summary:
        "Toko kelontong menjual kedekatan: kebutuhan harian yang dicari warga tanpa mau jauh-jauh ke minimarket. Bab ini memetakan warga dan jam belanja di sekitar lokasi, barang yang paling sering dicari, serta celah layanan seperti antar sekitar, gas, dan galon.",
      checklist: [
        "Petakan rumah, kos, dan usaha kecil di sekitar lokasi toko",
        "Daftar pesaing warung dan minimarket beserta jam bukanya",
        "Tanya warga barang apa yang paling sering mereka cari mendadak",
      ],
    },
    {
      title: "Susunan Barang & Rak",
      subtitle: "Kategori cepat berputar, barang pancingan, dan layout toko",
      summary:
        "Rak yang penuh belum tentu menghasilkan: yang penting barang cepat berputar mudah ditemukan dan barang lambat tidak mengunci modal. Bab ini menyusun kategori awal, barang pancingan yang menarik orang masuk, dan layout rak serta etalase untuk toko kecil.",
      checklist: [
        "Tentukan kategori awal dan barang andalan tiap kategori",
        "Susun layout rak: barang harian di jalur yang mudah dijangkau",
        "Tandai barang pancingan dan barang margin tinggi",
      ],
    },
    {
      title: "Modal Stok & Harga Jual",
      subtitle: "Belanja stok bertahap dan margin berbeda per kategori",
      summary:
        "Modal toko kelontong habis di stok, jadi belanja awal harus bertahap mengikuti perputaran, bukan memenuhi rak. Bab ini membagi modal per kategori, menetapkan margin berbeda untuk sembako dan barang lain, serta harga yang tetap bersaing tanpa perang harga.",
      checklist: [
        "Bagi modal stok awal per kategori barang",
        "Tetapkan margin target per kategori dan harga barang andalan",
        "Hitung omzet harian minimum untuk menutup biaya toko",
      ],
    },
    {
      title: "Supplier, Tempo & Kulakan",
      subtitle: "Grosir, distributor, jadwal kulakan, dan cek harga berkala",
      summary:
        "Selisih harga kulakan menentukan untung toko yang marginnya tipis. Bab ini membandingkan grosir dan distributor, mengatur jadwal kulakan supaya ongkos transport tidak memakan selisih, memanfaatkan tempo pembayaran dengan hati-hati, dan mengecek harga secara berkala.",
      checklist: [
        "Bandingkan harga barang andalan di 2–3 grosir/distributor",
        "Buat jadwal kulakan dan daftar belanja tetap per supplier",
        "Catat syarat tempo dan batas utang supplier yang aman",
      ],
    },
    {
      title: "Penerimaan & Stok Minimum",
      subtitle: "Cek nota, FIFO barang kedaluwarsa, dan stok pengaman",
      summary:
        "Kebocoran toko sering mulai dari barang masuk yang tidak dicek dan stok kedaluwarsa yang menumpuk di belakang rak. Bab ini menyusun cara menerima barang dari supplier, rotasi first-in-first-out, dan stok minimum barang andalan supaya rak tidak kosong di jam ramai.",
      checklist: [
        "Buat langkah cek barang masuk terhadap nota supplier",
        "Susun rotasi FIFO dan jadwal cek tanggal kedaluwarsa",
        "Tetapkan stok minimum barang andalan di aplikasi Retail",
      ],
    },
    {
      title: "Kasir, Piutang & Kebocoran",
      subtitle: "Pencatatan kas, utang tetangga, retur, dan selisih stok",
      summary:
        "Toko kelontong bocor lewat piutang yang tidak tercatat, kembalian yang keliru, dan stok yang hilang tanpa ketahuan. Bab ini mengatur kasir dan rekap kas di aplikasi Retail, batas dan catatan piutang tetangga, penanganan retur, serta stok opname berkala.",
      checklist: [
        "Aktifkan aplikasi Retail dan isi stok serta harga awal",
        "Tetapkan batas piutang per pelanggan dan cara mencatatnya",
        "Buat jadwal stok opname barang andalan",
        "Biasakan rekap kas tiap tutup toko",
      ],
    },
    {
      title: "Layanan Antar & Pelanggan Tetangga",
      subtitle: "Order WhatsApp, titipan, jam buka, gas dan galon",
      summary:
        "Kedekatan adalah keunggulan toko kelontong atas minimarket: antar ke rumah sekitar, menerima titipan, dan buka di jam warga butuh. Bab ini mengatur layanan antar dan order WhatsApp tanpa mengganggu kasir, serta peran gas dan galon sebagai penarik pelanggan.",
      checklist: [
        "Tentukan radius dan minimal belanja layanan antar",
        "Siapkan format order WhatsApp untuk warga sekitar",
        "Putuskan jam buka berdasarkan jam belanja warga",
      ],
    },
    {
      title: "Laporan Perputaran & KPI",
      subtitle: "Barang laris, stok mati, margin, dan kas mingguan",
      summary:
        "Data penjualan menunjukkan barang mana yang benar-benar berputar dan mana yang hanya memenuhi rak. Bab ini membaca laporan aplikasi Retail tiap minggu: barang terlaris, stok mati, margin per kategori, dan piutang berjalan, lalu mengubahnya jadi keputusan kulakan berikutnya.",
      checklist: [
        "Review 20 barang terlaris dan 20 stok paling lambat tiap minggu",
        "Hitung margin dan piutang berjalan per minggu",
        "Tandai stok mati untuk promo, bundel, atau berhenti kulakan",
      ],
    },
    {
      title: "Target 90 Hari & Putaran Modal",
      subtitle: "Milestone omzet, tambah kategori, dan batas stok mati",
      summary:
        "Tiga bulan pertama dipakai membuktikan putaran modal: stok berubah jadi kas cukup cepat untuk kulakan berikutnya tanpa utang menumpuk. Bab penutup ini menyusun target omzet bertahap, syarat menambah kategori barang, dan batas stok mati yang memicu evaluasi.",
      checklist: [
        "Tulis target omzet harian 30/60/90 hari",
        "Tentukan syarat data sebelum menambah kategori barang",
        "Tetapkan batas nilai stok mati sebelum evaluasi ulang",
      ],
    },
  ],
  "rosok-lapak": [
    {
      title: "Peta Barang & Harga Pengepul",
      subtitle: "Jenis barang bernilai dan selisih harga beli–jualnya",
      summary:
        "Usaha rosok untung dari selisih harga beli di lapak dan harga jual ke pengepul besar, per jenis barang. Bab ini memetakan jenis yang bernilai di daerahmu — besi, kardus, plastik, botol, logam campuran — dan harga pengepul terbaru sebagai patokan harga beli ke warga.",
      checklist: [
        "Daftar jenis barang yang diterima pengepul besar terdekat",
        "Catat harga jual ke pengepul per jenis barang",
        "Tetapkan harga beli awal per jenis dengan selisih yang aman",
      ],
    },
    {
      title: "Lapak, Timbangan & Modal Tunai",
      subtitle: "Lokasi, bak pilah, keamanan stok, dan uang beli harian",
      summary:
        "Lapak rosok butuh tempat yang mudah dijangkau penjual, ruang memilah dan menyimpan per jenis, timbangan yang akurat, dan modal tunai yang siap setiap hari. Bab ini menyusun kebutuhan lapak awal dan besarnya modal berputar supaya kamu tidak kehabisan uang saat barang bagus datang.",
      checklist: [
        "Pilih lokasi lapak yang mudah dijangkau warga dan kendaraan angkut",
        "Siapkan timbangan, bak pilah, karung, dan alat potong dasar",
        "Hitung modal tunai harian untuk membeli barang",
      ],
    },
    {
      title: "Sumber Barang & Jemput Bola",
      subtitle: "Warga, bengkel, warung, dan rute jemput yang terjadwal",
      summary:
        "Barang tidak datang sendiri: pemasok tetap seperti bengkel, warung, kantor, dan warga yang rutin bersih-bersih adalah sumber volume. Bab ini memetakan sumber barang di sekitar lapak, menyusun rute dan jadwal jemput, serta cara menjaga pemasok tetap menjual ke lapakmu.",
      checklist: [
        "Petakan bengkel, warung, dan usaha penghasil barang bekas sekitar",
        "Buat rute dan jadwal jemput barang per area",
        "Catat pemasok tetap beserta jenis dan volume biasanya",
      ],
    },
    {
      title: "Pilah & Nilai per Jenis",
      subtitle: "Grade besi, plastik, kardus, dan logam yang menentukan harga",
      summary:
        "Barang campuran dihargai murah; barang terpilah bersih dihargai jauh lebih baik. Bab ini membahas cara memilah dan menilai tiap jenis — termasuk kontaminasi yang menurunkan harga, barang yang harus ditolak, dan pemadatan sederhana yang menghemat ongkos angkut.",
      checklist: [
        "Buat patokan grade dan harga untuk tiap jenis barang",
        "Tulis daftar barang yang ditolak atau dihargai rendah",
        "Susun area pilah per jenis supaya tidak tercampur lagi",
        "Uji pilah satu muatan campuran dan hitung nilai akhirnya",
      ],
    },
    {
      title: "Timbang Transparan & Catatan Masuk",
      subtitle: "Kalibrasi timbangan, nota beli, dan asal barang",
      summary:
        "Kepercayaan penjual dibangun di timbangan: berat yang terlihat, harga per kilo yang jelas, dan nota yang rapi. Bab ini mengatur cara menimbang di depan penjual, mencatat barang masuk di aplikasi Rosok, dan menanyakan asal barang yang mencurigakan sebelum dibeli.",
      checklist: [
        "Kalibrasi dan uji timbangan dengan beban patokan",
        "Buat format nota beli: jenis, berat, harga per kilo, total",
        "Aktifkan aplikasi Rosok dan isi harga beli per jenis",
      ],
    },
    {
      title: "Simpan, Padatkan & Jual ke Pengepul",
      subtitle: "Stok maksimum, ongkos angkut, dan timing harga",
      summary:
        "Stok yang menumpuk terlalu lama mengunci modal dan berisiko turun harga. Bab ini mengatur batas stok per jenis sebelum diangkut, cara memadatkan dan memuat barang, negosiasi dengan pengepul, serta membaca kapan menjual sekarang lebih baik daripada menunggu harga naik.",
      checklist: [
        "Tetapkan stok maksimum per jenis sebelum dijual ke pengepul",
        "Bandingkan harga dan syarat angkut 2 pengepul besar",
        "Catat selisih harga beli–jual tiap penjualan ke pengepul",
      ],
    },
    {
      title: "Kas, Risiko & Keamanan Lapak",
      subtitle: "Modal berputar, barang curian, APD, dan bahaya kebakaran",
      summary:
        "Risiko rosok bukan cuma harga turun: barang curian yang ikut terbeli, kecelakaan kerja saat memotong besi, dan tumpukan kardus-plastik yang mudah terbakar. Bab ini mengatur pengendalian kas harian, penolakan barang mencurigakan, alat pelindung diri, dan keamanan lapak.",
      checklist: [
        "Buat rekap kas beli–jual harian dan pisahkan modal tunai",
        "Tulis aturan menolak barang yang asal-usulnya mencurigakan",
        "Siapkan APD dasar dan penataan stok yang aman dari api",
        "Tentukan batas stok saat harga pengepul sedang turun",
      ],
    },
    {
      title: "Target 90 Hari & Naik Kelas",
      subtitle: "Kilo per hari, margin per kilo, dan pemasok tetap",
      summary:
        "Tiga bulan pertama membuktikan volume dan selisih harga cukup menghidupi lapak. Bab penutup ini menyusun target kilo per hari, membaca margin per kilo per jenis, dan patokan data untuk naik kelas: kendaraan sendiri, lapak lebih besar, atau langsung menjual ke pabrik.",
      checklist: [
        "Tulis target kilo masuk per hari 30/60/90 hari",
        "Review margin per kilo dan jenis barang paling menguntungkan",
        "Tentukan patokan data sebelum investasi kendaraan atau lapak baru",
      ],
    },
  ],
};

/* Alasan jumlah bab tiap blueprint, ditampilkan di halaman detail supaya
   pembaca tahu strukturnya memang mengikuti konteks usahanya. */
export const CHAPTER_RATIONALE: Record<BlueprintSlug, string> = {
  "snack-box-rumahan":
    "10 bab karena pesanan paket perlu riset acara, susunan paket, kapasitas dapur, keamanan pangan, dan rekomendasi final dari worksheet-mu.",
  "dimsum-frozen":
    "9 bab karena satu produksi melayani dua jalur — kukus siap makan dan frozen reseller — jadi rantai dingin dan harga dua jalur dibahas khusus.",
  "kopi-gerobak":
    "8 bab karena menunya ramping; penentunya titik mangkal, jam ramai, dan rasa cup yang konsisten.",
  "laundry-kiloan":
    "11 bab karena lokasi, air-listrik, alur pakaian, kualitas, antar-jemput, karyawan, dan perawatan mesin masing-masing bisa jadi sumber bocor.",
  "toko-kelontong":
    "9 bab karena fokusnya perputaran stok, harga per kategori, supplier, piutang, dan kebocoran kas.",
  "rosok-lapak":
    "8 bab karena inti bisnisnya memilah, menimbang transparan, menjaga modal tunai, dan menjual ke pengepul pada harga yang tepat.",
};
