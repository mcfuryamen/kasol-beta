import { createClient } from "@supabase/supabase-js";

/* Konfigurasi Supabase Control (proyek mcfury, sama dengan katalog /
   pesanan / promo / progress Ide Bisnis) untuk aplikasi mandiri
   `idebisnis` di kasol-beta.

   Nilai dibaca dari environment deployment saat build (Vite hanya
   mengekspos variabel berawalan VITE_ ke browser):
   - VITE_SUPABASE_URL
   - VITE_SUPABASE_ANON_KEY
   vite.config.ts juga menerima nama SUPABASE_URL / SUPABASE_ANON_KEY
   yang sama di environment deployment lalu memetakannya ke nama
   VITE_* di atas, jadi env Vercel cukup diisi salah satu pasangan.

   Tidak ada nilai cadangan hardcode dan tidak ada secret di kode:
   anon key adalah kunci publik RLS; service-role key tidak pernah
   ada di website ini. Penulisan pesanan, bukti bayar, penebusan
   promo, progress, dan worksheet dilakukan Edge Function
   ide-bisnis-orders / ide-bisnis-learning di Supabase Control dengan
   kredensial servernya sendiri, diverifikasi dari JWT sesi Akun
   Kasol pengguna. Bila env belum diisi, aplikasi tetap tampil dan
   katalog/pembayaran dilaporkan belum tersambung (tidak dikarang). */

export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL ?? "")
  .trim()
  .replace(/\/+$/, "");
export const SUPABASE_ANON_KEY = (
  import.meta.env.VITE_SUPABASE_ANON_KEY ?? ""
).trim();

export const supabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const SUPABASE_CONFIG_ERROR =
  "Konfigurasi Supabase belum diisi di deployment ini (VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY). Katalog, login, dan pesanan belum bisa dibaca.";

/* Sesi Akun Kasol hidup di browser (Supabase Auth, localStorage
   supabase-js, auto-refresh). JWT-nya dipakai sebagai Authorization
   Bearer ke Edge Functions; tidak ada sesi/token perangkat buatan
   website dan tidak ada database lokal untuk progress/worksheet. */
export const supabase = createClient(
  SUPABASE_URL || "https://belum-dikonfigurasi.supabase.co",
  SUPABASE_ANON_KEY || "belum-dikonfigurasi",
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storageKey: "idebisnis-kasol-auth",
    },
  },
);
