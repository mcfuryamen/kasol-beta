# Kasir Solo - Multiple Apps Repository

Repository ini berisi semua aplikasi Kasir Solo dalam satu monorepo. Setiap aplikasi di-deploy secara terpisah ke Vercel sebagai **static site tanpa build step**.

> **Catatan berlaku (2026-12-13) — deploy mandiri per proyek:** push ke GitHub
> **TIDAK memicu deployment apa pun**. Semua root folder proyek Vercel beta +
> LIVE berisi `"git": { "deploymentEnabled": false }` di `vercel.json`
> (ter-push `e4daf14` kasol-beta, `eb1b67c` kasol). Deploy hanya jalan saat
> **deploy hook `manual-main`** proyek itu dipanggil, atas perintah pemilik.
> 14 proyek tim mcfury punya hook itu: 9 beta kasol-beta (idebisnisbeta,
> tpabeta, control-beta, comp-beta, laundrybeta, mitrabeta, masjid-beta,
> rosok-beta, kaki5beta) + 5 LIVE kasol (control, rosok, tpa, shop, kaki5);
> petalbrook tanpa Git dilewati. Git tetap terhubung di semua proyek —
> **jangan disconnect** (hook hilang, terbukti uji 2026-12-13) dan **jangan**
> pakai `github.enabled: false` (mematikan hook). Ignored Build Step =
> Automatic; perintah custom `git diff` pernah dicabut karena error
> "Not a git repository" (`.vercelignore` membuang `.git`; baris itu sudah
> dibersihkan). URL hook rahasia, ada di dashboard Vercel tiap proyek,
> jangan ditulis ke repo/chat. Deploy **tidak memakai GitHub Actions**.
>
> Prosedur lama di dokumen ini yang berbunyi "push → Vercel deploy otomatis /
> selective deploy / Skip Unaffected Projects" adalah **superseded** per
> 2026-12-13 dan hanya disimpan sebagai riwayat, ditandai di tiap bagiannya.
> Alur 2-mirror tetap dipakai untuk memindahkan snapshot beta → LIVE, tetapi
> push hasil mirror tidak lagi men-deploy; sesudah push, deploy proyek tujuan
> dipanggil lewat hook-nya atas perintah pemilik.

## 📁 Struktur Aplikasi

```
kasol/
├── control/                      # Control Center Kasir Solo (Supabase-connected, PWA)
├── rosok/                      # Aplikasi Kasir Rosok (PWA)
│   ├── index.html
│   ├── sw.js                   # Service Worker
│   ├── manifest.json           # PWA manifest
│   ├── dexie.min.js            # Library Dexie (vendor, Wajib di-track git)
│   ├── assets/                 # Logo, icon
│   ├── vercel.json             # Vercel config
│   └── .vercelignore           # Vercel ignore
├── retail/                     # Aplikasi Kasir Retail
├── kaki5/                      # Aplikasi Kasir Kaki Lima (PWA)
├── shop/                       # Landing Page Marketing (eks-landing)
├── CONTEXT.md                  # Standar ekosistem (authoritative)
├── DEPLOYMENT.md                # Dokumen ini
├── CLOUD-ROADMAP.md             # Roadmap cloud & dashboard hub
├── .gitignore
├── .vercelignore
└── README.md
```

## 🚀 Deployment (deploy hook per proyek — No GitHub Actions)

Setiap aplikasi = **satu Vercel project terpisah**, terhubung ke repo ini dengan **Root Directory** menunjuk ke folder aplikasinya, berisi `git.deploymentEnabled: false` di `vercel.json` root foldernya, dan punya deploy hook `manual-main`. **Push tidak men-deploy apa pun**; deploy dipanggil per proyek lewat hook atas perintah pemilik.

> Bagian "Selective Deploy" dan "Cara Kerja" di bawah ini **superseded** (riwayat sebelum 2026-12-13): dulu push memicu deploy otomatis project yang foldernya berubah.

