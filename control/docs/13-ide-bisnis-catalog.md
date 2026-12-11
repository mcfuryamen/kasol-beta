# Katalog Ide Bisnis — Kontrak Data Control ↔ Web

Keputusan nobi (2026-12-11): katalog Ide Bisnis di Control dipakai untuk
manajemen web Ide Bisnis, dan nilai harga diisi nobi dari Control.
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
6. Fallback bila fetch gagal: katalog jualan kosong + pesan jujur
   "katalog belum tersambung", bukan menampilkan enam blueprint hardcode.
   Cache terakhir yang berhasil boleh dipakai bila diberi label waktu.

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
   per blueprint; simpan (ini menulis `site_content` produksi).
3. Builder web menyambungkan katalog ke kontrak di atas (anon SELECT),
   menerapkan aturan 1–6, dan menghapus harga/label hardcode katalog.
4. Verifikasi: enam blueprint terhubung, draft tidak tampil, harga kosong
   tidak bisa checkout, harga dari Control tampil apa adanya.
5. LIVE Control dan domain `idebisnis.kasirsolo.com` hanya atas perintah
   eksplisit nobi per rilis.
