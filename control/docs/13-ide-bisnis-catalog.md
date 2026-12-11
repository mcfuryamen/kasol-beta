# Katalog Ide Bisnis — Kontrak Data Control ↔ Web

Keputusan nobi (2026-12-11): katalog Ide Bisnis di Control dipakai untuk
manajemen web Ide Bisnis, dan nilai harga diisi nobi dari Control. Metode pembayaran checkout (QRIS dan
data rekening) memakai data pembayaran yang **sudah ada di Control**,
bukan pengelolaan duplikat di kartu katalog.
**Semua** blueprint harus terhubung ke katalog Control ini, bukan sebagian.

## Sumber data

- Tabel: `public.site_content` (Supabase mcfury `hhywrvedlwljawgxzpkq`,
  proyek Control/Akun Kasol).
- Baris koleksi: `key = 'ide_bisnis_catalog'`, `value` = array JSON entri.
- Pola yang sama dengan koleksi `hardware` dan `services` yang sudah dikelola
  modul Katalog Control, di dalam kartu Katalog Ide Bisnis — **tidak ada tabel/migrasi baru**.
- Tulis: hanya dari Control, dari **kartu Katalog Ide Bisnis** di modul Katalog
  (semua manajemen — daftar blueprint, editor, harga, status — di dalam kartu
  itu; tidak ada tab/panel Ide Bisnis terpisah di luar kartu), lewat proxy
  `/api/rest` yang sudah mengizinkan tabel `site_content`.
  Menyimpan di Control menulis ke Supabase produksi Control, termasuk bila
  UI-nya dibuka dari deployment beta — backend-nya sama.
- Baca publik (web Ide Bisnis): anon SELECT `site_content`, pola yang sama
  dengan `company/src/data/portfolio.ts`
  (`GET /rest/v1/site_content?select=key,value&key=eq.ide_bisnis_catalog`,
  header `apikey` + `Authorization: Bearer <anon key>`).
  Anon key adalah kunci publik RLS; service-role key tidak pernah ke browser.

## Entri kanonik (wajib keenamnya)

Kunci dan slug stabil, tidak diubah dari editor:

| key | slug | bundleApp | chapterCount awal* |
|---|---|---|---|
| `IB-SNACK-BOX` | `snack-box-rumahan` | `kaki5` | 10 |
| `IB-DIMSUM-FROZEN` | `dimsum-frozen` | `kaki5` | 9 |
| `IB-KOPI-GEROBAKAN` | `kopi-gerobakan` | `kaki5` | 8 |
| `IB-LAUNDRY-KILOAN` | `laundry-kiloan` | `laundry` | 11 |
| `IB-TOKO-KELONTONG` | `toko-kelontong-modern` | `retail` | 9 |
| `IB-AGEN-ROSOK` | `agen-rosok` | `rosok` | 8 |

\* Jumlah bab dinamis per blueprint mengikuti konteks bisnis, bukan template
10 bab; nilai awal ini dapat diubah nobi di editor Control dan web wajib
mengikuti `chapterCount` dari entri, bukan angka hardcode.

## Skema entri

```json
{
  "key": "IB-SNACK-BOX",
  "slug": "snack-box-rumahan",
  "name": "Snack Box Rumahan",
  "description": "",
  "category": "Kuliner",
  "modalLabel": "±Rp3 jt (contoh awal)",
  "place": "Dari rumah",
  "bundleApp": "kaki5",
  "chapterCount": 10,
  "packages": {
    "blueprint":                { "label": "Blueprint Saja", "price": null, "priceBefore": null },
    "blueprint_app":            { "label": "Blueprint + Aplikasi", "price": null, "priceBefore": null },
    "blueprint_app_template":   { "label": "Blueprint + Aplikasi + Template Siap Pakai", "price": null, "priceBefore": null }
  },
  "status": "draft",
  "visible": false,
  "orderIndex": 1,
  "updatedAt": null
}
```

- `price` / `priceBefore`: integer Rupiah atau `null`.
  `null` = belum diisi nobi dari Control. **Harga tidak boleh dikarang**
  di kode web, seed, atau fallback.
- `status`: `draft` | `tampil` | `arsip`. `visible` turunan (`status === 'tampil'`).
- `bundleApp`: `kaki5` | `laundry` | `retail` | `rosok` — software bundle
  yang menyertai paket `blueprint_app*`.

## Metode pembayaran checkout — sumber yang sudah ada