### [SUPERSEDED] Selective Deploy: Skip Unaffected Projects (npm workspaces)

Repo memakai **npm workspaces** supaya Vercel bisa otomatis cuma build project yang foldernya berubah. Konfigurasi ada di `package.json` root:

```json
{
  "name": "kasol",
  "private": true,
  "packageManager": "npm@11.17.0",
  "workspaces": [
    "control", "kaki5", "shop",
    "landing-new", "retail", "rosok", "fnb"
  ]
}
```

**Syarat wajib (sudah dipenuhi):**
1. `package.json` di root dengan `workspaces` yang nge-list SEMUA folder app.
2. Setiap app punya `package.json` dengan **`name` unik** dan `"private": true`.
3. Semua project Vercel terhubung ke repo GitHub yang sama.
4. **Toggle "Skip deployment" di-settings ENABLED** per project (default): *Settings → Build and Deployment → Root Directory → Skip deployment = On*.

**Kenapa ini bener & cara kerjanya:**
- Vercel narik **dependency graph** antar package via workspaces untuk mutusin project mana yang berubah.
- Hanya project yang source code / dependency / lockfile-nya berubah yang di-deploy.
- Perubahan di root (README, docs, script, API key) → dianggap global → deploy semua (karena bukan bagian workspace).
- Ini **TIDAK mengonsumsi concurrent build slot** (beda sama Ignored Build Step) dan **tidak butuh `vercel-ignore.sh`**.
- `packageManager` di root nge-lock npm supaya Vercel deteksi manager dengan pasti (ngga rely semata pada lockfile).

> ⚠️ **PENTING — jangan pakai `vercel-ignore.sh` lagi.** Kalau project masih punya **Ignored Build Step** yang mengarah ke script itu, hapus field-nya di dashboard (Settings → Build and Deployment → bersihkan kolom *Ignored Build Step*). Karena file `vercel-ignore.sh` nggak ada di repo, kalau dibiarkan script-nya bakal fail dan Vercel fallback deploy semua project.

### [SUPERSEDED] Cara Kerja lama (push = deploy otomatis):
1. **Push perubahan di `rosok/`** → project Vercel Rosok deploy otomatis (project lain skip)
2. **Push perubahan di `kaki5/`** → project Vercel Kaki5 deploy otomatis (project lain skip)
3. **Push perubahan di `shop/`** → project Vercel Shop deploy otomatis (project lain skip)
4. **dst.** untuk `shop/`, `control/`, `retail/`, `landing-new/`
5. Perubahan di file root (README, dll) → dianggap global → deploy semua project

### Setup Vercel Project (sekali saja per app):

Untuk setiap aplikasi, buat Vercel project dan hubungkan ke repo dengan:

| App | Vercel Project | Root Directory | Build Command | Output |
|-----|----------------|----------------|---------------|--------|
| rosok | `kasir-rosok` | `rosok/` | (kosong) | `.` |
| retail | `kasir-retail` | `retail/` | (kosong) | `.` |
| shop | `shop` | `shop/` | (kosong) | `.` |
| kaki5 | `kasir-kaki5` | `kaki5/` | (kosong) | `.` |
| control | `control` | `control/` | `node scripts/build-env-loader.mjs` | `.` |

> **Syarat proyek baru (2026-12-13):** `vercel.json` root folder wajib berisi
> `"git": { "deploymentEnabled": false }`, buat deploy hook `manual-main`
> branch main di Settings → Git → Deploy Hooks, Ignored Build Step biarkan
> Automatic, Git jangan di-disconnect.
>
> **Catatan control:** `control/` memakai satu build command kecil (`scripts/build-env-loader.mjs`) yang menulis `js/env-loader.js` dari **Vercel environment variables** saat deploy — key Supabase **tidak pernah di-commit**. Env diisi lewat konektor **Vercel + Supabase**.

### Environment Variables

