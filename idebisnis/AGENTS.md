# Panduan agen — Ide Bisnis

Baca `../CONTEXT.md`, `README.md` folder ini, dan kontrak
`../control/docs/13-ide-bisnis-catalog.md` sebelum mengubah app
ini. Port dev tetap **13133**.

- Katalog/harga/pembayaran/promo/pesanan/progress/worksheet adalah
  data Control/Supabase: jangan hardcode harga, QRIS, rekening,
  kode promo, atau status; jangan buat data uji produksi.
- Sesi = Supabase Auth browser (localStorage + cermin cookie
  30 hari di `src/supabase.ts`); JWT ke Edge Function
  `ide-bisnis-orders` / `ide-bisnis-learning` / `ai-gateway`.
  Jangan tambah database lokal, sesi buatan sendiri, atau
  service-role key. Env hanya `SUPABASE_URL` +
  `SUPABASE_ANON_KEY` publik (alias `VITE_*`).
- CMS `site_content.ide_bisnis_cms_*`: publik hanya status
  tayang/tampil, draft disaring `api.getCmsContent` +
  `applyCmsContent`. Draft blueprint belum publik (Es Teh
  Jumbo, Seblak Prasmanan, Cuci Sepatu/Helm/Tas) jangan
  diimpor `data.ts` sebelum pemilik menyetujui publikasi.
- Menyimpan worksheet tidak menandai checklist selesai; hanya
  `verify_checklist` dari tombol akhir modal detail checklist.
  Jumlah item checklist per bab sinkron dengan Edge Function
  learning bila outline bab berubah.
- Editor dokumen Template SOP termasuk paket +Template: simpan/
  reset salinan hanya untuk pesanan paket itu terverifikasi,
  ditegakkan server Edge Function `ide-bisnis-learning`; salinan
  tersimpan di server mengikuti Akun Kasol antarperangkat
  (`ide_bisnis_template_edits`). Salinan lokal lama dimigrasikan
  sekali saat login bila server kosong, tidak dihapus diam-diam
  bila gagal, label UI menyebut sumbernya apa adanya. Dokumen
  master di `src/blueprint-templates.ts` tidak pernah ditimpa
  salinan.
- Semua objek bawaan browser (select, checkbox, radio, date/time,
  file upload, dialog/alert/confirm, kontrol native lain) wajib
  komponen custom, termasuk fitur baru.
- Jangan commit/push tanpa perintah eksplisit pemilik; BETA dulu,
  LIVE/domain hanya perintah eksplisit per rilis.