QRIS dan rekening **tidak** dikelola ulang di kartu Katalog Ide Bisnis dan
**tidak** disimpan di koleksi `ide_bisnis_catalog`. Datanya sudah ada di
Control (panel Pengaturan → Pembayaran, `control/js/settings.js`) dan
tersimpan di tabel `public.settings` proyek Supabase Control yang sama:

| key | value | isi |
|---|---|---|
| `qris_url` | `{ "url": "https://…" }` | URL gambar QRIS merchant |
| `bank_info` | `{ "bank": "…", "account_number": "…", "account_name": "…" }` | nama bank, nomor rekening, nama pemilik rekening |

Dicek read-only 2026-12-11: kedua baris ada dan terisi (QRIS URL https
terisi; bank terisi, nomor rekening terisi, nama pemilik terisi) dan
terbaca anon SELECT pola yang sama dengan katalog:

`GET /rest/v1/settings?key=in.(qris_url,bank_info)&select=key,value`

Web checkout membaca dari situ. Nama penerima QRIS mengikuti
`bank_info.account_name` bila perlu ditampilkan; tidak ada field penerima
QRIS terpisah di sumber yang ada. Mengubah QRIS/rekening tetap dari panel
pembayaran Control yang sudah ada, satu sumber untuk semua.

## Aturan wajib di web Ide Bisnis

1. Setiap blueprint yang tampil sebagai produk jualan **wajib** terhubung ke
   entri Control berkunci kanonik di atas (cocokkan `key`, fallback `slug`).
2. Blueprint tanpa entri Control (koleksi belum ada, entri hilang, atau kunci
   tidak dikenal) **tidak tampil sebagai produk jualan** — tidak ada kartu,
   harga, atau checkout dari data hardcode lokal. Konten preview belajar
   boleh tetap ada, tetapi bukan penawaran jualan.
3. `status !== 'tampil'` → tidak tampil di katalog jualan.
4. Paket dengan `price === null` → tampil sebagai "harga belum diisi /
   dikonfirmasi admin", tombol beli/checkout paket itu nonaktif.
   Paket lain yang harganya terisi tetap bisa dibeli.
5. Nama, deskripsi, kategori, label modal, tempat, bundle, jumlah bab, dan
   harga yang ditampilkan berasal dari entri Control; data lokal web hanya
   untuk konten bab/checklist, bukan katalog jualan.
6. Metode pembayaran checkout hanya dari `settings.qris_url` +
   `settings.bank_info` di atas: QRIS tampil bila `qris_url.url` terisi,
   transfer bank tampil bila bank + nomor rekening + nama pemilik lengkap.
   Tidak ada QRIS/rekening hardcode di web dan tidak ada salinan kedua di
   koleksi katalog. Bila sumber itu kosong/gagal dibaca, checkout
   menyatakan pembayaran belum diatur admin.
7. Fallback bila fetch gagal: katalog jualan kosong + pesan jujur
   "katalog belum tersambung", bukan menampilkan enam blueprint hardcode.
   Cache terakhir yang berhasil boleh dipakai bila diberi label waktu.

## Aliran data pesanan + bukti bayar ke Control

Keputusan nobi (2026-12-11): data pesanan/bukti bayar Ide Bisnis dialirkan
ke Control KasirSolo, dikelola di dalam kartu Katalog Ide Bisnis yang sama.

### Pemetaan pola yang sudah ada

| Sumber yang ada | Dipakai untuk | Kenapa bukan tempat pesanan |
|---|---|---|
| `site_content.ide_bisnis_catalog` | katalog blueprint + harga | terbaca anon/publik; pesanan & bukti adalah data pribadi |
| `settings.qris_url` / `settings.bank_info` | QRIS + rekening checkout | hanya data pembayaran merchant, bukan transaksi |
| `clients` (+ `bukti_url`, status `menunggu_verifikasi`) | pipeline outlet/perangkat + bukti lisensi aplikasi kasir | 1 baris per unit; pesanan Ide Bisnis banyak per akun/blueprint/paket, menumpang akan menimpa bukti & status lisensi |
| bucket privat `bukti` + signed URL proxy Control | **dipakai ulang** untuk file bukti bayar | — |
| `global_identities` | **dipakai ulang** sebagai identitas pembeli Akun Kasol | — |
| `licenses` | hak pakai aplikasi bundle sesudah terverifikasi | diterbitkan sesudah verifikasi, bukan catatan pesanan |

### Rancangan aliran (usulan, belum aktif di produksi)

- Tabel baru `public.ide_bisnis_orders` — usulan migrasi lengkap di
  [`ide-bisnis-orders.migration.sql`](./ide-bisnis-orders.migration.sql),
  **belum diterapkan** dan tidak boleh dijalankan tanpa persetujuan nobi
  (target eksplisit `hhywrvedlwljawgxzpkq`).