Tidak ada secrets GitHub Actions lagi (`VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID_*` **tidak dipakai**). Cukup:
- Set **env var per project** di dashboard Vercel (mis. admin: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` via konektor Supabase).
- `.env.local` **tidak** di-commit (gitignored); gunakan hanya untuk dev lokal.

## ⚠️ Aturan Penting

- **`dexie.min.js` harus di-track git** untuk tiap app PWA yang meng-load-nya (kaki5, rosok, admin, retail). Root `.gitignore` meng-ignore `*.min.js`, jadi tiap app wajib punya pengecualian `!<app>/dexie.min.js`. Kalau tidak, file tidak masuk repo → deploy = `Dexie is not defined` (app mati).
- **KONVENSI RILIS — satu bump versi = 4 file sekaligus** (jangan pecah — insiden v100, 2026-08-29: `sw.js`+`index.html` dinaikkan tanpa `version.js`/`version.json` → overlay update mati total & cache SW tak pernah invalid):
  1. `<app>/js/version.js` — `APP_VERSION` + `CACHE_BUST`
  2. `<app>/js/version.json` — `version` + `cacheBust` + `notes` (isi overlay update)
  3. `<app>/sw.js` — `CACHE_NAME`
  4. `<app>/index.html` — `?v=` pada script entry
  `push-beta.ps1` kini mencetak `[WARN]` jika `kaki5/` berubah tanpa bump `version.json`.
- **Drift guard otomatis** — `push-beta.ps1` & `push-live.ps1` kini menjalankan `Test-SnapshotDrift` SEBELUM commit: staged index (`git ls-files --cached` = isi persis yang akan di-commit) HARUS identik dengan pohon sumber (`work/main` untuk beta, `beta main` untuk live). Kalau tidak, skrip **exit 1** sebelum push. Mencegah kejadian 13 aset `kaki5/` hilang dari snapshot (404 di kq5beta, 2026-08-29). Non-blocking warning juga untuk version-bump.
- **Alur mirror TANPA branch `preview`** (refactor 2026-08-29): mirror beta/live cukup `git fetch` dari sumbernya, bangun snapshot di branch sementara `_release` (orphan — tanpa history), commit, lalu rename `_release` → `main`, dan push `main` ke GitHub. Tidak ada branch `preview` yang dibuat/di-push ke mana pun. Perhatian encoding: file `.ps1` berisi karakter non-ASCII (em-dash dll) **wajib UTF-8 dengan BOM** — PowerShell 5.1 membaca file tanpa BOM sebagai ANSI dan em-dash jadi "string terminator" palsu (parse error misterius).
- Fallback anon key di `<app>/api/supabase-config.js` **harus identik** dengan `<app>/js/supabase-config.js` — placeholder `'******'` di server menimpa kunci valid klien dan mematikan sinkronisasi diam-diam (insiden 2026-08-29).
- Bump versi cache di `sw.js` setiap ada perubahan aset agar PWA pengguna tidak menyimpan versi lama (tercakup dalam konvensi 4-file di atas).

## 📝 Development Flow (Alur 2-Mirror)

Folder kerja **tidak pernah push langsung ke GitHub**. Semua rilis mengalir
melalui **2 mirror lokal** yang masing-masing mewakili satu lingkungan deploy:

```
┌──────────────────────────────────────────────────────────────────────────┐
│  1. FOLDER KERJA (produksi/kerja harian)                                 │
│     C:\Users\Admin\Documents\kasol\<app>                                 │
│     → edit & uji di sini. Commit WORKING TREE LOKAL bila perlu           │
└────────────────────────────────┬─────────────────────────────────────────┘
                                 │ sync (push-beta.ps1: squash → GitHub BETA main)
                                 ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  2. MIRROR BETA  C:\Users\Admin\Documents\GitHub\kasol-beta              │
│     GitHub utama: BETA (main)                                            │
│     URL (Vercel): https://<app>.vercel.app                               │
│     → push-beta.ps1: sinkron kerja → squash sekali → push GitHub BETA    │
└────────────────────────────────┬─────────────────────────────────────────┘
        ada error?               │ stabil (tes manual di URL beta)?
        ▲                        ▼
        └── kembali ke langkah 1 ┌─────────────────────────────────────────────────┐
            (kerja → beta,       │  3. MIRROR LIVE  C:\Users\Admin\Documents\GitHub\kasol
             ulangi hingga       │     GitHub: LIVE (main)                        │
             stabil)             │     URL: https://<app>.kasirsolo.com           │
                                 │     → push-live.ps1: fetch beta main → sync →  │
                                 │       squash sekali → push GitHub LIVE         │
                                 └─────────────────────────────────────────────────┘
```

```powershell
# 1. Folder kerja — edit & uji, commit lokal bila perlu
# 2. Rilis BETA — jalankan dari folder kerja:
.\push-beta.ps1
#    → sinkron worktree ke mirror kasol-beta, squash sekali, push GitHub BETA
#      main (push TIDAK men-deploy) → panggil hook manual-main proyek beta
#      atas perintah pemilik → deploy URL <app>.vercel.app (beta)
# 3. Tes di URL beta. Jika ada error → kembali ke langkah 1 & ulangi.
# 4. Rilis LIVE (hanya dari beta yang sudah stabil) — jalankan dari mirror beta:
.\push-live.ps1
#    → fetch beta main → sinkron ke mirror kasol, squash sekali, push GitHub
#      LIVE main (push TIDAK men-deploy) → panggil hook manual-main proyek
#      LIVE atas perintah eksplisit pemilik → deploy <app>.kasirsolo.com
```

> ⚠️ **Aturan:** Folder kerja **tidak boleh push langsung ke GitHub**.
> - History GitHub selalu bersih: setiap rilis di-squash **satu commit snapshot**,
>   tanpa secret, tanpa riwayat kerja menengah.
> - LIVE hanya menerima snapshot dari BETA yang sudah stabil & lolos uji.
> - ~~Selective deploy via npm workspaces~~ **superseded 2026-12-13**: push tidak
>   men-deploy; deploy per proyek via hook `manual-main` (lihat catatan atas).

## 🔗 Domain Mapping (Opsional)

- `rosok.kasirsolo.com` → Kasir Rosok
- `retail.kasirsolo.com` → Kasir Retail
- `kaki5.kasirsolo.com` → Kasir Kaki Lima
- `kasirsolo.com` → Shop
- `ctrl.kasirsolo.com` → Dashboard Control

## 🧪 Preview / URL per Lingkungan

Setiap app punya **2 proyek Vercel** (dua environment) yang masing-masing terhubung ke repo GitHub berbeda:

| Lingkungan | Repo GitHub (main) | URL (Vercel) | Isi |
|------------|--------------------|--------------|-----|
| **BETA** | `mcfuryamen/kasol-beta` | `<app>.vercel.app` | Snapshot stabil sementara dari folder kerja, untuk pengujian |
| **LIVE** | `mcfuryamen/kasol` | `<app>.kasirsolo.com` | Snapshot beta yang sudah stabil & disetujui klien |

**Alur kaitannya:** pengembangan berjalan dari folder kerja → batch lokal → push atas persetujuan pemilik (push tidak men-deploy) → deploy proyek beta via hook `manual-main` atas perintah pemilik → tes di `<app>.vercel.app`. Stabil + perintah eksplisit LIVE → push repo kasol → deploy proyek LIVE via hook-nya. Ini menjaga LIVE tetap bersih & fungsional dan kuota Vercel tidak terbakar push kecil-kecil.

## 📊 Monitoring

Setiap Vercel project punya dashboard sendiri: deployment history, analytics & traffic, environment variables, custom domains, dan peninjauan preview.

---

**Aplikasi:** rosok, retail, kaki5, shop, control
**Deployment:** deploy hook `manual-main` per proyek, push tidak memicu deploy (2026-12-13)
**Framework:** Static HTML/JS (tanpa build, kecuali admin punya 1 build hook kecil)