- Satu baris = satu pesanan: `global_identity_id` pembeli, snapshot nama/WA,
  `blueprint_key` kanonik katalog + slug, `package_key`, `bundle_app`,
  snapshot `amount` dari harga katalog Control saat checkout,
  `payment_method` (`qris` | `transfer_bank`), `referral_code`, `note`,
  `status`, `proof_path`, `proof_uploaded_at`, `verified_at`.
- Status: `menunggu_pembayaran` → `menunggu_verifikasi` (wajib ada bukti) →
  `terverifikasi` | `ditolak`; `dibatalkan` untuk batal sebelum bayar.
- Bukti bayar: file privat di bucket `bukti` yang sudah ada, path
  `ide-bisnis/<global_identity_id>/<order_id>/<epoch_ms>-<acak>.<ext>`
  (jpg/png/webp, maks 5 MB, dicek magic bytes di server web). Yang disimpan
  di tabel hanya `proof_path`, bukan URL publik.
- Siapa boleh apa:
  - **Server web Ide Bisnis** (service role, server-side saja): membuat
    pesanan dan menerima upload bukti hanya untuk sesi Akun Kasol yang
    terverifikasi dan `global_identity_id` milik sesi itu; pembeli membaca
    pesanannya sendiri dan membuka buktinya lewat signed URL pendek.
  - **Control** lewat proxy `/api/rest` (service role server-side, gate
    admin): membaca daftar pesanan di kartu Katalog Ide Bisnis, membuka
    bukti lewat signed URL sesudah proxy mencocokkan `proof_path` dengan
    pesanan itu, dan mengubah status verifikasi.
  - **Anon/authenticated langsung ke tabel: tidak ada akses** (RLS default
    deny). Service-role key tidak pernah ke browser.
- Sesudah `terverifikasi`: akses belajar blueprint dibuka untuk akun itu di
  web; paket `blueprint_app*` menghubungkan lisensi `bundle_app` lewat
  jalur `licenses` Control yang sudah ada. Mekanisme persisnya keputusan
  terpisah nobi.

### Keadaan implementasi beta

- Kartu Katalog Ide Bisnis sudah punya bagian **Pesanan masuk & verifikasi
  pembayaran** di dalam kartu yang sama: daftar pesanan, status, tombol
  Lihat bukti (signed URL), Verifikasi/Tolak dua langkah. Proxy Control
  (`api/rest.js` + `server.js`, parity) mengizinkan tabel
  `ide_bisnis_orders` dan penandatanganan bukti per pesanan.
- Karena tabel produksi belum dibuat, bagian itu saat ini tampil
  **"Aliran pesanan belum diaktifkan"** apa adanya — tidak ada data contoh.
  Begitu migrasi disetujui & diterapkan dan server web menulis pesanan ke
  tabel itu, daftarnya terisi tanpa perubahan UI lagi.

## Keadaan saat dokumen ini dibuat

- Semua manajemen Ide Bisnis berada di dalam kartu Katalog Ide Bisnis pada modul Katalog (tanpa tab/panel terpisah) di salinan kerja lokal
  `~/workspace/idebisnis-control-beta/control/` (belum commit/push).
- Koleksi `ide_bisnis_catalog` **belum ditulis ke produksi**: keenam entri
  muncul di editor sebagai draft harga kosong; baris koleksi baru terbentuk
  saat nobi pertama kali menekan "Simpan ke Control".
- Web Ide Bisnis (prototipe artifact) belum membaca koleksi ini.

## Langkah berikutnya (berurutan, butuh perintah nobi)

1. Review salinan Control, lalu push BETA (`kasol-beta`, folder `control/`
   saja — jangan ikutkan perubahan laundry yang belum ter-push).
2. Dari Control beta, nobi isi harga paket dan ubah status ke `tampil`
   (QRIS/rekening sudah terisi di panel pembayaran Control, tidak perlu
   diisi ulang)
   per blueprint; simpan (ini menulis `site_content` produksi).
3. Builder web menyambungkan katalog ke kontrak di atas (anon SELECT),
   menerapkan aturan 1–7, membaca QRIS/rekening dari `settings`, dan
   menghapus harga/label/QRIS/rekening hardcode.
4. Verifikasi: enam blueprint terhubung, draft tidak tampil, harga kosong
   tidak bisa checkout, harga dari Control tampil apa adanya.
5. LIVE Control dan domain `idebisnis.kasirsolo.com` hanya atas perintah
   eksplisit nobi per rilis.
