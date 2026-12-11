import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type FormEvent,
  type InputHTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";
import {
BLUEPRINTS,
PACKAGES,
chapterCountFor,
chapterRationaleFor,
chaptersFor,
modalLabel,
rupiah,
type Blueprint,
} from "./data";
import {
  SNACK_WORKSHEET,
  buildRecommendation,
  parseNum,
  type WsField,
} from "./snack-box-worksheet";

type State = ApiResponse<typeof api, "getState">;
type Order = State["orders"][number];
type Account = NonNullable<State["account"]>;

/* Penanda UI "sudah masuk" saja; sesi sebenarnya sesi Supabase Auth
   di browser (lihat src/supabase.ts + src/api.ts), bukan token. */
const SESSION_KEY = "idebisnis-kasol-session";
type PackageId = (typeof PACKAGES)[number]["id"];
type View =
  | { name: "home"; anchor?: string }
  | { name: "catalog"; modal?: number; q?: string }
  | { name: "detail"; slug: string; pkg?: PackageId }
  | { name: "learn"; slug: string; chapter?: number }
  | { name: "checkout"; slug: string; pkg: PackageId }
  | { name: "mine" };

const bySlug = (slug: string): Blueprint =>
  BLUEPRINTS.find((b) => b.slug === slug) ?? (BLUEPRINTS[0] as Blueprint);

function packageName(id: PackageId): string {
  return PACKAGES.find((p) => p.id === id)?.name ?? id;
}

function statusLabel(s: Order["status"]): string {
  if (s === "terverifikasi") return "Terverifikasi";
  if (s === "ditolak") return "Ditolak";
  if (s === "dibatalkan") return "Dibatalkan";
  if (s === "menunggu_pembayaran") return "Menunggu pembayaran";
  return "Menunggu verifikasi";
}

/* Kunci progress outline bab khusus per blueprint memakai awalan v2-
   supaya tanda selesai dari template generik 10 bab lama tidak ikut
   menandai checklist baru yang isinya berbeda. Snack Box tidak
   berubah strukturnya, kuncinya tetap bab<n>-<m>. Harus sama dengan
   progressItemKey di server/src/actions.ts. */
function progressItemKey(
  b: Blueprint,
  chapterIdx: number,
  itemIdx: number,
): string {
  const prefix = b.slug === "snack-box-rumahan" ? "" : "v2-";
  return `${prefix}bab${chapterIdx + 1}-${itemIdx + 1}`;
}

function progressPct(
  b: Blueprint,
  progress: State["progress"],
  worksheet: State["worksheet"],
): number {
  const chapters = chaptersFor(b);
  const total = chapters.reduce((n, c) => n + c.checklist.length, 0);
  const verified = checklistGate(b, progress, worksheet).verifiedCounts.reduce(
    (n, c) => n + c,
    0,
  );
  return total ? Math.round((verified / total) * 100) : 0;
}

/* Bab yang sedang dikerjakan = bab belum-penuh paling awal menurut
   gerbang checklist; kalau semua penuh, bab terakhir blueprint itu
   (jumlahnya dinamis per blueprint). */
function currentChapterNumber(
  b: Blueprint,
  progress: State["progress"],
  worksheet: State["worksheet"],
): number {
  const chapters = chaptersFor(b);
  const gate = checklistGate(b, progress, worksheet);
  return gate.firstIncomplete >= 0 ? gate.firstIncomplete + 1 : chapters.length;
}

/* Gerbang berurutan step checklist & bab berbayar: verifikasi
   checklist bab berikutnya hanya sesudah SEMUA item checklist bab
   sebelumnya terverifikasi, dan verifikasi hanya dari tombol di akhir
   modal detail checklist itu. Bab gratis (1–2) materinya tetap
   terbuka dibaca sebagai preview gratis — yang terkunci step
   checklist-nya dan bab berbayar berikutnya. Item worksheet Snack
   Box terhitung terverifikasi hanya bila ditandai selesai DAN kolom
   inti (*) tersimpan penuh — tanda selesai lama dengan data inti
   bolong tidak membuka step/bab berikutnya. */
function checklistGate(
  b: Blueprint,
  progress: State["progress"],
  worksheet: State["worksheet"],
) {
  const chapters = chaptersFor(b);
  const doneSet = new Set(
    progress.filter((p) => p.blueprintSlug === b.slug && p.done).map((p) => p.itemKey),
  );
  const entries: Record<string, string> = {};
  for (const row of worksheet) {
    if (row.blueprintSlug === b.slug) entries[row.fieldKey] = row.value;
  }
  const itemVerified = (chapterIdx: number, itemIdx: number): boolean => {
    if (!doneSet.has(progressItemKey(b, chapterIdx, itemIdx))) return false;
    if (b.slug !== "snack-box-rumahan") return true;
    const group = (SNACK_WORKSHEET[chapterIdx] ?? []).find(
      (g) => g.checklistIndex === itemIdx,
    );
    return (group?.fields ?? [])
      .filter((field) => field.required)
      .every((field) => (entries[field.key] ?? "").trim());
  };
  const verifiedCounts = chapters.map(
    (c, i) => c.checklist.filter((_, j) => itemVerified(i, j)).length,
  );
  const chapterFull = chapters.map(
    (c, i) => c.checklist.length > 0 && verifiedCounts[i] === c.checklist.length,
  );
  /* Bab prasyarat yang mengunci bab i: bab belum-penuh paling awal
     sebelum i; undefined berarti gerbang checklist terbuka. */
  const prerequisiteFor = (i: number): number | undefined => {
    for (let p = 0; p < i; p++) if (!chapterFull[p]) return p;
    return undefined;
  };
  const firstIncomplete = chapterFull.findIndex((full) => !full);
  return { doneSet, entries, itemVerified, verifiedCounts, chapterFull, prerequisiteFor, firstIncomplete };
}

/* Hash routing, same screen names as the wireframe, so a refresh or a
   shared link stays on the current page instead of bouncing to Beranda. */
function viewToHash(v: View): string {
  switch (v.name) {
    case "home":
      return "#beranda";
    case "catalog":
      return "#katalog";
    case "detail":
      return v.pkg ? `#detail/${v.slug}/${v.pkg}` : `#detail/${v.slug}`;
    case "learn":
      return `#belajar/${v.slug}`;
    case "checkout":
      return `#checkout/${v.slug}/${v.pkg}`;
    case "mine":
      return "#blueprint-saya";
  }
}

function isPackageId(v: string | undefined): v is PackageId {
  return PACKAGES.some((p) => p.id === v);
}

function hashToView(hash: string): View {
  const [head, arg, arg2] = hash.replace(/^#/, "").split("/");
  switch (head) {
    case "katalog":
      return { name: "catalog" };
    case "detail":
      return {
        name: "detail",
        slug: arg && BLUEPRINTS.some((b) => b.slug === arg) ? arg : (BLUEPRINTS[0] as Blueprint).slug,
        pkg: isPackageId(arg2) ? arg2 : undefined,
      };
    case "belajar":
      return { name: "learn", slug: arg && BLUEPRINTS.some((b) => b.slug === arg) ? arg : (BLUEPRINTS[0] as Blueprint).slug };
    case "checkout":
      return {
        name: "checkout",
        slug: arg && BLUEPRINTS.some((b) => b.slug === arg) ? arg : (BLUEPRINTS[0] as Blueprint).slug,
        pkg: isPackageId(arg2) ? arg2 : "blueprint_app",
      };
    case "blueprint-saya":
    case "verifikasi":
      // Verifikasi pembayaran sekarang di Control; hash lama mendarat
      // di Blueprint Saya tempat status pesanan tampil.
      return { name: "mine" };
    default:
      return { name: "home" };
  }
}

/* Kalkulator HPP bukan halaman lagi: hash lama #kalkulator[/slug]
   dialihkan membuka modal kalkulator yang sama di atas halaman
   yang sedang dibuka, tanpa berpindah halaman. */
function calcHash(hash: string): { slug?: string } | null {
  const [head, arg] = hash.replace(/^#/, "").split("/");
  if (head !== "kalkulator") return null;
  return { slug: arg && BLUEPRINTS.some((b) => b.slug === arg) ? arg : undefined };
}

function scrollPageTop() {
  window.scrollTo({ top: 0 });
}

type Theme = "light" | "dark";

export function App() {
  const [view, setView] = useState<View>(() =>
    typeof window === "undefined" ? { name: "home" } : hashToView(window.location.hash),
  );
  /* Modal Kalkulator HPP: bisa dipanggil dari halaman mana pun
     (nav/header, tombol Hitung HPP Sendiri di detail, CTA beranda,
     footer) tanpa berpindah halaman. Komponennya tetap terpasang
     supaya state/angka yang sudah diubah user tidak reset saat
     modal ditutup lalu dibuka lagi. */
  const [calcOpen, setCalcOpen] = useState<boolean>(
    () => typeof window !== "undefined" && calcHash(window.location.hash) !== null,
  );
  const [calcPreset, setCalcPreset] = useState<string | undefined>(() =>
    typeof window === "undefined" ? undefined : calcHash(window.location.hash)?.slug,
  );
  const openCalc = (slug?: string) => {
    setCalcPreset(slug);
    setCalcOpen(true);
  };
  const closeCalc = () => {
    setCalcOpen(false);
    // Hash lama #kalkulator dibersihkan supaya refresh tidak membuka
    // modal lagi; halaman di bawahnya tetap halaman yang sama.
    try {
      if (calcHash(window.location.hash)) {
        window.history.replaceState(null, "", viewToHash(view));
      }
    } catch {
      /* hash persistence is best-effort */
    }
  };
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      return window.localStorage.getItem("idebisnis-theme") === "dark" ? "dark" : "light";
    } catch {
      return "light";
    }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem("idebisnis-theme", theme);
    } catch {
      /* theme persistence is best-effort */
    }
  }, [theme]);
  const [token, setTokenState] = useState<string>(() => {
    try {
      return window.localStorage.getItem(SESSION_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const setToken = (next: string) => {
    setTokenState(next);
    try {
      if (next) window.localStorage.setItem(SESSION_KEY, next);
      else window.localStorage.removeItem(SESSION_KEY);
    } catch {
      /* session persistence is best-effort */
    }
  };
  const state = useQuery({
    queryKey: ["state", token],
    queryFn: () => api.getState({ sessionToken: token }),
    /* Status pesanan diubah admin di Control; polling berkala supaya
       akses belajar terbuka sendiri sesudah terverifikasi tanpa
       pembeli harus memuat ulang halaman. */
    refetchInterval: token ? 30_000 : false,
  });
  const account = state.data?.account ?? null;
  const orders = state.data?.orders ?? [];
  const progress = state.data?.progress ?? [];
  const worksheet = state.data?.worksheet ?? [];

  // Token tersimpan tapi sesi sudah tidak sah (kedaluwarsa/dicabut):
  // bersihkan supaya UI kembali ke keadaan belum masuk.
  useEffect(() => {
    if (token && state.data && !state.data.account) setToken("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, state.data]);
  const activeSlugs = useMemo(
    () => new Set(orders.filter((o) => o.status === "terverifikasi").map((o) => o.blueprintSlug)),
    [orders],
  );
  const pendingSlugs = useMemo(
    () =>
      new Set(
        orders
          .filter(
            (o) =>
              o.status === "menunggu_pembayaran" ||
              o.status === "menunggu_verifikasi",
          )
          .map((o) => o.blueprintSlug),
      ),
    [orders],
  );

  const go = (v: View) => {
    setView(v);
    const hash = viewToHash(v);
    if (window.location.hash !== hash) {
      try {
        window.location.hash = hash;
      } catch {
        /* hash is best-effort */
      }
    }
    if (v.name === "home" && v.anchor) {
      window.setTimeout(() => {
        document.getElementById(v.anchor as string)?.scrollIntoView({ behavior: "smooth" });
      }, 60);
    }
    /* Selain lompat anchor yang memang dituju, scroll ke atas diatur
       effect di bawah setiap view berganti. */
  };

  /* Setiap berpindah halaman otomatis scroll ke atas — termasuk lewat
     tombol back/forward browser (hashchange) yang tidak melewati go().
     scrollRestoration manual supaya browser tidak mengembalikan posisi
     scroll lama sesudahnya. Satu-satunya pengecualian: lompat anchor
     di beranda (mis. FAQ), yang memang menuju bagian itu. */
  useEffect(() => {
    try {
      window.history.scrollRestoration = "manual";
    } catch {
      /* scroll restoration is best-effort */
    }
    if (view.name === "home" && view.anchor) return;
    scrollPageTop();
    window.requestAnimationFrame(scrollPageTop);
  }, [view]);

  useEffect(() => {
    const onHash = () => {
      const calc = calcHash(window.location.hash);
      if (calc) {
        setCalcPreset(calc.slug);
        setCalcOpen(true);
        return;
      }
      setCalcOpen(false);
      setView((cur) => {
        const next = hashToView(window.location.hash);
        return viewToHash(next) === viewToHash(cur) ? cur : next;
      });
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  /* Pilihan paket dinamis per blueprint: klik user di detail langsung
     jadi paket terpilih, dan pilihan yang sama terbawa ke preview,
     checkout, dan balik lagi ke detail (tidak reset ke default). */
  const [pkgBySlug, setPkgBySlug] = useState<Record<string, PackageId>>({});
  const pkgFor = (slug: string, fromView?: PackageId): PackageId =>
    pkgBySlug[slug] ?? fromView ?? "blueprint_app";
  const choosePkg = (slug: string, pkg: PackageId) => {
    setPkgBySlug((cur) => (cur[slug] === pkg ? cur : { ...cur, [slug]: pkg }));
    // Hash ikut pilihan terakhir (replaceState, tanpa hashchange) supaya
    // refresh di detail/checkout mempertahankan paket terpilih user.
    try {
      if (view.name === "detail" || view.name === "checkout") {
        window.history.replaceState(null, "", `#${view.name}/${slug}/${pkg}`);
      }
    } catch {
      /* hash persistence is best-effort */
    }
  };

  return (
    <div className="min-h-screen">
      <div className="wrap">
        <div className="site-frame">
          <Header
            view={view}
            go={go}
            account={account}
            theme={theme}
            onToggleTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
          />
          <main key={`${view.name}-${"slug" in view ? view.slug : ""}`} className="screen-anim">
            {state.isPending ? (
              <p className="section" style={{ textAlign: "center", color: "var(--muted)" }}>
                Memuat…
              </p>
            ) : state.error ? (
              <div className="section" style={{ textAlign: "center" }}>
                <p style={{ color: "var(--muted)" }}>Data gagal dimuat.</p>
                <button
                  type="button"
                  onClick={() => state.refetch()}
                  className="btn btn-deep"
                  style={{ marginTop: 12 }}
                >
                  Coba lagi
                </button>
              </div>
            ) : view.name === "home" ? (
              <Home go={go} onOpenCalc={() => openCalc()} account={account} orders={orders} progress={progress} worksheet={worksheet} activeSlugs={activeSlugs} />
            ) : view.name === "catalog" ? (
              <Catalog
                go={go}
                activeSlugs={activeSlugs}
                pendingSlugs={pendingSlugs}
                initialModal={view.modal}
                initialQ={view.q}
              />
            ) : view.name === "detail" ? (
              <Detail
                b={bySlug(view.slug)}
                pkg={pkgFor(view.slug, view.pkg)}
                onPkgChange={(pkg) => choosePkg(view.slug, pkg)}
                go={go}
                onOpenCalc={openCalc}
                active={activeSlugs.has(view.slug)}
                pending={pendingSlugs.has(view.slug)}
                progress={progress}
                worksheet={worksheet}
              />
            ) : view.name === "learn" ? (
              <Learn
                b={bySlug(view.slug)}
                go={go}
                account={account}
                token={token}
                active={activeSlugs.has(view.slug)}
                pending={pendingSlugs.has(view.slug)}
                progress={progress}
                worksheet={worksheet}
                pkg={pkgFor(view.slug)}
                initialChapter={view.chapter}
              />
            ) : view.name === "checkout" ? (
              <Checkout
                b={bySlug(view.slug)}
                pkg={pkgFor(view.slug, view.pkg)}
                onPkgChange={(pkg) => choosePkg(view.slug, pkg)}
                go={go}
                account={account}
                token={token}
                onAuth={setToken}
              />
            ) : view.name === "mine" ? (
              <Mine
                go={go}
                account={account}
                token={token}
                onAuth={setToken}
                orders={orders}
                ordersError={state.data?.ordersError ?? null}
                learningError={state.data?.learningError ?? null}
                progress={progress}
                worksheet={worksheet}
              />
            ) : null}
          </main>
          <footer className="foot">
            <span>
              <b style={{ color: "var(--ink)" }}>IdeBisnis</b> · idebisnis.kasirsolo.com — bagian
              dari ekosistem KasirSolo
            </span>
            <span>
              <button type="button" onClick={() => go({ name: "catalog" })}>Katalog</button> ·{" "}
              <button type="button" aria-haspopup="dialog" onClick={() => openCalc()}>Kalkulator</button> ·{" "}
              <button type="button" onClick={() => go({ name: "home", anchor: "faq" })}>FAQ</button> ·{" "}
              <button type="button" onClick={() => go({ name: "mine" })}>Akun Kasol</button>
            </span>
          </footer>
          <CalculatorModal open={calcOpen} presetSlug={calcPreset} onClose={closeCalc} go={go} />
        </div>
      </div>
    </div>
  );
}

function Header({
  view,
  go,
  account,
  theme,
  onToggleTheme,
}: {
  view: View;
  go: (v: View) => void;
  account: Account | null;
  theme: Theme;
  onToggleTheme: () => void;
}) {
  /* Kalkulator Untung sengaja tidak ada di navigasi header (keputusan
     pemilik 2026-12-11); modalnya tetap bisa dipanggil dari CTA
     beranda, detail blueprint, dan footer. */
  const items: { label: string; short: string; icon: ReactNode; view: View; match: string[] }[] = [
    { label: "Beranda", short: "Awal", icon: (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9h13v-9"/></svg>), view: { name: "home" }, match: ["home"] },
    { label: "Katalog Ide", short: "Katalog", icon: (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/></svg>), view: { name: "catalog" }, match: ["catalog", "detail"] },
    { label: "Cara Kerja", short: "Cara", icon: (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 8v4l3 2"/></svg>), view: { name: "home", anchor: "cara-kerja" }, match: [] },
    { label: "Blueprint Saya", short: "Saya", icon: (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 4h13a1 1 0 0 1 1 1v15H6a1 1 0 0 1-1-1Z"/><path d="M5 16a1 1 0 0 1 1-1h13"/></svg>), view: { name: "mine" }, match: ["mine", "learn", "checkout"] },
  ];
  return (
    <header className="nav">
      <button type="button" className="logo" onClick={() => go({ name: "home" })} aria-label="IdeBisnis — ke Beranda">
        IdeBisnis<small>by KasirSolo</small>
      </button>
      <nav aria-label="Navigasi utama" className="pb-safe">
        {items.map((it) => (
          <button
            key={it.label}
            type="button"
            onClick={() => go(it.view)}
            aria-label={it.label}
            aria-current={it.match.includes(view.name) ? "page" : undefined}
            className={it.match.includes(view.name) ? "on" : undefined}
          >
            <span className="nav-icon" aria-hidden="true">{it.icon}</span>
            <span className="nav-label-full" aria-hidden="true">{it.label}</span>
            <span className="nav-label-short" aria-hidden="true">{it.short}</span>
          </button>
        ))}
      </nav>
      <button
        type="button"
        className="theme-toggle tooltip-below"
        onClick={onToggleTheme}
        aria-pressed={theme === "dark"}
        aria-label={theme === "dark" ? "Ganti ke tema terang" : "Ganti ke tema gelap"}
        data-tooltip={theme === "dark" ? "Tema terang" : "Tema gelap"}
      >
        {theme === "dark" ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
          </svg>
        ) : (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
          </svg>
        )}
      </button>
      <button
        type="button"
        className="btn btn-lime btn-sm"
        onClick={() => go({ name: "mine" })}
        aria-label={
          account
            ? `Akun Kasol ${account.name} — ke Blueprint Saya`
            : "Masuk dengan Akun Kasol"
        }
      >
        <span className="nav-cta-full" aria-hidden="true">
          {account ? `Halo, ${account.name.split(/\s+/)[0]}` : "Masuk · Akun Kasol"}
        </span>
        <span className="nav-cta-short" aria-hidden="true">
          {account ? account.name.split(/\s+/)[0] : "Masuk"}
        </span>
      </button>
    </header>
  );
}

/* Objek interaktif custom (keputusan pemilik 2026-12-11): jangan pakai
   objek bawaan browser apa adanya — select, checkbox, radio, date/time,
   file upload, range, search, number, details/summary, dialog, alert/
   confirm/prompt, dan tooltip title. Fitur baru wajib memakai komponen
   custom di bawah ini atau membuat komponen setara dengan tampilan,
   keyboard, dan aria yang sama-sama custom. Input teks/textarea tetap
   memakai elemen dasar untuk editing, tetapi tampilannya, fokus,
   autofill, placeholder, dan tombol pendampingnya custom. */

function SearchField({
  value,
  onChange,
  placeholder,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <span className="custom-search">
      <svg
        className="custom-search-icon"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        ref={inputRef}
        type="text"
        role="searchbox"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
      />
      {value && (
        <button
          type="button"
          className="custom-search-clear"
          aria-label="Hapus pencarian"
          data-tooltip="Hapus"
          onClick={() => {
            onChange("");
            inputRef.current?.focus();
          }}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      )}
    </span>
  );
}

function PinField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  inputProps,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  inputProps?: InputHTMLAttributes<HTMLInputElement>;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <div className="custom-password">
        <input
          {...inputProps}
          id={id}
          className="input custom-password-input"
          type={visible ? "text" : "password"}
          inputMode="numeric"
          autoComplete={autoComplete}
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="••••••"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="custom-password-toggle"
          aria-label={visible ? `Sembunyikan ${label}` : `Tampilkan ${label}`}
          aria-pressed={visible}
          data-tooltip={visible ? "Sembunyikan" : "Tampilkan"}
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? (
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 3l18 18" />
              <path d="M10.6 5.1A9.8 9.8 0 0 1 12 5c5 0 8.7 4.2 10 7a13.6 13.6 0 0 1-3.1 3.7M6.6 6.9A13.3 13.3 0 0 0 2 12c1.3 2.8 5 7 10 7 1.5 0 2.9-.4 4.1-1" />
              <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
            </svg>
          ) : (
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M2 12c1.3-2.8 5-7 10-7s8.7 4.2 10 7c-1.3 2.8-5 7-10 7S3.3 14.8 2 12Z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          )}
        </button>
      </div>
    </>
  );
}

function FaqItem({
  id,
  question,
  defaultOpen = false,
  children,
}: {
  id: string;
  question: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={`faq-item${open ? " open" : ""}`}>
      <button
        type="button"
        className="faq-question"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((current) => !current)}
      >
        <span>{question}</span>
        <span className="faq-icon" aria-hidden="true">
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
      </button>
      {open && (
        <div id={id} className="faq-answer" role="region" aria-label={question}>
          {children}
        </div>
      )}
    </div>
  );
}

type CustomSelectOption = { value: string; label: string };

function CustomSelect({
  id,
  labelId,
  value,
  options,
  onChange,
}: {
  id: string;
  labelId: string;
  value: string;
  options: CustomSelectOption[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const selected = options[selectedIndex];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const openMenu = (focusIndex = selectedIndex) => {
    setOpen(true);
    window.requestAnimationFrame(() => optionRefs.current[focusIndex]?.focus());
  };
  const choose = (option: CustomSelectOption) => {
    onChange(option.value);
    setOpen(false);
    buttonRef.current?.focus();
  };
  const onButtonKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      openMenu(
        event.key === "ArrowDown"
          ? Math.min(options.length - 1, selectedIndex + 1)
          : Math.max(0, selectedIndex - 1),
      );
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      openMenu(event.key === "Home" ? 0 : options.length - 1);
    }
  };
  const onOptionKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowDown") nextIndex = Math.min(options.length - 1, index + 1);
    else if (event.key === "ArrowUp") nextIndex = Math.max(0, index - 1);
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = options.length - 1;
    else if (event.key === "Tab") setOpen(false);
    if (nextIndex !== null) {
      event.preventDefault();
      optionRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <div ref={rootRef} className="custom-select">
      <button
        ref={buttonRef}
        id={id}
        type="button"
        className="custom-select-button"
        aria-labelledby={`${labelId} ${id}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-listbox`}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onButtonKeyDown}
      >
        <span>{selected?.label ?? "Pilih"}</span>
        <svg
          className="custom-select-chevron"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div
          id={`${id}-listbox`}
          className="custom-select-menu"
          role="listbox"
          aria-labelledby={labelId}
        >
          {options.map((option, index) => {
            const isSelected = option.value === value;
            return (
              <button
                key={option.value}
                ref={(node) => {
                  optionRefs.current[index] = node;
                }}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`custom-select-option${isSelected ? " on" : ""}`}
                onClick={() => choose(option)}
                onKeyDown={(event) => onOptionKeyDown(event, index)}
              >
                <span>{option.label}</span>
                {isSelected && (
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m5 12 4 4L19 6" />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CustomNumberField({
  id,
  label,
  value,
  step = 1,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const display = draft ?? value.toLocaleString("id-ID");
  const stepBy = (direction: 1 | -1) => {
    setDraft(null);
    onChange(Math.max(0, value + direction * step));
  };
  return (
    <div>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <div className="custom-number">
        <button
          type="button"
          className="custom-number-step"
          aria-label={`Kurangi ${label}`}
          data-tooltip="Kurangi"
          onClick={() => stepBy(-1)}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M5 12h14" />
          </svg>
        </button>
        <input
          id={id}
          className="custom-number-input"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          value={display}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={() => setDraft(null)}
          onChange={(event) => {
            const digits = event.target.value.replace(/\D/g, "").slice(0, 12);
            setDraft(digits ? Number(digits).toLocaleString("id-ID") : "");
            onChange(digits ? Number(digits) : 0);
          }}
        />
        <button
          type="button"
          className="custom-number-step"
          aria-label={`Tambah ${label}`}
          data-tooltip="Tambah"
          onClick={() => stepBy(1)}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      </div>
    </div>
  );
}

/* Gerbang Akun Kasol: satu akun WA + PIN 6 digit untuk idebisnis dan
   aplikasi Kasol lain (pola mitra). Dipakai di Blueprint Saya & Checkout. */
function KasolLogin({ onAuth }: { onAuth: (token: string) => void }) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"masuk" | "daftar">("masuk");
  const [name, setName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");
  const [error, setError] = useState("");
  const auth = useMutation({
    mutationFn: async () =>
      tab === "daftar"
        ? await api.registerAccount({ name: name.trim(), whatsapp: whatsapp.trim(), pin })
        : await api.loginAccount({ whatsapp: whatsapp.trim(), pin }),
    onSuccess: (res) => {
      setError("");
      onAuth(res.token);
      queryClient.invalidateQueries({ queryKey: ["state"] });
    },
    onError: (e) => {
      const message = e instanceof Error ? e.message : "Gagal masuk. Coba lagi.";
      setError(message);
      if (message.includes("sudah punya Akun Kasol")) setTab("masuk");
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (tab === "daftar" && name.trim().length < 2) return setError("Isi nama lengkapmu dulu.");
    if (whatsapp.replace(/\D/g, "").length < 9)
      return setError("Nomor WhatsApp minimal 9 digit.");
    if (tab === "daftar" && !/^\d{6}$/.test(pin))
      return setError("PIN Akun Kasol 6 digit angka.");
    if (tab === "masuk" && !/^\d{6,12}$/.test(pin))
      return setError("PIN Akun Kasol minimal 6 digit angka.");
    if (tab === "daftar" && pin !== pin2) return setError("Ulangi PIN-nya belum sama.");
    setError("");
    auth.mutate();
  };
  const digits = (v: string, max = 6) => v.replace(/\D/g, "").slice(0, max);
  return (
    <form className="panel auth-panel" onSubmit={submit} noValidate>
      <div className="auth-tabs" role="tablist" aria-label="Masuk atau daftar Akun Kasol">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "masuk"}
          className={tab === "masuk" ? "on" : undefined}
          onClick={() => {
            setTab("masuk");
            setError("");
          }}
        >
          Masuk
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "daftar"}
          className={tab === "daftar" ? "on" : undefined}
          onClick={() => {
            setTab("daftar");
            setError("");
          }}
        >
          Daftar
        </button>
      </div>
      <h4>{tab === "masuk" ? "Masuk dengan Akun Kasol" : "Daftar Akun Kasol"}</h4>
      <p className="sub">
        Masuk dengan nomor WA + PIN Akun Kasolmu — akun yang sama dengan kaki5 dan
        mitra. Blueprint, progress, dan bundle aplikasimu nempel ke akun ini.
      </p>
      {tab === "daftar" && (
        <>
          <label className="field-label" htmlFor="kasol-nama">
            Nama lengkap
          </label>
          <input
            id="kasol-nama"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            name="nama" maxLength={80}
            autoComplete="name"
            autoCorrect="off"
            autoCapitalize="words"
            spellCheck={false}
            placeholder="Nama kamu"
          />
        </>
      )}
      <label className="field-label" htmlFor="kasol-wa">
        Nomor WhatsApp
      </label>
      <input
        id="kasol-wa"
        className="input"
        value={whatsapp}
        onChange={(e) => setWhatsapp(e.target.value)}
        name="whatsapp" maxLength={20}
        inputMode="tel"
        autoComplete="tel"
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        placeholder="08xxxxxxxxxx"
      />
      <PinField
        id="kasol-pin"
        label="PIN 6 digit"
        value={pin}
        onChange={(value) => setPin(digits(value, tab === "masuk" ? 12 : 6))}
        autoComplete={tab === "daftar" ? "new-password" : "current-password"}
        inputProps={{ name: "pin" }}
      />
      {tab === "daftar" && (
        <PinField
          id="kasol-pin2"
          label="Ulangi PIN"
          value={pin2}
          onChange={(value) => setPin2(digits(value))}
          autoComplete="new-password"
        />
      )}
      {error && (
        <p className="alert" role="alert" style={{ marginBottom: 12 }}>
          {error}
        </p>
      )}
      <button type="submit" className="btn btn-lime" style={{ width: "100%" }} disabled={auth.isPending}>
        {auth.isPending ? "Memproses…" : tab === "masuk" ? "Masuk →" : "Daftar & Masuk →"}
      </button>
      <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.65, margin: "12px 0 0" }}>
        {tab === "masuk"
          ? "Belum punya akun? Pindah ke tab Daftar. Lupa PIN? Hubungi admin KasirSolo."
          : "Sudah punya Akun Kasol dari kaki5 / mitra? Pindah ke tab Masuk."}
      </p>
    </form>
  );
}

function BlueprintCard({
  b,
  go,
  active,
  pending,
}: {
  b: Blueprint;
  go: (v: View) => void;
  active?: boolean;
  pending?: boolean;
}) {
  return (
    <article className="card">
      <div className="card-media">
        <img className="card-img" src={b.img} alt={b.imgAlt} loading="lazy" draggable={false} />
        <span className="card-badge">{b.category}</span>
      </div>
      <div className="card-meta">
        <span>
          {b.category}
          {b.tempat === "Dari rumah" ? " · dari rumah" : ` · ${b.tempat.toLowerCase()}`}
        </span>
        <span>{b.waktuMulai}</span>
      </div>
      <h4>{b.title}</h4>
      <p>{b.tagline}</p>
      <div className="kpis">
        <div>
          <b>{modalLabel(b)}</b>
          <span>Modal</span>
        </div>
        <div>
          <b>{b.margin}</b>
          <span>Margin</span>
        </div>
        <div>
          <b>{b.bep.replace("±", "")}</b>
          <span>BEP</span>
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <span className="bundle-tag">Bundle aplikasi: {b.appName}</span>
        <span
          className={`status-tag${b.slug === "snack-box-rumahan" ? " ok" : ""}`}
        >
          {chapterCountFor(b)} bab{b.slug === "snack-box-rumahan" ? " lengkap" : ""}
        </span>
        {active && <span className="status-tag ok">Terverifikasi</span>}
        {!active && pending && <span className="status-tag">Menunggu pembayaran/verifikasi</span>}
      </div>
      <div className="card-foot">
        <span className="price">
          Harga dari Katalog Control<small>snapshot saat checkout</small>
        </span>
        <button
          type="button"
          className="btn btn-deep btn-sm"
          onClick={() => go({ name: "detail", slug: b.slug })}
          aria-label={`Lihat detail blueprint ${b.title}`}
        >
          Lihat Detail
        </button>
      </div>
    </article>
  );
}

function Home({
  go,
  onOpenCalc,
  account,
  orders,
  progress,
  worksheet,
  activeSlugs,
}: {
  go: (v: View) => void;
  onOpenCalc: () => void;
  account: Account | null;
  orders: Order[];
  progress: State["progress"];
  worksheet: State["worksheet"];
  activeSlugs: Set<string>;
}) {
  const [q, setQ] = useState("");
  const featured = BLUEPRINTS.filter((b) => b.featured).slice(0, 3);
  const myOrder = orders.find((o) => o.status === "terverifikasi") ?? orders[0];
  const mockB = myOrder ? bySlug(myOrder.blueprintSlug) : (BLUEPRINTS[0] as Blueprint);
  const mockPct = myOrder ? progressPct(mockB, progress, worksheet) : 0;
  const mockChapter = currentChapterNumber(mockB, progress, worksheet);
  const mockChapterTitle = chaptersFor(mockB)[mockChapter - 1]?.title ?? "";

  const heroSearch = (e: FormEvent) => {
    e.preventDefault();
    go({ name: "catalog", q: q.trim() || undefined });
  };

  return (
    <div>
      <div className="hero">
        <div>
          <span className="eyebrow">Blueprint bisnis siap jalan</span>
          <h2 className="big">
            Punya modal, bingung mulai usaha apa? <span className="hl">Ini jalannya.</span>
          </h2>
          <p className="lead">
            Bukan sekadar ide. Setiap blueprint berisi riset, hitungan modal, SOP, sampai
            checklist eksekusi — jumlah babnya mengikuti konteks usahanya, dipelajari
            langsung di web, nempel ke Akun Kasol kamu.
          </p>
          <form className="searchbar" onSubmit={heroSearch} noValidate>
            <SearchField
              value={q}
              onChange={setQ}
              placeholder="Cari ide: snack box, laundry, kopi…"
              ariaLabel="Cari ide bisnis"
            />
            <button type="submit" className="btn btn-lime">
              Cari Ide
            </button>
          </form>
        </div>
        <button
          type="button"
          className="mock"
          onClick={() => go(myOrder ? { name: "learn", slug: mockB.slug } : { name: "mine" })}
          aria-label={
            myOrder
              ? `Lanjut belajar ${mockB.title}`
              : account
                ? "Ke Blueprint Saya"
                : "Masuk dengan Akun Kasol untuk membuka Blueprint Saya"
          }
        >
          <span className="mock-head">
            <b>Blueprint Saya</b>
            <span>
              {myOrder
                ? "Akun Kasol terhubung"
                : account
                  ? "Sudah masuk · belum ada blueprint"
                  : "Masuk Akun Kasol dulu"}
            </span>
          </span>
          <span className="mock-card">
            <h4>{mockB.title}</h4>
            <p>
              Bab {mockChapter} dari {chapterCountFor(mockB)} · {mockChapterTitle}
            </p>
            <span className="bar">
              <i style={{ width: `${mockPct}%` }} />
            </span>
            <span className="mock-row">
              <span>Progress belajar</span>
              <span>{mockPct}%</span>
            </span>
          </span>
          <span className="mock-grid">
            <span className="mock-card">
              <b className="num">{mockB.appName}</b>
              <span>Bundle {mockB.appName} · akses belajar {myOrder?.status === "terverifikasi" ? "terbuka" : "sesudah terverifikasi"}</span>
            </span>
            <span className="mock-card">
              <b className="num">{chapterCountFor(mockB)} bab</b>
              <span>Struktur mengikuti konteks usaha</span>
            </span>
          </span>
        </button>
      </div>

      <div className="section">
        <span className="eyebrow">Unggulan</span>
        <h3 className="sec">Blueprint pilihan minggu ini</h3>
        <p className="lead">
          Kartu menampilkan angka yang paling dicari calon pembeli: modal, margin, dan balik
          modal. <em>Angka adalah estimasi awal — sesuaikan dengan harga di daerahmu.</em>
        </p>
        <div className="grid3">
          {featured.map((b) => (
            <BlueprintCard key={b.slug} b={b} go={go} active={activeSlugs.has(b.slug)} />
          ))}
        </div>
        <div style={{ textAlign: "center", marginTop: 28 }}>
          <button type="button" className="btn btn-lime" onClick={() => go({ name: "catalog" })}>
            Lihat semua katalog →
          </button>
        </div>
      </div>

      <div className="section" id="cara-kerja">
        <span className="eyebrow">Cara kerja</span>
        <h3 className="sec">Dari bingung jadi jualan, 3 langkah</h3>
        <div className="steps">
          <div className="step">
            <div className="no">01</div>
            <h4>Pilih ide sesuai modal</h4>
            <p>
              Filter katalog dari modal dan kondisi kamu — dari rumah atau perlu tempat. Coba
              kalkulator untungnya dulu, gratis.
            </p>
          </div>
          <div className="step">
            <div className="no">02</div>
            <h4>Belajar bab sesuai usaha</h4>
            <p>
              Jumlah bab mengikuti jenis bisnisnya — riset, modal, SOP, marketing, sampai
              target jalan. Ada checklist interaktif dan progress tersimpan per akun.
            </p>
          </div>
          <div className="step">
            <div className="no">03</div>
            <h4>Jualan pakai app Kasol</h4>
            <p>
              Ambil paket bundle: blueprint plus lisensi aplikasi Kasol pendukungnya,
              ketentuan lisensinya mengikuti masing-masing aplikasi dan menempel ke Akun
              Kasolmu. Sesudah pembayaran terverifikasi, cukup login aplikasi bundle
              dengan akun yang sama.
            </p>
          </div>
        </div>
      </div>

      <div className="section split">
        <div>
          <span className="eyebrow">Kenapa bukan ide mentah</span>
          <h3 className="sec">Yang kamu beli itu sistemnya, bukan judulnya</h3>
          <ul className="check-list">
            <li>
              <span className="tick">✓</span>
              <span>
                <b>Hitungan nyata</b> — HPP, margin, dan BEP dihitung dari harga bahan, bukan
                janji manis.
              </span>
            </li>
            <li>
              <span className="tick">✓</span>
              <span>
                <b>SOP siap pakai</b> — produksi, operasional harian, dan script WhatsApp buat
                order pertama.
              </span>
            </li>
            <li>
              <span className="tick">✓</span>
              <span>
                <b>Nempel ke akunmu</b> — blueprint, progress, dan referral tersimpan satu
                akun, bundle aplikasinya mengikuti jenis ide.
              </span>
            </li>
            <li>
              <span className="tick">✓</span>
              <span>
                <b>Belajar di web</b> — tidak ada PDF yang bisa di-forward; akses terikat akunmu.
              </span>
            </li>
          </ul>
          <button
            type="button"
            className="btn btn-lime"
            style={{ marginTop: 24 }}
            aria-haspopup="dialog"
            onClick={onOpenCalc}
          >
            Coba Kalkulator Untung — Gratis
          </button>
        </div>
        <div id="faq" className="faq">
          <span className="eyebrow">FAQ</span>
          <h3 className="sec" style={{ marginBottom: 14 }}>
            Sering ditanyakan
          </h3>
          <FaqItem id="faq-pdf" question="Apakah dapat file PDF?" defaultOpen>
            <p>
              Tidak. Blueprint dipelajari langsung di web lewat akunmu, supaya selalu versi
              terbaru dan progress belajar tersimpan.
            </p>
          </FaqItem>
          <FaqItem
            id="faq-akun-kaki5"
            question="Saya sudah punya akun kaki5, perlu daftar lagi?"
          >
            <p>
              Tidak perlu. IdeBisnis memakai Akun Kasol yang sama dengan kaki5 dan
              mitra — masuk saja dengan nomor WA dan PIN yang sama.
            </p>
          </FaqItem>
          <FaqItem id="faq-bayar" question="Bagaimana cara bayarnya?">
            <p>
              QRIS atau transfer bank sesuai harga Katalog Control saat checkout, upload bukti
              bayarnya, lalu admin memverifikasi di Control. Sesudah terverifikasi, blueprint
              langsung terbuka di Blueprint Saya.
            </p>
          </FaqItem>
          <FaqItem id="faq-bundle" question="Apa itu paket bundle?">
            <p>
              Blueprint plus lisensi aplikasi Kasol yang cocok (mis. kaki5 untuk kuliner).
              Ketentuan lisensi mengikuti masing-masing aplikasi — kaki5 sekali bayar
              selamanya, aplikasi lain sesuai ketentuan aplikasinya — dan menempel ke Akun
              Kasolmu. Sesudah pembayaran terverifikasi, aktivasinya cukup login aplikasi
              bundle dengan Akun Kasol yang sama.
            </p>
          </FaqItem>
        </div>
      </div>
    </div>
  );
}

function Catalog({
  go,
  activeSlugs,
  pendingSlugs,
  initialModal,
  initialQ,
}: {
  go: (v: View) => void;
  activeSlugs: Set<string>;
  pendingSlugs: Set<string>;
  initialModal?: number;
  initialQ?: string;
}) {
  const [q, setQ] = useState(initialQ ?? "");
  const [modal, setModal] = useState(initialModal ?? 99);
  const [cat, setCat] = useState("Semua");
  const [home, setHome] = useState(false);
  /* Filter Modal/Kategori/Tempat jadi tombol akordeon sejajar kotak
     pencarian (keputusan pemilik 2026-12-11): satu panel terbuka pada
     satu waktu, opsi-opsinya berbaris horizontal di bawah tombol. */
  const [openFilter, setOpenFilter] = useState<"modal" | "kategori" | "tempat" | null>(null);
  const categories = ["Semua", ...new Set(BLUEPRINTS.map((b) => b.category))];
  const filtered = BLUEPRINTS.filter((b) => {
    if (q && !`${b.title} ${b.category} ${b.appName}`.toLowerCase().includes(q.toLowerCase()))
      return false;
    if (b.modalMin > modal * 1000000) return false;
    if (cat !== "Semua" && b.category !== cat) return false;
    if (home && b.tempat !== "Dari rumah") return false;
    return true;
  });
  return (
    <div className="section">
      <span className="eyebrow">Katalog · {filtered.length} blueprint</span>
      <h3 className="sec" style={{ fontSize: "clamp(26px,3.6vw,38px)" }}>
        Semua blueprint ide bisnis
      </h3>
      <p className="lead">
        Filter berdasarkan modal, kategori, dan bisa-tidaknya dijalankan dari rumah.
        Jumlah bab tiap blueprint mengikuti konteks usahanya.{" "}
        <em>Angka modal &amp; margin adalah estimasi awal.</em>
      </p>
      <div className="catalog-toolbar">
        <div className="searchbar catalog-search">
          <SearchField
            value={q}
            onChange={setQ}
            placeholder="Cari ide: snack box, laundry, kopi…"
            ariaLabel="Cari blueprint"
          />
        </div>
        <div className="catalog-filter-btns" role="group" aria-label="Filter katalog">
          {(
            [
              {
                key: "modal",
                label: "Modal",
                value: modal === 99 ? "Semua" : `< Rp${modal} jt`,
                active: modal !== 99,
              },
              { key: "kategori", label: "Kategori", value: cat, active: cat !== "Semua" },
              {
                key: "tempat",
                label: "Tempat",
                value: home ? "Bisa dari rumah" : "Semua",
                active: home,
              },
            ] as const
          ).map((f) => (
            <button
              key={f.key}
              type="button"
              id={`filter-btn-${f.key}`}
              className={`filter-accordion-btn${openFilter === f.key ? " open" : ""}${f.active ? " active" : ""}`}
              aria-expanded={openFilter === f.key}
              aria-controls={`filter-panel-${f.key}`}
              aria-label={`Filter ${f.label}: ${f.value}`}
              onClick={() => setOpenFilter((cur) => (cur === f.key ? null : f.key))}
            >
              <span className="filter-accordion-name">{f.label}</span>
              <span className="filter-accordion-value">{f.value}</span>
              <svg
                className="filter-accordion-chev"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
          ))}
        </div>
        {openFilter && (
          <div
            id={`filter-panel-${openFilter}`}
            className="filter-accordion-panel"
            role="region"
            aria-labelledby={`filter-btn-${openFilter}`}
          >
            {openFilter === "modal" &&
              (
                [
                  [2, "< Rp2 jt"],
                  [5, "< Rp5 jt"],
                  [10, "< Rp10 jt"],
                  [99, "Semua"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={label}
                  type="button"
                  className={`chip${modal === value ? " on" : ""}`}
                  aria-pressed={modal === value}
                  onClick={() => setModal(value)}
                >
                  {label}
                </button>
              ))}
            {openFilter === "kategori" &&
              categories.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`chip${cat === c ? " on" : ""}`}
                  aria-pressed={cat === c}
                  onClick={() => setCat(c)}
                >
                  {c}
                </button>
              ))}
            {openFilter === "tempat" && (
              <>
                <button
                  type="button"
                  className={`chip${!home ? " on" : ""}`}
                  aria-pressed={!home}
                  onClick={() => setHome(false)}
                >
                  Semua
                </button>
                <button
                  type="button"
                  className={`chip${home ? " on" : ""}`}
                  aria-pressed={home}
                  onClick={() => setHome(true)}
                >
                  Bisa dari rumah
                </button>
              </>
            )}
          </div>
        )}
      </div>
      {filtered.length === 0 ? (
        <div className="empty">
          <b>Tidak ada blueprint yang cocok.</b>
          <br />
          Coba longgarkan filter modal atau kategori.
          <div style={{ marginTop: 16 }}>
            <button
              type="button"
              className="btn btn-deep btn-sm"
              onClick={() => {
                setQ("");
                setModal(99);
                setCat("Semua");
                setHome(false);
                setOpenFilter(null);
              }}
            >
              Reset filter
            </button>
          </div>
        </div>
      ) : (
        <div className="grid3">
          {filtered.map((b) => (
            <BlueprintCard
              key={b.slug}
              b={b}
              go={go}
              active={activeSlugs.has(b.slug)}
              pending={pendingSlugs.has(b.slug)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/* Harga paket dibaca dari Katalog Control (site_content.
   ide_bisnis_catalog lewat aksi getCatalog), bukan hardcode website.
   Entri belum ada / belum tampil / harga kosong = paket belum bisa
   dibeli; server menegakkan aturan yang sama saat checkout dan
   menyimpan snapshot amount-nya ke pesanan. */
type CatalogEntry = ApiResponse<typeof api, "getCatalog">["entries"][number];

function useCatalogEntry(websiteSlug: string) {
  const catalog = useQuery({
    queryKey: ["catalog"],
    queryFn: () => api.getCatalog({}),
    staleTime: 60_000,
  });
  const entry: CatalogEntry | null =
    catalog.data?.entries.find((e) => e.websiteSlug === websiteSlug) ?? null;
  const priceFor = (pkg: PackageId): number | null =>
    entry && entry.status === "tampil" ? entry.packages[pkg].price : null;
  return { catalog, entry, priceFor };
}

function catalogPriceLabel(
  catalog: ReturnType<typeof useCatalogEntry>["catalog"],
  entry: CatalogEntry | null,
  price: number | null,
): string {
  if (catalog.isPending) return "Memuat harga dari Katalog Control…";
  if (!catalog.data?.reachable) return "Katalog Control belum terbaca";
  if (!entry || entry.status !== "tampil") return "Belum ditampilkan di Katalog Control";
  if (price === null) return "Harga belum diisi admin di Control";
  return rupiah(price);
}

/* Ketentuan lisensi bundle per aplikasi (koreksi pemilik 2026-12-11):
   jangan disamaratakan. Hanya kaki5 yang terverifikasi sekali bayar
   selamanya dari kode/katalognya; aplikasi lain netral mengikuti
   ketentuan aplikasi itu sampai terverifikasi dari katalog/kodenya. */
function bundleLicenseShort(appName: string): string {
  return appName === "kaki5"
    ? "sekali bayar selamanya"
    : "mengikuti ketentuan aplikasi";
}
function bundleLicenseText(appName: string): string {
  return appName === "kaki5"
    ? `Lisensi ${appName} sekali bayar selamanya, menempel ke Akun Kasol — perangkat tidak dibatasi, pengguna mengikuti katalog. Sesudah terverifikasi cukup login ${appName} dengan Akun Kasol yang sama, tanpa serial manual.`
    : `Lisensi ${appName} mengikuti ketentuan aplikasi ${appName} di katalog KasirSolo dan menempel ke Akun Kasolmu. Sesudah terverifikasi cukup login ${appName} dengan Akun Kasol yang sama.`;
}

function packageDesc(id: PackageId, b: Blueprint): string {
  if (id === "blueprint")
    return `${chapterCountFor(b)} bab${b.slug === "snack-box-rumahan" ? " lengkap" : ""} + checklist + template di web.`;
  if (id === "blueprint_app")
    return `Ditambah ${bundleLicenseText(b.appName)}`;
  return "Semua di atas plus paket template promosi & operasional siap pakai.";
}

/* Label paket terpilih yang sama dipakai kartu kiri detail, panel
   Pilih Paket, kartu kiri checkout, dan ringkasan pesanan — semuanya
   membaca state pkg yang sama, jadi tidak ada yang tertinggal statis. */
function selectedPackageLabel(id: PackageId, b: Blueprint): string {
  return packageName(id).replace("Aplikasi", `Aplikasi ${b.appName}`);
}

function Detail({
  b,
  pkg,
  onPkgChange,
  go,
  onOpenCalc,
  active,
  pending,
  progress,
  worksheet,
}: {
  b: Blueprint;
  pkg: PackageId;
  onPkgChange: (pkg: PackageId) => void;
  go: (v: View) => void;
  onOpenCalc: (slug?: string) => void;
  active: boolean;
  pending: boolean;
  progress: State["progress"];
  worksheet: State["worksheet"];
}) {
  const chapters = chaptersFor(b);
  const gate = checklistGate(b, progress, worksheet);
  const { catalog, entry, priceFor } = useCatalogEntry(b.slug);
  const selectedPrice = priceFor(pkg);
  const canCheckout = selectedPrice !== null;
  return (
    <div className="detail-layout">
        <div className="detail-intro">
          <button type="button" className="back-link" onClick={() => go({ name: "catalog" })}>
            ← Katalog Ide
          </button>
          <div style={{ marginTop: 10 }}>
            <span className="eyebrow">
              {b.category} · {b.tempat === "Dari rumah" ? "Bisa dari rumah" : b.tempat} · Paket{" "}
              {selectedPackageLabel(pkg, b)}
            </span>
          </div>
          <h2 className="big" style={{ fontSize: "clamp(28px,4vw,44px)" }}>
            {b.title}
          </h2>
          <p className="lead">
            {b.desc} {chapterRationaleFor(b)}
          </p>
          <div className="stat-grid">
            <div className="stat">
              <b>{modalLabel(b)}</b>
              <span>Modal awal (estimasi)</span>
            </div>
            <div className="stat">
              <b>{b.margin}</b>
              <span>Margin kotor (estimasi)</span>
            </div>
            <div className="stat">
              <b>{b.bep.replace("±", "")}</b>
              <span>BEP per hari (estimasi)</span>
            </div>
            <div className="stat">
              <b>{b.balikModal}</b>
              <span>Balik modal (estimasi)</span>
            </div>
          </div>
          <img className="detail-img" src={b.img} alt={b.imgAlt} draggable={false} />
          <div style={{ display: "flex", gap: 10, marginTop: 22, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn-lime"
              onClick={() => go({ name: "learn", slug: b.slug })}
            >
              Preview Gratis Bab 1–2
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              aria-haspopup="dialog"
              onClick={() => onOpenCalc(b.slug)}
            >
              Hitung HPP Sendiri
            </button>
          </div>
        </div>
        <div className="detail-package-panel">
          <span className="eyebrow">Pilih paket</span>
          <div style={{ display: "grid", gap: 12, marginTop: 14 }} role="radiogroup" aria-label="Pilihan paket">
            {PACKAGES.map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={pkg === p.id}
                className={`pkg${pkg === p.id ? " on" : ""}`}
                onClick={() => onPkgChange(p.id)}
              >
                <h4>
                  <span className="pkg-title">
                    <span className="pkg-dot" aria-hidden="true" />
                    {p.name}
                  </span>
                  {pkg === p.id && <em>✓ Terpilih</em>}
                </h4>
                <p>{packageDesc(p.id, b)}</p>
                <div className={priceFor(p.id) !== null ? "price" : "price price-note"}>
                  {catalogPriceLabel(catalog, entry, priceFor(p.id))}
                  {entry?.status === "tampil" &&
                  entry.packages[p.id].priceBefore !== null &&
                  priceFor(p.id) !== null &&
                  (entry.packages[p.id].priceBefore ?? 0) > (priceFor(p.id) ?? 0) ? (
                    <small>
                      {" "}
                      <s>{rupiah(entry.packages[p.id].priceBefore ?? 0)}</s>
                    </small>
                  ) : null}
                </div>
              </button>
            ))}
          </div>
          {active ? (
            <button
              type="button"
              className="btn btn-deep"
              style={{ width: "100%", marginTop: 14 }}
              onClick={() => go({ name: "learn", slug: b.slug })}
            >
              Lanjut Belajar →
            </button>
          ) : pending ? (
            <button
              type="button"
              className="btn btn-deep"
              style={{ width: "100%", marginTop: 14 }}
              onClick={() => go({ name: "mine" })}
            >
              Lihat Status Pengajuan →
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-deep"
              style={{ width: "100%", marginTop: 14 }}
              disabled={!canCheckout}
              onClick={() => go({ name: "checkout", slug: b.slug, pkg })}
            >
              {catalog.isPending
                ? "Memuat harga…"
                : canCheckout
                  ? "Lanjut ke Checkout →"
                  : "Belum bisa dibeli"}
            </button>
          )}
          <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.65, margin: "10px 2px 0" }}>
            Harga diambil dari Katalog Control dan tersimpan sebagai snapshot pesanan saat
            checkout. Bayar manual QRIS/transfer, admin memverifikasi di Control.
          </p>
        </div>
      <div className="section detail-chapters">
        <span className="eyebrow">Isi blueprint</span>
        <h3 className="sec">{chapters.length} bab, disusun mengikuti cara usaha ini berjalan</h3>
        <div className="chapter-list">
          {chapters.map((c, i) => {
            const entitled = i < 2 || active;
            const prerequisite = gate.prerequisiteFor(i);
            /* Bab gratis (1–2) materinya selalu terbuka dibaca; gerbang
               berurutan hanya mengunci step checklist-nya dan bab
               berbayar berikutnya. */
            const open = i < 2 || (active && prerequisite === undefined);
            const pill =
              i < 2 && !active
                ? "Preview gratis →"
                : gate.chapterFull[i]
                  ? "Checklist penuh ✓"
                  : prerequisite !== undefined && i >= 2
                    ? `Terkunci · selesaikan Bab ${prerequisite + 1}`
                    : !entitled
                      ? "Sesudah beli"
                      : "Terbuka →";
            return (
              <button
                key={c.title}
                type="button"
                className="chapter"
                onClick={() => go({ name: "learn", slug: b.slug, chapter: i })}
                aria-label={
                  open
                    ? `Buka bab ${i + 1}: ${c.title}`
                    : `Bab ${i + 1}: ${c.title} (terkunci)`
                }
              >
                <span className="no">{i + 1}</span>
                <span className="grow">
                  <b>{c.title}</b>
                  <span className="sub">{c.subtitle}</span>
                </span>
                <span className={`pill ${open || gate.chapterFull[i] ? "free" : "lock"}`}>
                  {pill}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Learn({
  b,
  go,
  account,
  token,
  active,
  pending,
  progress,
  worksheet,
  pkg,
  initialChapter,
}: {
  b: Blueprint;
  go: (v: View) => void;
  account: Account | null;
  token: string;
  active: boolean;
  pending: boolean;
  progress: State["progress"];
  worksheet: State["worksheet"];
  pkg: PackageId;
  initialChapter?: number;
}) {
  const queryClient = useQueryClient();
  const chapters = chaptersFor(b);
  const total = chapters.reduce((n, c) => n + c.checklist.length, 0);
  const gate = checklistGate(b, progress, worksheet);
  const doneSet = gate.doneSet;
  const verifiedTotal = gate.verifiedCounts.reduce((n, c) => n + c, 0);
  const pct = total ? Math.round((verifiedTotal / total) * 100) : 0;
  const chapterDone = (i: number) => gate.chapterFull[i] ?? false;
  const [chapter, setChapter] = useState(() =>
    Math.min(
      chapters.length - 1,
      Math.max(
        0,
        initialChapter ??
          (gate.firstIncomplete >= 0 ? gate.firstIncomplete : chapters.length - 1),
      ),
    ),
  );
  const cur = chapters[chapter] ?? (chapters[0] as (typeof chapters)[number]);
  /* Bab gratis (1–2) materinya tetap terbuka dibaca sebagai preview
     gratis, tidak dikunci gerbang berurutan. Yang terkunci: step
     checklist bab ini sampai checklist bab sebelumnya penuh
     (checklistLocked), dan materi bab berbayar berikutnya sampai
     checklist bab-bab sebelumnya penuh + sudah beli. */
  const entitled = chapter < 2 || active;
  const prerequisite = gate.prerequisiteFor(chapter);
  const unlocked = chapter < 2 || (active && prerequisite === undefined);
  const checklistLocked = prerequisite !== undefined;
  const curVerified = gate.verifiedCounts[chapter] ?? 0;
  const curFull = chapterDone(chapter);
  /* Lanjut ke bab gratis berikutnya selalu bisa (materinya terbuka);
     ke bab berbayar hanya sesudah checklist bab ini penuh. */
  const nextChapterOpen = chapter + 1 < 2 || curFull;
  const rec = BLUEPRINTS.find((x) => x.slug !== b.slug && x.appName === b.appName) ??
    BLUEPRINTS.find((x) => x.slug !== b.slug);

  /* Worksheet interaktif (Snack Box dulu): draft isian checklist,
     disimpan per Akun Kasol lewat saveWorksheet. Draft diinisialisasi
     dari data server saat halaman dibuka; perubahan server hanya
     datang dari simpanan sendiri, jadi draft tidak ditimpa. */
  const isSnack = b.slug === "snack-box-rumahan";
  const serverEntries = useMemo(() => {
    const map: Record<string, string> = {};
    for (const row of worksheet) {
      if (row.blueprintSlug === b.slug) map[row.fieldKey] = row.value;
    }
    return map;
  }, [worksheet, b.slug]);
  const [draft, setDraft] = useState<Record<string, string>>(() => ({ ...serverEntries }));
  /* Daftar checklist tetap ringkas tertutup; klik satu item membuka
     detailnya dalam modal wizard langkah demi langkah untuk mengisi
     data item itu, tombol tandai selesai di langkah akhir wizard. */
  const [openItem, setOpenItem] = useState<number | null>(null);
  /* Mobile native app: daftar bab/progress jadi FAB tepi layar yang
     membuka bottom sheet; desktop tetap kartu samping. */
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState(0);
  const [modalError, setModalError] = useState("");
  const [itemMsg, setItemMsg] = useState("");
  const reco = useMemo(() => buildRecommendation(draft), [draft]);

  /* Tombol di akhir wizard modal detail: menyimpan isian item itu (worksheet
     Snack Box) sekaligus menandai checklist selesai — trigger eksplisit
     dari user. done=null berarti simpan perubahan saja, status selesai
     tidak berubah. */
  const saveItem = useMutation({
    mutationFn: async ({ j, done }: { j: number; done: boolean | null }) => {
      const group = isSnack
        ? (SNACK_WORKSHEET[chapter] ?? []).find((g) => g.checklistIndex === j)
        : undefined;
      if (group && group.fields.length > 0) {
        await api.saveWorksheet({
          sessionToken: token,
          blueprintSlug: b.slug,
          entries: group.fields.map((field) => ({
            fieldKey: field.key,
            value: draft[field.key] ?? "",
          })),
        });
      }
      if (done !== null) {
        await api.toggleProgress({
          sessionToken: token,
          blueprintSlug: b.slug,
          itemKey: progressItemKey(b, chapter, j),
          done,
        });
      }
    },
    onSuccess: (_data, vars) => {
      setModalError("");
      setOpenItem(null);
      setItemMsg(
        vars.done === true
          ? "✓ Checklist terverifikasi selesai dan datanya tersimpan di Akun Kasolmu."
          : vars.done === false
            ? "Tanda selesai dibatalkan. Isianmu tetap tersimpan."
            : "Perubahan tersimpan di Akun Kasolmu.",
      );
      queryClient.invalidateQueries({ queryKey: ["state"] });
    },
    onError: (error) => {
      setModalError(
        error instanceof Error ? error.message : "Data gagal disimpan. Coba lagi ya.",
      );
    },
  });

  const openGroup =
    openItem !== null && isSnack
      ? (SNACK_WORKSHEET[chapter] ?? []).find((g) => g.checklistIndex === openItem)
      : undefined;
  const openDone =
    openItem !== null && doneSet.has(progressItemKey(b, chapter, openItem));
  const openRequired = openGroup?.fields.filter((field) => field.required) ?? [];
  const openFilled = openRequired.filter(
    (field) => (draft[field.key] ?? "").trim(),
  ).length;
  const openRequiredFull = openFilled === openRequired.length;
  const openVerified =
    openItem !== null && gate.itemVerified(chapter, openItem);

  /* Langkah wizard per checklist: satu langkah per kolom isian (tabel
     pesaing Bab 1: satu langkah per pesaing), lalu langkah terakhir
     review + tombol tandai selesai. Item tanpa worksheet langsung
     satu langkah akhir. */
  const wizardSteps: { title: string; fields: WsField[] }[] = !openGroup
    ? []
    : openGroup.competitors
      ? [0, 1, 2, 3, 4].map((i) => ({
          title: `Pesaing ${i + 1}`,
          fields: openGroup.fields.slice(i * 5, i * 5 + 5),
        }))
      : openGroup.fields.map((field) => ({ title: field.label, fields: [field] }));
  const wizardTotal = wizardSteps.length + 1;
  const wizardStepClamped = Math.min(wizardStep, wizardTotal - 1);
  const wizardFinal = wizardStepClamped >= wizardSteps.length;
  const currentWizardStep = wizardSteps[wizardStepClamped];

  /* Gerbang per langkah wizard: langkah berikutnya (termasuk lompat
     lewat titik langkah) hanya terbuka sesudah kolom inti (*) semua
     langkah sebelumnya terisi. Mundur selalu boleh; langkah berisi
     kolom opsional saja boleh dilewati kosong. */
  const missingRequiredForStep = (stepIdx: number): WsField[] =>
    (wizardSteps[stepIdx]?.fields ?? []).filter(
      (field) => field.required && !(draft[field.key] ?? "").trim(),
    );
  const currentMissingRequired = wizardFinal
    ? []
    : missingRequiredForStep(wizardStepClamped);
  const firstIncompleteWizardStep = wizardSteps.findIndex(
    (_, i) => missingRequiredForStep(i).length > 0,
  );
  const canJumpToWizardStep = (target: number): boolean =>
    target <= wizardStepClamped ||
    firstIncompleteWizardStep === -1 ||
    target <= firstIncompleteWizardStep;

  /* Review langkah akhir dikelompokkan per awalan label ("Pesaing 1",
     "Paket Hemat") supaya awalan tidak diulang di tiap baris dan
     isian mudah dipindai; grup yang seluruhnya kosong diringkas
     jadi satu baris "Belum diisi". */
  const reviewGroups: {
    title: string;
    step: number;
    rows: { field: WsField; label: string }[];
    hideLabels: boolean;
    empty: boolean;
  }[] = [];
  if (openGroup) {
    for (const field of openGroup.fields) {
      const sep = field.label.indexOf(" — ");
      const prefix = sep > 0 ? field.label.slice(0, sep) : null;
      const short = sep > 0 ? field.label.slice(sep + 3) : field.label;
      const label = short.charAt(0).toUpperCase() + short.slice(1);
      const last = reviewGroups[reviewGroups.length - 1];
      if (last && ((prefix !== null && last.title === prefix) || (prefix === null && last.title === ""))) {
        last.rows.push({ field, label });
      } else {
        reviewGroups.push({
          title: prefix ?? "",
          step: Math.max(
            0,
            wizardSteps.findIndex((s) => s.fields.some((f) => f.key === field.key)),
          ),
          rows: [{ field, label }],
          hideLabels: false,
          empty: false,
        });
      }
    }
    for (const group of reviewGroups) {
      group.empty = group.rows.every(
        (row) => !(draft[row.field.key] ?? "").trim(),
      );
      if (!group.title) {
        group.title =
          group.rows.length === 1
            ? (group.rows[0]?.label ?? "Isianmu")
            : "Ringkasan isian";
        group.hideLabels = group.rows.length === 1;
      }
      if (openGroup.competitors) {
        const nameRow = group.rows[0];
        const nameValue = nameRow ? (draft[nameRow.field.key] ?? "").trim() : "";
        if (nameRow && nameRow.field.key.endsWith("_nama") && nameValue) {
          group.title = `${group.title} · ${nameValue}`;
          group.rows = group.rows.slice(1);
        }
      }
    }
  }

  /* Pindah bab menutup modal dan otomatis scroll ke atas (bab adalah
     halaman sendiri); Escape menutup modal dan scroll halaman
     dikunci selama modal terbuka. */
  useEffect(() => {
    setChaptersOpen(false);
    setOpenItem(null);
    setWizardStep(0);
    setItemMsg("");
    scrollPageTop();
    window.requestAnimationFrame(scrollPageTop);
  }, [chapter]);
  useEffect(() => {
    if (openItem === null && !chaptersOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpenItem(null); setChaptersOpen(false); }
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [openItem, chaptersOpen]);

  /* Lanjut bab TIDAK menandai apa pun. Ke bab gratis berikutnya selalu
     bisa (materinya preview gratis terbuka); ke bab berbayar tombol
     ini hanya aktif sesudah semua checklist bab ini terverifikasi
     satu-satu dari tombol di akhir detail checklist masing-masing. */
  const goNextChapter = () => {
    if (!unlocked || !nextChapterOpen || chapter >= chapters.length - 1) return;
    setChapter(chapter + 1);
  };

  return (
    <div className="learn">
      {chaptersOpen && (
        <button type="button" className="chapters-backdrop" aria-label="Tutup daftar bab" onClick={() => setChaptersOpen(false)} />
      )}
      <aside className={`side${chaptersOpen ? " open" : ""}`} aria-label="Daftar bab dan progress">
        <button type="button" className="back-link" onClick={() => go({ name: "detail", slug: b.slug })}>
          ← Detail blueprint
        </button>
        <h4 style={{ marginTop: 10 }}>{b.title}</h4>
        <p className="sub">
          Mode belajar · {chapters.length} bab ·{" "}
          {active ? "sesudah beli" : "preview gratis bab 1–2"}
        </p>
        <div
          className="bar"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Progress belajar ${pct} persen`}
        >
          <i style={{ width: `${pct}%` }} />
        </div>
        <div className="mock-row" style={{ color: "var(--muted)" }}>
          <span>Progress</span>
          <span>{pct}%</span>
        </div>
        {isSnack && (
          <div className="mock-row" style={{ color: "var(--muted)" }}>
            <span>Data worksheet terisi</span>
            <span>{reco.filledPct}%</span>
          </div>
        )}
        <div className="side-nav">
          {chapters.map((c, i) => {
            /* Bab gratis tidak pernah terkunci materinya; hanya bab
               berbayar yang terkunci gerbang berurutan / belum beli. */
            const locked =
              i >= 2 && (gate.prerequisiteFor(i) !== undefined || !active);
            return (
              <button
                key={c.title}
                type="button"
                className={`${i === chapter ? "on" : ""}${chapterDone(i) ? " done" : ""}${locked ? " locked" : ""}`}
                aria-current={i === chapter ? "page" : undefined}
                aria-label={`Bab ${i + 1}: ${c.title}${locked ? " (terkunci)" : ""}`}
                onClick={() => { setChapter(i); setChaptersOpen(false); }}
              >
                <span className="st">{chapterDone(i) ? "✓" : i + 1}</span>
                {c.title}
                {locked && (
                  <span style={{ marginLeft: "auto", fontSize: 12, letterSpacing: ".06em", textTransform: "uppercase" }}>
                    terkunci
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="upsell" style={{ marginTop: 20 }}>
          <div className="grow">
            <b>Bundle {b.appName} · akses belajar {active ? "terbuka" : "sesudah terverifikasi"}</b>
            <span>
              {b.appDesc} {bundleLicenseText(b.appName)}
            </span>
          </div>
        </div>
      </aside>
      <button
        type="button"
        className="chapters-fab"
        aria-haspopup="dialog"
        aria-expanded={chaptersOpen}
        aria-label={`Daftar bab, progress ${pct} persen, bab ${chapter + 1} dari ${chapters.length}`}
        onClick={() => setChaptersOpen(true)}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13"/><path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>
        <span>Bab {chapter + 1}/{chapters.length} · {pct}%</span>
      </button>
      <article className="lesson">
        <div className="watermark" aria-hidden="true">
          {account ? `${account.name} · idebisnis` : "akun-kasol-kamu · idebisnis"}
        </div>
        <span className="eyebrow" style={{ position: "relative" }}>
          Bab {chapter + 1} · {cur.title}
        </span>
        {chapter < 2 && !active && (
          <span
            className="pill free"
            style={{ marginLeft: 10, position: "relative", fontSize: 13 }}
          >
            Preview gratis
          </span>
        )}
        <h3>{cur.subtitle}</h3>
        {!account && (
          <div className="upsell" style={{ marginTop: 0, marginBottom: 22 }}>
            <div className="grow">
              <b>Progress nempel ke Akun Kasol</b>
              <span>Masuk dulu supaya checklist dan progress belajarmu tersimpan di akunmu.</span>
            </div>
            <button type="button" className="btn btn-lime btn-sm" onClick={() => go({ name: "mine" })}>
              Masuk · Akun Kasol
            </button>
          </div>
        )}
        {unlocked ? (
          <>
            <p>{cur.summary}</p>
            {cur.sections?.map((section) => (
              <section key={section.heading} className="lesson-section">
                <h4>{section.heading}</h4>
                {section.paragraphs?.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
                {section.bullets && (
                  <ul>
                    {section.bullets.map((bullet) => (
                      <li key={bullet}>{bullet}</li>
                    ))}
                  </ul>
                )}
                {section.note && <p className="lesson-note">{section.note}</p>}
              </section>
            ))}
            <div className="sop">
              <h5>
                {isSnack
                  ? "Checklist & worksheet bab ini — klik item untuk membuka wizard detail"
                  : "Checklist bab ini — klik item untuk membuka wizard detail"}
              </h5>
              <p className="ws-intro">
                {checklistLocked && prerequisite !== undefined ? (
                  <>
                    Materi bab ini tetap terbuka dibaca
                    {!active && " sebagai preview gratis"}. Step
                    checklist-nya terkunci sampai semua checklist Bab{" "}
                    {prerequisite + 1} penuh terverifikasi (
                    {gate.verifiedCounts[prerequisite] ?? 0}/
                    {chapters[prerequisite]?.checklist.length ?? 0}) —
                    progresi checklist tetap berurutan.
                  </>
                ) : (
                  <>
                    {chapter === 0 ? (
                      <>
                        Step checklist Bab 2 terkunci sampai semua checklist
                        bab ini penuh terverifikasi ({curVerified}/
                        {cur.checklist.length}); materi Bab 2 tetap terbuka
                        dibaca{!active && " sebagai preview gratis"}.
                      </>
                    ) : (
                      <>
                        Bab berbayar berikutnya terkunci sampai semua
                        checklist bab ini penuh terverifikasi ({curVerified}/
                        {cur.checklist.length}).
                      </>
                    )}{" "}
                    Klik satu item untuk membuka detailnya dalam modal wizard
                    {isSnack ? ": isi datamu langkah demi langkah, " : " dan "}
                    lalu tekan tombol Simpan ceklis di akhir wizard — hanya
                    dari situ checklist terhitung selesai.
                  </>
                )}
                {isSnack &&
                  !checklistLocked &&
                  " Isianmu tersimpan nempel ke Akun Kasol dan dipakai lagi antar bab — harga pesaing Bab 1 jadi pembanding harga paket Bab 2, HPP Bab 3 jadi dasar margin — lalu dirangkum jadi rekomendasi final personal di bab terakhir."}
              </p>
              {cur.checklist.map((item, j) => {
                const key = progressItemKey(b, chapter, j);
                const done = gate.itemVerified(chapter, j);
                const marked = doneSet.has(key);
                const group = isSnack
                  ? (SNACK_WORKSHEET[chapter] ?? []).find((g) => g.checklistIndex === j)
                  : undefined;
                const required = group?.fields.filter((field) => field.required) ?? [];
                const filled = required.filter(
                  (field) => (draft[field.key] ?? "").trim(),
                ).length;
                const dirty = (group?.fields ?? []).some(
                  (field) => (draft[field.key] ?? "") !== (serverEntries[field.key] ?? ""),
                );
                return (
                  <button
                    key={key}
                    type="button"
                    className={`task${done ? " done" : ""}`}
                    aria-haspopup="dialog"
                    aria-label={
                      checklistLocked && prerequisite !== undefined
                        ? `Checklist terkunci: ${item} — selesaikan dulu semua checklist Bab ${prerequisite + 1}`
                        : `Buka wizard detail checklist: ${item}`
                    }
                    disabled={checklistLocked}
                    onClick={() => {
                      setModalError("");
                      setItemMsg("");
                      /* Checklist yang sudah terverifikasi dibuka langsung
                         ke halaman ringkasan isian (langkah akhir wizard);
                         dari situ user bisa Ubah per kelompok isian. */
                      const steps = !group
                        ? 0
                        : group.competitors
                          ? 5
                          : group.fields.length;
                      setWizardStep(done ? steps : 0);
                      setOpenItem(j);
                    }}
                  >
                    <span className="box" aria-hidden="true">✓</span>
                    <span className="task-main">
                      <span className="task-text">{item}</span>
                      {group && required.length > 0 && (
                        <span className="task-meta">
                          Data inti {filled}/{required.length} terisi
                          {dirty ? " · ada isian belum tersimpan" : ""}
                        </span>
                      )}
                    </span>
                    <span className={`task-chip${done ? " ok" : ""}`}>
                      {done
                        ? "Terverifikasi"
                        : checklistLocked
                          ? "Terkunci"
                          : marked
                            ? "Belum terverifikasi"
                            : "Belum"}
                    </span>
                    <span className="task-chev" aria-hidden="true">›</span>
                  </button>
                );
              })}
              {itemMsg && (
                <p className="ws-status ok" role="status">{itemMsg}</p>
              )}
              {isSnack && chapter === 0 && reco.competitors.length > 0 && (
                <p className="lesson-note ws-insight">
                  Dari {reco.competitors.length} pesaing yang kamu isi
                  {reco.competitorMedian > 0 && (
                    <>
                      : harga tengah pasar <b>{rupiah(reco.competitorMedian)}/box</b>
                      {reco.competitorMin > 0 &&
                        ` (rentang ${rupiah(reco.competitorMin)}–${rupiah(reco.competitorMax)})`}
                      . Angka ini jadi pembanding harga paketmu di Bab 2.
                    </>
                  )}
                </p>
              )}
              {isSnack && chapter === 1 && reco.priceVsMedianPct !== null && (
                <p className="lesson-note ws-insight">
                  Paket Standarmu {rupiah(reco.standarHarga)}/box —{" "}
                  {reco.priceVsMedianPct === 0
                    ? "persis di harga tengah pesaing Bab 1"
                    : reco.priceVsMedianPct > 0
                      ? `${reco.priceVsMedianPct}% di atas harga tengah pesaing Bab 1 (${rupiah(reco.competitorMedian)})`
                      : `${Math.abs(reco.priceVsMedianPct)}% di bawah harga tengah pesaing Bab 1 (${rupiah(reco.competitorMedian)})`}
                  .{" "}
                  {reco.priceVsMedianPct > 15
                    ? "Di atas pasar: siapkan alasan jelas (isi lebih, antar lebih pagi, min. order lebih kecil) atau dorong Paket Hemat sebagai pintu masuk."
                    : reco.priceVsMedianPct < -15
                      ? "Jauh di bawah pasar: cek HPP Bab 3 dulu — kalau margin tetap sehat, ini keunggulan penetrasi; kalau tipis, kamu sedang membakar margin."
                      : "Posisi ini masuk akal untuk bersaing — penentunya tinggal HPP dan margin di Bab 3."}
                </p>
              )}
              {isSnack && chapter === 2 && reco.hpp > 0 && (
                <p className="lesson-note ws-insight">
                  HPP Paket Standarmu <b>{rupiah(reco.hpp)}/box</b>
                  {reco.standarHarga > 0 && reco.marginPct !== null ? (
                    <>
                      {" "}vs harga jual Bab 2 {rupiah(reco.standarHarga)} → sisa{" "}
                      <b>{rupiah(reco.marginPerBox)}/box (margin {reco.marginPct}%)</b>.
                      {reco.marginPct < 25
                        ? " Margin di bawah 25% itu tipis: naikkan harga, ubah isi paket, atau tekan HPP sebelum jualan."
                        : reco.marginPct >= 35
                          ? " Margin sehat untuk snack box rumahan."
                          : " Margin cukup, tapi jaga harga bahan supaya tidak tergerus."}
                      {reco.boxesPerDayNeeded !== null &&
                        ` Untuk menutup biaya tetap + target penghasilanmu perlu ±${reco.boxesPerDayNeeded} box/hari produksi.`}
                    </>
                  ) : (
                    <>. Isi harga Paket Standar di Bab 2 supaya marginnya terhitung.</>
                  )}
                </p>
              )}
            </div>
            {isSnack && chapter === chapters.length - 1 && (
              <FinalRecommendation
                entries={draft}
                onJumpChapter={(target) => {
                  if (target >= 2 && gate.prerequisiteFor(target) !== undefined) return;
                  setChapter(target);
                }}
              />
            )}
          </>
        ) : (
          <>
            {prerequisite !== undefined ? (
              <p>
                Bab berbayar ini terkunci. Selesaikan dulu semua checklist
                Bab {prerequisite + 1} (
                {gate.verifiedCounts[prerequisite] ?? 0}/
                {chapters[prerequisite]?.checklist.length ?? 0} terverifikasi) —
                tiap item diverifikasi lewat tombol di akhir detail
                checklist-nya. Bab ini terbuka sesudah checklist semua bab
                sebelumnya penuh terverifikasi.
                {!entitled &&
                  (pending
                    ? " Bab ini juga menunggu pembayaranmu terverifikasi admin."
                    : " Bab ini juga bagian dari paket blueprint penuh sesudah beli.")}
              </p>
            ) : (
              <p>
                {pending
                  ? "Pesananmu sedang menunggu pembayaran/verifikasi di Control. Bab ini terbuka begitu pembayaran terverifikasi admin dan checklist bab sebelumnya penuh."
                  : "Bab ini bagian dari paket blueprint penuh. Bab 1–2 bisa kamu baca gratis sebagai preview gratis; step checklist-nya saja yang tetap berurutan."}
              </p>
            )}
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", position: "relative", marginTop: 18 }}>
              {prerequisite !== undefined && (
                <button
                  type="button"
                  className="btn btn-lime"
                  onClick={() => setChapter(prerequisite)}
                >
                  Ke Bab {prerequisite + 1} — selesaikan checklist
                </button>
              )}
              {!entitled && (
                <button
                  type="button"
                  className={prerequisite !== undefined ? "btn btn-ghost" : "btn btn-lime"}
                  onClick={() =>
                    go(pending ? { name: "mine" } : { name: "checkout", slug: b.slug, pkg })
                  }
                >
                  {pending ? "Lihat Status Pengajuan" : "Ajukan Pembelian"}
                </button>
              )}
              {prerequisite === undefined && entitled && (
                <button type="button" className="btn btn-ghost" onClick={() => setChapter(0)}>
                  Baca Preview Bab 1
                </button>
              )}
            </div>
          </>
        )}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", position: "relative", marginTop: 20 }}>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={chapter === 0}
            onClick={() => setChapter(Math.max(0, chapter - 1))}
          >
            ← Bab sebelumnya
          </button>
          {unlocked && chapter < chapters.length - 1 && (
            <button
              type="button"
              className="btn btn-deep"
              disabled={!nextChapterOpen}
              aria-describedby={!curFull ? "gate-note" : undefined}
              onClick={goNextChapter}
            >
              {nextChapterOpen
                ? `Lanjut ke Bab ${chapter + 2} →`
                : "Bab berikutnya terkunci"}
            </button>
          )}
          {unlocked && chapter === chapters.length - 1 && curFull && (
            <button
              type="button"
              className="btn btn-deep"
              onClick={() => go({ name: "mine" })}
            >
              Semua checklist selesai ✓
            </button>
          )}
        </div>
        {unlocked && !curFull && (
          <p id="gate-note" className="gate-note" role="status">
            Checklist bab ini {curVerified}/{cur.checklist.length} terverifikasi.
            {checklistLocked && prerequisite !== undefined
              ? ` Step checklist bab ini baru terbuka sesudah checklist Bab ${prerequisite + 1} penuh`
              : chapter === 0
                ? ` Step checklist Bab 2 baru terbuka sesudah semuanya penuh; materi Bab 2 tetap bisa dibaca${!active ? " sebagai preview gratis" : ""}`
                : chapter < chapters.length - 1
                  ? " Bab berbayar berikutnya baru terbuka sesudah semuanya penuh"
                  : " Selesaikan semuanya untuk menamatkan blueprint ini"}
            {" "}— tiap item diverifikasi lewat tombol di akhir detail
            checklist-nya, bukan dari tombol lanjut.
            {!account && " Masuk Akun Kasol dulu supaya verifikasinya tersimpan."}
          </p>
        )}
        {rec && (
          <div className="upsell">
            <div className="grow">
              <b>Ide pendamping: {rec.title}</b>
              <span>
                Pelanggan yang sama, modal tambahan kecil. Blueprint-nya nyambung ke aplikasi{" "}
                {rec.appName} yang sama.
              </span>
            </div>
            <button
              type="button"
              className="btn btn-lime btn-sm"
              onClick={() => go({ name: "detail", slug: rec.slug })}
            >
              Lihat blueprint
            </button>
          </div>
        )}
      </article>
      {openItem !== null && cur.checklist[openItem] && (
        <div
          className="ws-modal-backdrop pb-safe"
          onClick={() => {
            if (!saveItem.isPending) setOpenItem(null);
          }}
        >
          <div
            className="ws-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`Wizard detail checklist: ${cur.checklist[openItem]}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ws-modal-head">
              <span className="eyebrow">
                Bab {chapter + 1} · Checklist {openItem + 1} dari {cur.checklist.length}
              </span>
              <button
                type="button"
                className="ws-modal-close tooltip-below"
                aria-label="Tutup detail checklist"
                data-tooltip="Tutup"
                autoFocus
                disabled={saveItem.isPending}
                onClick={() => setOpenItem(null)}
              >
                ×
              </button>
            </div>
            <h4>{cur.checklist[openItem]}</h4>
            <p className="ws-modal-status">
              Status:{" "}
              <b>
                {openVerified
                  ? "Terverifikasi selesai ✓"
                  : openDone
                    ? "Belum terverifikasi — data inti belum penuh"
                    : "Belum selesai"}
              </b>
              {openRequired.length > 0 &&
                ` · data inti ${openFilled}/${openRequired.length} terisi`}
            </p>
            <div className="ws-wizard-head">
              <span>
                Langkah {wizardStepClamped + 1} dari {wizardTotal}
                {wizardFinal
                  ? openVerified
                    ? " · Ringkasan isian"
                    : " · Selesai & simpan"
                  : currentWizardStep
                    ? ` · ${currentWizardStep.title}`
                    : ""}
              </span>
              <div className="ws-wizard-dots" role="group" aria-label="Langkah wizard checklist">
                {[
                  ...wizardSteps.map((step) => step.title),
                  openVerified ? "Ringkasan isian" : "Selesai & simpan",
                ].map((title, i) => {
                  const locked = !canJumpToWizardStep(i);
                  return (
                    <button
                      key={`${title}-${i}`}
                      type="button"
                      className={`ws-wizard-dot${i === wizardStepClamped ? " on" : i < wizardStepClamped ? " done" : ""}${locked ? " locked" : ""}`}
                      aria-label={
                        locked
                          ? `Langkah ${i + 1}: ${title} (terkunci — isi kolom inti langkah sebelumnya dulu)`
                          : `Ke langkah ${i + 1}: ${title}`
                      }
                      aria-current={i === wizardStepClamped ? "step" : undefined}
                      disabled={saveItem.isPending || locked}
                      onClick={() => setWizardStep(i)}
                    >
                      {i < wizardStepClamped ? "✓" : i + 1}
                    </button>
                  );
                })}
              </div>
            </div>
            <div
              className="ws-wizard-bar"
              role="progressbar"
              aria-valuenow={Math.round(((wizardStepClamped + 1) / wizardTotal) * 100)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Wizard checklist langkah ${wizardStepClamped + 1} dari ${wizardTotal}`}
            >
              <i style={{ width: `${((wizardStepClamped + 1) / wizardTotal) * 100}%` }} />
            </div>
            {wizardFinal ? (
              <>
                <h5 className="ws-wizard-title">
                  {openVerified ? "Ringkasan isian checklist" : "Selesai & simpan"}
                </h5>
                {openGroup ? (
                  <>
                    <p className="ws-hint">
                      {openVerified
                        ? "Checklist ini sudah terverifikasi selesai. Ini ringkasan isianmu — klik Ubah pada kelompok yang mau diperbaiki, lalu simpan perubahannya di bawah."
                        : "Cek lagi isianmu. Klik Ubah kalau ada yang mau diperbaiki, lalu tekan tombol Simpan ceklis di bawah untuk menyimpan dan menandai checklist ini selesai."}
                    </p>
                    <div className="ws-review">
                      {reviewGroups.map((group) => (
                        <section
                          key={`${group.title}-${group.step}`}
                          className="ws-review-group"
                          aria-label={`Ringkasan isian ${group.title}`}
                        >
                          <div className="ws-review-head">
                            <h6>{group.title}</h6>
                            <button
                              type="button"
                              className="ws-review-edit"
                              aria-label={`${group.empty ? "Isi" : "Ubah"} isian ${group.title}`}
                              disabled={saveItem.isPending}
                              onClick={() => setWizardStep(group.step)}
                            >
                              {group.empty ? "Isi" : "Ubah"}
                            </button>
                          </div>
                          {group.empty ? (
                            <p className="ws-review-empty">Belum diisi</p>
                          ) : (
                            <dl className="ws-review-rows">
                              {group.rows.map(({ field, label }) => {
                                const value = (draft[field.key] ?? "").trim();
                                const wide =
                                  field.type === "textarea" ||
                                  value.length > 70 ||
                                  value.includes("\n");
                                return (
                                  <div
                                    key={field.key}
                                    className={`ws-review-row${wide ? " wide" : ""}`}
                                  >
                                    {!group.hideLabels && (
                                      <dt>
                                        {label}
                                        {field.required && (
                                          <span className="ws-req" aria-hidden="true">
                                            {" "}
                                            *
                                          </span>
                                        )}
                                      </dt>
                                    )}
                                    <dd className={value ? undefined : "empty"}>
                                      {value ? (
                                        <>
                                          {field.type === "number"
                                            ? parseNum(value).toLocaleString("id-ID")
                                            : value}
                                          {field.unit && (
                                            <span className="ws-review-unit">
                                              {" "}
                                              {field.unit}
                                            </span>
                                          )}
                                        </>
                                      ) : (
                                        "Belum diisi"
                                      )}
                                    </dd>
                                  </div>
                                );
                              })}
                            </dl>
                          )}
                        </section>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="ws-hint">
                    {openVerified
                      ? "Checklist ini sudah terverifikasi selesai dan tercatat di Akun Kasolmu. Kalau mau mengerjakan ulang, tekan Batal ceklis di bawah."
                      : "Kerjakan langkah ini di lapangan, lalu tekan tombol Simpan ceklis di bawah supaya progress belajarmu tercatat di Akun Kasol."}
                  </p>
                )}
                {openRequired.length > 0 && !openRequiredFull && (
                  <p className="ws-modal-note">
                    Kolom bertanda * adalah data inti dan wajib penuh sebelum
                    checklist ini bisa diverifikasi ({openFilled}/
                    {openRequired.length} terisi). Lengkapi dulu lewat tombol
                    Sebelumnya atau Ubah/Isi di kartu ringkasan — tombol
                    Simpan ceklis aktif sesudah data intinya penuh.
                  </p>
                )}
              </>
            ) : currentWizardStep ? (
              <>
                {wizardStepClamped === 0 && openGroup?.hint && (
                  <p className="ws-hint">{openGroup.hint}</p>
                )}
                {openGroup?.competitors && (
                  <h5 className="ws-wizard-title">{currentWizardStep.title}</h5>
                )}
                {currentMissingRequired.length > 0 && (
                  <p
                    id="ws-step-required-note"
                    className="ws-modal-note ws-step-note"
                    role="status"
                  >
                    Isi dulu kolom inti (*) yang masih kosong untuk lanjut:{" "}
                    <b>
                      {currentMissingRequired
                        .map((field) => field.label)
                        .join(", ")}
                    </b>
                    .
                    {!account &&
                      " Masuk Akun Kasol dulu supaya kolomnya bisa diisi."}
                  </p>
                )}
                <div className="ws-grid">
                  {currentWizardStep.fields.map((field) => (
                    <WsFieldInput
                      key={field.key}
                      field={field}
                      value={draft[field.key] ?? ""}
                      disabled={!account}
                      invalid={Boolean(
                        field.required && !(draft[field.key] ?? "").trim(),
                      )}
                      onChange={(value) =>
                        setDraft((prev) => ({ ...prev, [field.key]: value }))
                      }
                    />
                  ))}
                </div>
              </>
            ) : null}
            {modalError && (
              <p className="ws-status err" role="alert">{modalError}</p>
            )}
            <div className="ws-modal-foot">
              <button
                type="button"
                className="btn btn-lime ws-modal-prev-btn"
                aria-label="Sebelumnya"
                data-tooltip="Sebelumnya"
                disabled={wizardStepClamped === 0 || saveItem.isPending}
                onClick={() => setWizardStep(Math.max(0, wizardStepClamped - 1))}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M19 12H5M12 19l-7-7 7-7" />
                </svg>
              </button>
              <span className="ws-modal-foot-spacer" />
              {!wizardFinal ? (
                <button
                  type="button"
                  className="btn btn-lime"
                  disabled={saveItem.isPending || currentMissingRequired.length > 0}
                  aria-describedby={
                    currentMissingRequired.length > 0
                      ? "ws-step-required-note"
                      : undefined
                  }
                  onClick={() =>
                    setWizardStep(Math.min(wizardTotal - 1, wizardStepClamped + 1))
                  }
                >
                  {wizardStepClamped === wizardSteps.length - 1
                    ? openVerified
                      ? "Lanjut ke ringkasan →"
                      : "Lanjut ke selesai →"
                    : "Lanjut →"}
                </button>
              ) : !account ? (
                <button
                  type="button"
                  className="btn btn-lime"
                  onClick={() => go({ name: "mine" })}
                >
                  Masuk Akun Kasol untuk memverifikasi
                </button>
              ) : openDone ? (
                <div className="ws-modal-foot-actions">
                  <button
                    type="button"
                    className="btn btn-ghost"
                    aria-label="Batal ceklis — batalkan tanda selesai checklist"
                    disabled={saveItem.isPending}
                    onClick={() => saveItem.mutate({ j: openItem, done: false })}
                  >
                    Batal ceklis
                  </button>
                  {openGroup && (
                    <button
                      type="button"
                      className="btn btn-lime"
                      aria-label={
                        openVerified
                          ? "Simpan ceklis — simpan perubahan checklist"
                          : "Simpan ceklis — simpan dan verifikasi checklist"
                      }
                      disabled={saveItem.isPending || !openRequiredFull}
                      onClick={() => saveItem.mutate({ j: openItem, done: null })}
                    >
                      {saveItem.isPending ? "Menyimpan…" : "Simpan ceklis"}
                    </button>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-lime"
                  aria-label={
                    openGroup
                      ? "Simpan ceklis — simpan dan verifikasi checklist selesai"
                      : "Simpan ceklis — verifikasi checklist selesai"
                  }
                  disabled={saveItem.isPending || !openRequiredFull}
                  onClick={() => saveItem.mutate({ j: openItem, done: true })}
                >
                  {saveItem.isPending ? "Menyimpan…" : "Simpan ceklis"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


function WsFieldInput({
  field,
  value,
  disabled,
  invalid,
  onChange,
}: {
  field: WsField;
  value: string;
  disabled: boolean;
  invalid: boolean;
  onChange: (value: string) => void;
}) {
  const id = `ws-${field.key}`;
  const label = field.unit ? `${field.label} (${field.unit})` : field.label;
  const display =
    field.type === "number" && value
      ? parseNum(value).toLocaleString("id-ID")
      : value;
  return (
    <div
      className={`ws-field${field.type === "textarea" ? " wide" : ""}${invalid ? " ws-field-invalid" : ""}`}
    >
      <label htmlFor={id}>
        {label}
        {field.required && (
          <span className="ws-req" aria-hidden="true">
            {" "}
            *
          </span>
        )}
      </label>
      {field.type === "textarea" ? (
        <textarea
          id={id}
          className={`input ws-input${invalid ? " ws-input-invalid" : ""}`}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? "ws-step-required-note" : undefined}
          rows={3}
          maxLength={2000}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder={field.placeholder}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          id={id}
          className={`input ws-input${invalid ? " ws-input-invalid" : ""}`}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? "ws-step-required-note" : undefined}
          type="text"
          inputMode={field.type === "number" ? "numeric" : undefined}
          maxLength={field.type === "number" ? 15 : 200}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder={field.placeholder}
          value={display}
          disabled={disabled}
          onChange={(e) =>
            onChange(
              field.type === "number"
                ? e.target.value.replace(/\D/g, "").slice(0, 12)
                : e.target.value,
            )
          }
        />
      )}
    </div>
  );
}

/* Rekomendasi final personal di bab terakhir Snack Box: dihitung deterministik dari
   isian worksheet user sendiri (pesaing Bab 1, paket Bab 2, modal &
   HPP Bab 3, target pembeli, kapasitas) — bukan angka contoh. */
function FinalRecommendation({
  entries,
  onJumpChapter,
}: {
  entries: Record<string, string>;
  onJumpChapter: (chapter: number) => void;
}) {
  const r = buildRecommendation(entries);
  const text = (key: string) => (entries[key] ?? "").trim();
  const firstLines = (key: string, n: number) =>
    text(key)
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, n);
  const buyers = firstLines("calon_pembeli", 3);
  const contacts = firstLines("kontak_pertama", 3);
  const minOrder = parseNum(entries["min_order"]);
  const dp = parseNum(entries["dp_persen"]);
  const hasCore = r.competitors.length > 0 || r.standarHarga > 0 || r.hpp > 0;

  const paketAndalan = (() => {
    if (!r.standarHarga) return "Isi harga Paket Standar di Bab 2 dulu supaya paket andalan bisa ditentukan.";
    const isi = text("paket_standar_isi");
    const base = `Paket Standar${isi ? ` (${isi})` : ""} di ${rupiah(r.standarHarga)}/box`;
    if (r.marginPct !== null && r.marginPct < 25) {
      return `${base} marginnya hanya ${r.marginPct}% — terlalu tipis untuk diandalkan. Naikkan harga, ubah isi, atau tekan HPP (Bab 3) sebelum mendorong volume.`;
    }
    if (r.priceVsMedianPct !== null && r.priceVsMedianPct > 15) {
      return `${base} berada ${r.priceVsMedianPct}% di atas harga tengah pesaing. Jadikan Paket Hemat pintu masuk, dan jual Standar lewat keunggulanmu${text("celah_pasar") ? `: ${text("celah_pasar")}` : " (isi lebih / antar lebih pagi / min. order lebih kecil)"}.`;
    }
    if (r.priceVsMedianPct !== null && r.priceVsMedianPct < -15 && r.marginPct !== null && r.marginPct >= 30) {
      return `${base} lebih murah dari pasar dengan margin ${r.marginPct}% yang tetap sehat — pakai sebagai keunggulan penetrasi, atau naikkan sedikit untuk ruang promo ongkir.`;
    }
    return `${base} jadi andalan${r.marginPct !== null ? ` dengan margin ${r.marginPct}%` : ""}${r.priceVsMedianPct !== null ? " dan posisi harga yang masuk akal dibanding pesaing" : ""}. Dorong paket ini di katalog dan penawaran pertama.`;
  })();

  const langkah: string[] = [
    r.competitors.length >= 5
      ? `Minggu 1 — Kunci menu & resep gram; patokan pasarmu ${rupiah(r.competitorMin)}–${rupiah(r.competitorMax)}/box dari ${r.competitors.length} pesaing yang kamu catat.`
      : "Minggu 1 — Lengkapi daftar 5 pesaing di Bab 1 dan kunci menu 4–6 item, lalu uji produksi 50 box.",
    buyers.length
      ? `Minggu 2 — Antar tester ke calon terdekatmu: ${buyers.join("; ")}. Tawarkan Paket Standar${r.standarHarga ? ` ${rupiah(r.standarHarga)}/box` : ""}${minOrder ? `, min. ${minOrder} box` : ""}${dp ? `, DP ${dp}%` : ""}.`
      : "Minggu 2 — Petakan 10 calon pembeli radius 5 km (Bab 1), antar tester ke 3–4 yang paling potensial, catat tindak lanjutnya.",
    r.boxesPerDayNeeded !== null
      ? `Minggu 3 — Kejar pesanan pertama menuju target ±${r.boxesPerDayNeeded} box/hari produksi${r.kapasitasHarian ? ` (kapasitas jujurmu ${r.kapasitasHarian} box/hari)` : ""}; rekap kas dan bandingkan HPP rencana vs nyata.`
      : "Minggu 3 — Jalankan pesanan pertama dengan SOP Bab 5–6, foto hasil, minta testimoni, dan rekap kas.",
    contacts.length
      ? `Minggu 4 — Tindak lanjuti kontak pertamamu (${contacts.join("; ")}) dan ingatkan pelanggan acara rutin menjelang jadwalnya; review KPI lalu tetapkan target bulan kedua.`
      : "Minggu 4 — Tindak lanjuti semua penerima tester, ingatkan pelanggan rutin, review KPI mingguan, dan tetapkan target bulan kedua.",
  ];

  return (
    <section className="reco" aria-label="Rekomendasi final personal">
      <span className="eyebrow">Rekomendasi final personalmu</span>
      <h4>Rencana implementasi dari datamu sendiri</h4>
      <p className="reco-sub">
        Dihitung dari isian worksheet-mu di bab-bab sebelumnya — bukan angka contoh. Makin lengkap
        datanya, makin tajam rekomendasinya. Simpan dulu isian tiap bab supaya tidak hilang.
      </p>
      <div
        className="bar"
        role="progressbar"
        aria-valuenow={r.filledPct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`Data worksheet terisi ${r.filledPct} persen`}
      >
        <i style={{ width: `${r.filledPct}%` }} />
      </div>
      <div className="mock-row" style={{ color: "var(--muted)" }}>
        <span>Data terisi</span>
        <span>
          {r.filledCount}/{r.totalCount} kolom · {r.filledPct}%
        </span>
      </div>
      {r.incompleteChapters.length > 0 && (
        <p className="reco-gaps">
          Kolom inti belum lengkap di:{" "}
          {r.incompleteChapters.map((bab) => (
            <button
              key={bab}
              type="button"
              className="reco-jump"
              onClick={() => onJumpChapter(bab - 1)}
            >
              Bab {bab}
            </button>
          ))}
        </p>
      )}
      {!hasCore ? (
        <p className="lesson-note">
          Rekomendasi belum bisa dihitung: isi dulu daftar pesaing di Bab 1, paket &amp;
          harga di Bab 2, dan HPP di Bab 3. Begitu tiga itu terisi, posisi harga, paket
          andalan, modal, dan target box/hari versimu muncul di sini.
        </p>
      ) : (
        <>
          <div className="reco-rows">
            <div className="reco-row">
              <span>Posisi harga vs pesaing</span>
              <b>
                {r.competitorMedian > 0
                  ? `Pasar ${rupiah(r.competitorMin)}–${rupiah(r.competitorMax)}, tengah ${rupiah(r.competitorMedian)}/box`
                  : "Belum ada harga pesaing (Bab 1)"}
                {r.priceVsMedianPct !== null &&
                  ` · Standarmu ${r.priceVsMedianPct > 0 ? "+" : ""}${r.priceVsMedianPct}% dari tengah pasar`}
              </b>
            </div>
            <div className="reco-row">
              <span>Paket andalan</span>
              <b>{paketAndalan}</b>
            </div>
            <div className="reco-row">
              <span>Modal realistis versimu</span>
              <b>
                {r.totalModal > 0
                  ? `${rupiah(r.totalModal)} (alat + kemasan awal + bahan uji + cadangan)`
                  : "Belum diisi di Bab 3"}
                {parseNum(entries["batas_modal_uji"]) > 0 &&
                  ` · batas modal uji ${rupiah(parseNum(entries["batas_modal_uji"]))}`}
              </b>
            </div>
            <div className="reco-row">
              <span>HPP &amp; margin Standar</span>
              <b>
                {r.hpp > 0
                  ? `HPP ${rupiah(r.hpp)}/box${r.marginPct !== null ? ` · sisa ${rupiah(r.marginPerBox)}/box (${r.marginPct}%)` : ""}`
                  : "Belum diisi di Bab 3"}
              </b>
            </div>
            <div className="reco-row">
              <span>Target box/hari</span>
              <b>
                {r.boxesPerDayNeeded !== null
                  ? `±${r.boxesPerDayNeeded} box/hari produksi untuk biaya tetap + target penghasilanmu`
                  : "Isi biaya tetap, target penghasilan, dan HPP di Bab 3"}
                {r.kapasitasHarian > 0 &&
                  (r.boxesPerDayNeeded !== null && r.boxesPerDayNeeded > r.kapasitasHarian
                    ? ` · di atas kapasitas jujurmu ${r.kapasitasHarian} box/hari — perlu helper, hari produksi lebih banyak, atau harga lebih tinggi`
                    : ` · kapasitas jujurmu ${r.kapasitasHarian} box/hari`)}
              </b>
            </div>
            <div className="reco-row">
              <span>Target pembeli terdekat</span>
              <b>
                {buyers.length
                  ? buyers.join(" · ")
                  : "Belum dipetakan di Bab 1"}
              </b>
            </div>
            <div className="reco-row">
              <span>Aturan ordermu</span>
              <b>
                {[
                  minOrder ? `Min. ${minOrder} box` : null,
                  dp ? `DP ${dp}%` : null,
                  text("aturan_ongkir") || null,
                ]
                  .filter(Boolean)
                  .join(" · ") || "Belum ditetapkan di Bab 2"}
              </b>
            </div>
            {text("celah_pasar") && (
              <div className="reco-row">
                <span>Celah pasar yang kamu ambil</span>
                <b>{text("celah_pasar")}</b>
              </div>
            )}
          </div>
          <h5 className="reco-steps-title">Langkah 30 hari versimu</h5>
          <ol className="reco-steps">
            {langkah.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p className="reco-note">
            Rekomendasi ini alat bantu keputusan dari data yang kamu masukkan — sesuaikan
            lagi dengan harga bahan dan tanggapan pembeli nyata di lapangan.
          </p>
        </>
      )}
    </section>
  );
}

function Slider({
  id,
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (n: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const effectiveMax = Math.max(max, value);
  const pct =
    effectiveMax > min
      ? Math.min(100, Math.max(0, ((value - min) / (effectiveMax - min)) * 100))
      : 0;
  const clampSnap = (next: number) => {
    const snapped = Math.round((next - min) / step) * step + min;
    return Math.min(effectiveMax, Math.max(min, snapped));
  };
  const setFromClientX = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    onChange(clampSnap(min + ratio * (effectiveMax - min)));
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.focus();
    setFromClientX(event.clientX);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (draggingRef.current) setFromClientX(event.clientX);
  };
  const stopDragging = (event: ReactPointerEvent<HTMLDivElement>) => {
    draggingRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") next = value + step;
    else if (event.key === "ArrowLeft" || event.key === "ArrowDown") next = value - step;
    else if (event.key === "PageUp") next = value + step * 10;
    else if (event.key === "PageDown") next = value - step * 10;
    else if (event.key === "Home") next = min;
    else if (event.key === "End") next = effectiveMax;
    if (next !== null) {
      event.preventDefault();
      onChange(clampSnap(next));
    }
  };
  return (
    <div className="field">
      <div className="field-label-row">
        <span id={`${id}-label`}>{label}</span>
        <span className="slider-value" aria-hidden="true">
          {rupiah(value)}
        </span>
      </div>
      <div
        ref={trackRef}
        id={id}
        className="custom-slider"
        role="slider"
        tabIndex={0}
        aria-labelledby={`${id}-label`}
        aria-valuemin={min}
        aria-valuemax={effectiveMax}
        aria-valuenow={value}
        aria-valuetext={`${label}: ${rupiah(value)}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={stopDragging}
        onPointerCancel={stopDragging}
        onKeyDown={onKeyDown}
      >
        <span className="custom-slider-track" aria-hidden="true">
          <span className="custom-slider-fill" style={{ width: `${pct}%` }} />
        </span>
        <span
          className="custom-slider-thumb"
          style={{ left: `${pct}%` }}
          aria-hidden="true"
        />
      </div>
    </div>
  );
}

/* Kalkulator HPP sebagai modal di atas halaman mana pun (bukan
   halaman terpisah). Komponen selalu terpasang di App; saat tertutup
   hanya tampilannya yang hilang, state preset + angka custom user
   tetap tersimpan untuk pembukaan berikutnya. Dibuka dari detail
   blueprint (presetSlug) presetnya mengikuti blueprint itu; dibuka
   dari nav/CTA tanpa preset, angka terakhir user dipertahankan. */
function CalculatorModal({
  open,
  presetSlug,
  onClose,
  go,
}: {
  open: boolean;
  presetSlug?: string;
  onClose: () => void;
  go: (v: View) => void;
}) {
  const [slug, setSlug] = useState<string>((BLUEPRINTS[0] as Blueprint).slug);
  const [vals, setVals] = useState({ ...(BLUEPRINTS[0] as Blueprint).calc });
  const b = bySlug(slug);
  const applyPreset = (s: string) => {
    setSlug(s);
    setVals({ ...bySlug(s).calc });
  };
  useEffect(() => {
    if (open && presetSlug && presetSlug !== slug) applyPreset(presetSlug);
    // Hanya saat modal dibuka / preset pemanggil berubah; ganti preset
    // manual di dalam modal tidak boleh ditimpa efek ini.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, presetSlug]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);
  const set = (k: keyof typeof vals) => (n: number) => setVals((v) => ({ ...v, [k]: n }));
  const tetapHari = Math.round(vals.tetapBulan / 30);
  const hpp = vals.bahan + vals.kemasan + vals.lain;
  const untung = vals.harga - hpp;
  const marginPct = vals.harga > 0 ? Math.round((untung / vals.harga) * 100) : 0;
  const bepHari = untung > 0 ? Math.ceil(tetapHari / untung) : 0;
  const labaBulan = untung * vals.targetHari * 30 - vals.tetapBulan;
  const balik = labaBulan > 0 ? vals.modal / labaBulan : 0;
  if (!open) return null;
  return (
    <div className="calc-modal-backdrop pb-safe" onClick={onClose}>
      <div
        className="calc-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Kalkulator Untung — hitung HPP, margin, dan titik impas"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ws-modal-head">
          <span className="eyebrow">Gratis · Tanpa login</span>
          <button
            type="button"
            className="ws-modal-close tooltip-below"
            aria-label="Tutup kalkulator"
            data-tooltip="Tutup"
            autoFocus
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <h3 className="sec" style={{ fontSize: "clamp(26px,3.6vw,38px)" }}>
          Kalkulator Untung
        </h3>
        <p className="lead">
          Geser angkanya sesuai harga bahan di daerahmu. Keluar HPP, margin, dan titik impas —
          sebelum kamu keluar modal sepeser pun.
        </p>
      <div className="calc">
        <div className="panel">
          <span id="preset-label" className="field-label">
            Contoh dari blueprint
          </span>
          <CustomSelect
            id="preset"
            labelId="preset-label"
            value={slug}
            options={BLUEPRINTS.map((x) => ({ value: x.slug, label: x.title }))}
            onChange={applyPreset}
          />
          <Slider id="i-bahan" label={`Biaya bahan per ${vals.satuan}`} value={vals.bahan} min={0} max={30000} step={250} onChange={set("bahan")} />
          <Slider id="i-kemasan" label={`Kemasan per ${vals.satuan}`} value={vals.kemasan} min={0} max={5000} step={100} onChange={set("kemasan")} />
          <Slider id="i-ops" label={`Operasional per ${vals.satuan}`} value={vals.lain} min={0} max={6000} step={100} onChange={set("lain")} />
          <Slider id="i-jual" label={`Harga jual per ${vals.satuan}`} value={vals.harga} min={0} max={60000} step={500} onChange={set("harga")} />
          <Slider
            id="i-tetap"
            label="Biaya tetap per hari (sewa, listrik, dll)"
            value={tetapHari}
            min={0}
            max={500000}
            step={5000}
            onChange={(n) => setVals((v) => ({ ...v, tetapBulan: n * 30 }))}
          />
          <div className="custom-number-grid">
            <CustomNumberField
              id="i-target"
              label={`Target jual / hari (${vals.satuan})`}
              value={vals.targetHari}
              step={1}
              onChange={set("targetHari")}
            />
            <CustomNumberField
              id="i-modal"
              label="Modal awal (Rp)"
              value={vals.modal}
              step={100000}
              onChange={set("modal")}
            />
          </div>
        </div>
        <div>
          <div className="result">
            <div className="row">
              <span>HPP per {vals.satuan}</span>
              <b>{rupiah(hpp)}</b>
            </div>
            <div className="row">
              <span>Untung per {vals.satuan}</span>
              <b>
                {untung < 0 ? "−" : ""}
                {rupiah(Math.abs(untung))}
              </b>
            </div>
            <div className="row big">
              <span>Margin</span>
              <b>{marginPct}%</b>
            </div>
            <div className="row">
              <span>Titik impas (BEP)</span>
              <b>{untung > 0 ? `${bepHari.toLocaleString("id-ID")} ${vals.satuan}/hari` : "Tidak impas"}</b>
            </div>
            <div className="row">
              <span>Estimasi laba / bulan</span>
              <b>
                {labaBulan < 0 ? "−" : ""}
                {rupiah(Math.abs(labaBulan))}
              </b>
            </div>
            <div className="row">
              <span>Perkiraan balik modal</span>
              <b>{balik > 0 ? `±${balik.toFixed(1).replace(".", ",")} bulan` : "Belum balik"}</b>
            </div>
          </div>
          {untung <= 0 && (
            <p className="alert" role="alert" style={{ marginTop: 14 }}>
              Harga jual belum menutup HPP — naikkan harga jual atau tekan biaya bahan/kemasan.
            </p>
          )}
          <div className="upsell soft">
            <div className="grow">
              <b>Angkanya masuk?</b>
              <span>
                Blueprint {b.title} membedah hitungan ini sampai ke supplier dan SOP-nya.
              </span>
            </div>
            <button
              type="button"
              className="btn btn-deep btn-sm"
              onClick={() => {
                onClose();
                go({ name: "detail", slug: b.slug });
              }}
            >
              Lihat blueprint →
            </button>
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}

/* Upload bukti bayar custom (keputusan pemilik 2026-12-11: file upload
   bawaan browser tidak dipakai apa adanya) — area dropzone + tombol
   pilih file sendiri, preview gambar, ganti/hapus; input file asli
   disembunyikan dan hanya dipicu komponen ini. Gambar JPG/PNG/WebP
   maks 5 MB, sama dengan batas server. */
const PROOF_MAX_BYTES = 5 * 1024 * 1024;
const PROOF_TYPES = ["image/jpeg", "image/png", "image/webp"];

function proofSizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

function ProofUpload({
  id,
  file,
  onChange,
  existing,
  compact = false,
}: {
  id: string;
  file: File | null;
  onChange: (file: File | null) => void;
  /* Bukti yang sudah tersimpan di server (Blueprint Saya). */
  existing?: Order["proof"];
  compact?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState("");
  useEffect(() => {
    if (!file) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const pick = (candidate: File | undefined) => {
    if (!candidate) return;
    if (!PROOF_TYPES.includes(candidate.type)) {
      setError("Bukti bayar harus gambar JPG, PNG, atau WebP — screenshot struknya ya.");
      return;
    }
    if (candidate.size > PROOF_MAX_BYTES) {
      setError(
        `File-nya ${proofSizeLabel(candidate.size)}, maks 5 MB. Kecilkan dulu gambarnya ya.`,
      );
      return;
    }
    setError("");
    onChange(candidate);
  };
  const onDrop = (e: ReactDragEvent) => {
    e.preventDefault();
    setDragging(false);
    pick(e.dataTransfer.files?.[0]);
  };
  const shown = file
    ? { name: file.name, meta: `${proofSizeLabel(file.size)} · siap diupload`, url: preview, saved: false }
    : existing
      ? {
          name: existing.fileName,
          meta: `sudah terupload ✓ · ${new Date(existing.uploadedAt).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}`,
          url: existing.url,
          saved: true,
        }
      : null;
  return (
    <div className={`proof-upload${compact ? " compact" : ""}`}>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="proof-input"
        aria-label="Pilih file bukti bayar"
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {shown ? (
        <div className="proof-file">
          {shown.url ? (
            <img
              className="proof-thumb"
              src={shown.url}
              alt="Preview bukti bayar"
              draggable={false}
            />
          ) : null}
          <span className="proof-meta">
            <b>{shown.name}</b>
            <span>{shown.meta}</span>
          </span>
          <span className="proof-actions">
            <button
              type="button"
              className="pay-copy"
              onClick={() => inputRef.current?.click()}
            >
              Ganti
            </button>
            {file && (
              <button
                type="button"
                className="pay-copy"
                onClick={() => {
                  setError("");
                  onChange(null);
                }}
              >
                Hapus
              </button>
            )}
          </span>
        </div>
      ) : (
        <button
          type="button"
          className={`proof-drop${dragging ? " dragging" : ""}`}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          aria-describedby={`${id}-hint`}
        >
          <span className="proof-drop-icon" aria-hidden="true">
            ↑
          </span>
          <b>Upload bukti bayar</b>
          <span id={`${id}-hint`}>
            Ketuk untuk pilih screenshot struk, atau seret gambarnya ke sini · JPG/PNG/WebP
            maks 5 MB
          </span>
        </button>
      )}
      {error && (
        <p className="alert" role="alert" style={{ marginTop: 10 }}>
          {error}
        </p>
      )}
    </div>
  );
}

async function proofPayload(file: File) {
  const buffer = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < buffer.length; i += chunk) {
    binary += String.fromCharCode(...buffer.subarray(i, i + chunk));
  }
  return {
    fileName: file.name,
    contentType: file.type as "image/jpeg" | "image/png" | "image/webp",
    dataBase64: btoa(binary),
  };
}

function Checkout({
  b,
  pkg,
  onPkgChange,
  go,
  account,
  token,
  onAuth,
}: {
  b: Blueprint;
  pkg: PackageId;
  onPkgChange: (pkg: PackageId) => void;
  go: (v: View) => void;
  account: Account | null;
  token: string;
  onAuth: (token: string) => void;
}) {
  const queryClient = useQueryClient();
  const [payment, setPayment] = useState<"qris" | "transfer_bank">("qris");
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [referral, setReferral] = useState("");
  const [note, setNote] = useState("");
  /* Kode promo: preview diskon HANYA dari respons server Control
     (validatePromo -> Edge Function validate_promo), tidak pernah
     dihitung browser. Preview terikat paket yang dicek — ganti paket
     atau ubah kodenya membatalkan preview, wajib cek ulang. */
  const [promoInput, setPromoInput] = useState("");
  const [promoApplied, setPromoApplied] = useState<
    (ApiResponse<typeof api, "validatePromo"> & { pkg: PackageId }) | null
  >(null);
  const [promoError, setPromoError] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [doneOrderRef, setDoneOrderRef] = useState("");
  const [doneStatus, setDoneStatus] = useState<Order["status"] | "">("");
  const [doneAmount, setDoneAmount] = useState<number | null>(null);
  const [doneAmountBefore, setDoneAmountBefore] = useState<number | null>(null);
  const [donePromoCode, setDonePromoCode] = useState("");
  const [donePromoDiscount, setDonePromoDiscount] = useState(0);
  const [doneProofError, setDoneProofError] = useState("");
  const [copied, setCopied] = useState("");
  /* QRIS + rekening dibaca dari data pembayaran Control yang sudah ada
     (tabel settings Supabase: qris_url + bank_info, lewat aksi
     getPaymentMethods), bukan hardcode website. Metode yang belum
     terisi tampil belum tersedia dan tidak bisa dipilih. */
  const paymentMethods = useQuery({
    queryKey: ["payment-methods"],
    queryFn: () => api.getPaymentMethods({}),
    staleTime: 60_000,
  });
  const payCfg = paymentMethods.data;
  const { catalog, entry, priceFor } = useCatalogEntry(b.slug);
  const selectedPrice = priceFor(pkg);
  const canCheckout = selectedPrice !== null;
  const qrisAvailable = payCfg?.qris.available ?? false;
  const transferAvailable = payCfg?.bankTransfer.available ?? false;
  const anyPaymentAvailable = qrisAvailable || transferAvailable;
  const selectedAvailable = payment === "qris" ? qrisAvailable : transferAvailable;
  useEffect(() => {
    if (!payCfg) return;
    if (payment === "qris" && !qrisAvailable && transferAvailable) setPayment("transfer_bank");
    if (payment === "transfer_bank" && !transferAvailable && qrisAvailable) setPayment("qris");
  }, [payCfg, payment, qrisAvailable, transferAvailable]);
  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      window.setTimeout(() => setCopied((c) => (c === key ? "" : c)), 2000);
    } catch {
      setCopied("");
    }
  };
  /* Preview promo hanya berlaku untuk paket yang dicek; ganti paket
     membatalkannya (kode tetap terisi, tinggal tekan Pakai lagi). */
  useEffect(() => {
    if (promoApplied && promoApplied.pkg !== pkg) {
      setPromoApplied(null);
      setPromoError("");
    }
  }, [pkg, promoApplied]);
  const applyPromo = useMutation({
    mutationFn: async (code: string) =>
      api.validatePromo({
        sessionToken: token,
        blueprintSlug: b.slug,
        package: pkg,
        promoCode: code,
      }),
    onSuccess: (result) => {
      setPromoApplied({ ...result, pkg });
      setPromoInput(result.promoCode);
      setPromoError("");
    },
    /* Pesan dari server sudah generik untuk kode yang tidak bisa
       dipakai — alasannya tidak dibocorkan ke pembeli. */
    onError: (e) => {
      setPromoApplied(null);
      setPromoError(
        e instanceof Error
          ? e.message
          : "Kode promo tidak bisa dipakai untuk pesanan ini. Periksa lagi kodenya, atau lanjut tanpa kode promo ya.",
      );
    },
  });
  const submitPromo = () => {
    const code = promoInput.trim().toUpperCase();
    if (!code || applyPromo.isPending) return;
    setPromoError("");
    applyPromo.mutate(code);
  };
  const create = useMutation({
    mutationFn: async () =>
      api.createOrder({
        sessionToken: token,
        blueprintSlug: b.slug,
        package: pkg,
        paymentMethod: payment,
        referralCode: referral.trim(),
        note: note.trim(),
        promoCode: promoApplied?.promoCode ?? "",
        proof: proofFile ? await proofPayload(proofFile) : null,
      }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["state"] });
      setDoneOrderRef(result.orderRef);
      setDoneStatus(result.status);
      setDoneAmount(result.amount);
      setDoneAmountBefore(result.amountBeforeDiscount);
      setDonePromoCode(result.promoCode);
      setDonePromoDiscount(result.promoDiscount);
      setDoneProofError(result.proofError ?? "");
      setDone(true);
    },
    onError: (e) => {
      const message = e instanceof Error ? e.message : "Pengajuan gagal. Coba lagi.";
      setError(message);
      /* Kode promo yang ternyata sudah tidak bisa dipakai saat create
         (mis. kuota habis di antara preview dan checkout) membatalkan
         preview-nya: pembeli bisa cek ulang atau lanjut tanpa promo,
         pesanan harga penuh tidak dibuat diam-diam. */
      if (message.startsWith("Kode promo tidak bisa dipakai")) {
        setPromoApplied(null);
        setPromoError(message);
      }
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!account) return setError("Masuk dengan Akun Kasol dulu ya.");
    /* Kode terisi tapi belum dicek tidak boleh diam-diam diabaikan:
       pembeli mengira dapat diskon padahal tidak. */
    if (promoInput.trim() && !promoApplied) {
      setPromoError(
        "Kode promo belum dipakai — tekan Pakai untuk mengeceknya, atau kosongkan kolomnya kalau lanjut tanpa promo.",
      );
      return;
    }
    setError("");
    create.mutate();
  };

  if (done) {
    return (
      <div className="section" style={{ maxWidth: 640, margin: "0 auto", textAlign: "center" }}>
        <span
          style={{
            margin: "0 auto",
            display: "grid",
            placeItems: "center",
            width: 56,
            height: 56,
            borderRadius: "50%",
            background: "var(--lime)",
            color: "var(--lime-ink)",
            fontSize: 26,
            fontWeight: 800,
          }}
        >
          ✓
        </span>
        <h3 className="sec" style={{ marginTop: 16 }}>
          Pesanan tercatat di Control
        </h3>
        <p className="lead" style={{ margin: "0 auto" }}>
          {b.title} · {packageName(pkg)}
          {doneOrderRef ? (
            <>
              {" "}· kode pesanan <b style={{ color: "var(--ink)" }}>{doneOrderRef}</b>
            </>
          ) : null}
          .{" "}
          {donePromoDiscount > 0 && doneAmountBefore !== null ? (
            <>
              {" "}· harga sebelum diskon{" "}
              <b style={{ color: "var(--ink)" }}>{rupiah(doneAmountBefore)}</b> · potongan
              promo{donePromoCode ? ` ${donePromoCode}` : ""}{" "}
              <b className="promo-discount-text">−{rupiah(donePromoDiscount)}</b>
            </>
          ) : null}
          {doneAmount !== null ? <> · total <b style={{ color: "var(--ink)" }}>{rupiah(doneAmount)}</b></> : null}
          {doneStatus ? <> · status <b style={{ color: "var(--ink)" }}>{statusLabel(doneStatus)}</b></> : null}
          .{" "}
          {doneProofError
            ? `Pesananmu sudah tercatat, tapi bukti bayarnya gagal diupload (${doneProofError}) Upload susulan dari Blueprint Saya ya.`
            : proofFile
              ? `Bukti bayar ${payment === "qris" ? "QRIS" : "transfer"}-mu sudah terkirim — admin tinggal memverifikasinya di Control.`
              : `Bayar ${payment === "qris" ? "QRIS" : "transfer bank"} sesuai total di atas, lalu upload bukti bayarnya dari Blueprint Saya.`}{" "}
          Sesudah admin mengubah statusnya jadi terverifikasi di Control, bab berbayarnya
          terbuka berurutan di Blueprint Saya sesudah checklist tiap bab penuh terverifikasi.
        </p>
        <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap", marginTop: 24 }}>
          <button type="button" className="btn btn-deep" onClick={() => go({ name: "mine" })}>
            Ke Blueprint Saya
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => go({ name: "learn", slug: b.slug })}>
            Preview gratis bab 1–2
          </button>
        </div>
      </div>
    );
  }

  const isi =
    pkg === "blueprint"
      ? `${chapterCountFor(b)} bab + checklist + template`
      : pkg === "blueprint_app"
        ? `${chapterCountFor(b)} bab + aplikasi ${b.appName} + template`
        : `${chapterCountFor(b)} bab + aplikasi ${b.appName} + semua template`;

  if (!account) {
    return (
      <div className="section">
        <button type="button" className="back-link" onClick={() => go({ name: "detail", slug: b.slug })}>
          ← {b.title}
        </button>
        <div style={{ marginTop: 8 }}>
          <span className="eyebrow">Checkout · Akun Kasol</span>
        </div>
        <h3 className="sec" style={{ fontSize: "clamp(26px,3.6vw,38px)" }}>
          Masuk dulu, blueprintnya nempel ke akunmu
        </h3>
        <p className="lead" style={{ marginBottom: 26 }}>
          Pembelian {b.title} paket {selectedPackageLabel(pkg, b)} dicatat atas Akun
          Kasolmu di Control, jadi akses belajar terbuka untuk akun yang sama di semua
          perangkat sesudah terverifikasi.
        </p>
        <div className="cols" style={{ marginTop: 0 }}>
          <KasolLogin onAuth={onAuth} />
          <div className="panel">
            <h4>Ringkasan pesanan</h4>
            <p className="sub">{b.title}</p>
            <div className="summary-row">
              <span>Paket</span>
              <b>{selectedPackageLabel(pkg, b)}</b>
            </div>
            <div className="summary-row">
              <span>Isi</span>
              <b>{isi}</b>
            </div>
            <div className="summary-row">
              <span>Harga</span>
              <b className={selectedPrice !== null ? "summary-price" : undefined}>
                {catalogPriceLabel(catalog, entry, selectedPrice)}
              </b>
            </div>
            <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.65, margin: "12px 0 0" }}>
              Sesudah masuk, kamu langsung lanjut memilih paket dan metode pembayaran di
              halaman ini.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="section">
      <button type="button" className="back-link" onClick={() => go({ name: "detail", slug: b.slug })}>
        ← {b.title}
      </button>
      <div style={{ marginTop: 8 }}>
        <span className="eyebrow">Checkout</span>
      </div>
      <h3 className="sec" style={{ fontSize: "clamp(26px,3.6vw,38px)" }}>
        Selesaikan pembelian
      </h3>
      <div className="flow">
        <span className="fstep on">
          <span className="fdot">1</span>Akun Kasol
        </span>
        <span className="fline" />
        <span className="fstep on">
          <span className="fdot">2</span>Pilih paket
        </span>
        <span className="fline" />
        <span className="fstep">
          <span className="fdot">3</span>Bayar &amp; upload bukti
        </span>
        <span className="fline" />
        <span className="fstep">
          <span className="fdot">4</span>Verifikasi admin
        </span>
      </div>
      <form onSubmit={submit} className="cols" noValidate>
        <div style={{ display: "grid", gap: 18 }}>
          <div className="panel">
            <h4>Akun Kasol terhubung</h4>
            <p className="sub" style={{ marginBottom: 0 }}>
              Pembelian ini dicatat atas <b style={{ color: "var(--ink)" }}>{account.name}</b>{" "}
              · WA {account.whatsappMasked} di Control. Akses belajar terbuka untuk akun
              ini sesudah admin memverifikasi pembayaran di Control.
            </p>
          </div>
          <div className="panel">
            <h4>Pilih paket</h4>
            <p className="sub">
              {pkg === "blueprint"
                ? "Paket ini tanpa lisensi aplikasi; kamu bisa naik paket sebelum bayar."
                : `Bundle aplikasi mengikuti jenis ide: ${b.title} → ${b.appName}.`}
            </p>
            {PACKAGES.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`pay-opt${pkg === p.id ? " on" : ""}`}
                aria-pressed={pkg === p.id}
                disabled={priceFor(p.id) === null && !catalog.isPending}
                onClick={() => onPkgChange(p.id)}
              >
                {p.name}
                {pkg === p.id && <em className="pay-badge">✓ Terpilih</em>}
                <small>{packageDesc(p.id, b)}</small>
                <small className={priceFor(p.id) !== null ? "pay-price" : undefined}>
                  <b>{catalogPriceLabel(catalog, entry, priceFor(p.id))}</b>
                </small>
              </button>
            ))}
            {!catalog.isPending && !canCheckout && (
              <p className="alert" role="alert" style={{ marginTop: 12 }}>
                {!catalog.data?.reachable
                  ? "Katalog Control lagi nggak bisa dibaca, jadi harga belum bisa dipastikan. Coba lagi sebentar ya."
                  : !entry || entry.status !== "tampil"
                    ? "Blueprint ini belum ditampilkan untuk dijual di Katalog Control, jadi checkout belum dibuka."
                    : "Harga paket terpilih belum diisi admin di Katalog Control. Pilih paket lain yang harganya sudah terisi, atau coba lagi nanti."}
              </p>
            )}
          </div>
          <div className="panel">
            <h4>Kode promo</h4>
            <p className="sub">
              Punya kode promo? Masukkan di sini — potongannya dicek langsung ke
              server Control untuk paket terpilih, ringkasan pesanan langsung
              menyesuaikan.
            </p>
            <label className="field-label" htmlFor="kode-promo">
              Kode promo (opsional)
            </label>
            <div className="promo-row">
              <input
                id="kode-promo"
                className="input promo-input"
                value={promoInput}
                onChange={(e) => {
                  const value = e.target.value.toUpperCase();
                  setPromoInput(value);
                  setPromoError("");
                  if (promoApplied && value.trim() !== promoApplied.promoCode) {
                    setPromoApplied(null);
                  }
                }}
                onKeyDown={(e) => {
                  /* Enter di kolom promo = Pakai, bukan membuat pesanan. */
                  if (e.key === "Enter") {
                    e.preventDefault();
                    submitPromo();
                  }
                }}
                name="promo" maxLength={32}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="Mis. HEMAT50"
                aria-describedby={promoError ? "kode-promo-error" : undefined}
                aria-invalid={promoError ? true : undefined}
              />
              <button
                type="button"
                className="btn btn-deep promo-apply"
                disabled={
                  !promoInput.trim() ||
                  applyPromo.isPending ||
                  !canCheckout ||
                  (promoApplied !== null &&
                    promoInput.trim() === promoApplied.promoCode)
                }
                onClick={submitPromo}
              >
                {applyPromo.isPending ? "Mengecek…" : "Pakai"}
              </button>
            </div>
            {promoApplied ? (
              <p className="promo-applied" role="status">
                <span>
                  Promo <b>{promoApplied.promoCode}</b> terpakai ✓ — potongan{" "}
                  <b className="promo-discount-text">
                    −{rupiah(promoApplied.discountAmount)}
                  </b>{" "}
                  dari {rupiah(promoApplied.originalAmount)}, total bayar{" "}
                  <b>{rupiah(promoApplied.finalAmount)}</b>.
                </span>
                <button
                  type="button"
                  className="pay-copy promo-remove"
                  onClick={() => {
                    setPromoApplied(null);
                    setPromoInput("");
                    setPromoError("");
                  }}
                >
                  Hapus promo
                </button>
              </p>
            ) : promoError ? (
              <p className="alert" role="alert" id="kode-promo-error" style={{ marginTop: 4 }}>
                {promoError}
              </p>
            ) : (
              <p className="proof-note">
                Kosongkan saja kalau tidak punya kode promo — harga paket tetap
                seperti di ringkasan.
              </p>
            )}
          </div>
          <div className="panel">
            <h4>Metode pembayaran</h4>
            <p className="sub">
              Manual dulu: bayar ke QRIS/rekening di bawah ini, upload bukti bayarnya di
              sini, admin verifikasi, blueprint langsung terbuka.
            </p>
            {paymentMethods.isPending ? (
              <p className="sub" aria-live="polite">
                Memuat data pembayaran dari Control…
              </p>
            ) : !payCfg?.reachable ? (
              <p className="alert" role="alert">
                Data pembayaran dari Control lagi nggak bisa dibaca.{" "}
                <button
                  type="button"
                  className="pay-retry"
                  onClick={() => paymentMethods.refetch()}
                >
                  Coba lagi
                </button>
              </p>
            ) : !anyPaymentAvailable ? (
              <p className="alert" role="alert">
                Pembayaran belum tersedia — QRIS dan data rekening belum diisi admin di
                Control, jadi pesanan belum bisa dibuat. Coba lagi nanti ya.
              </p>
            ) : null}
            <div className="pay-tabs" role="tablist" aria-label="Metode pembayaran">
              <button
                type="button"
                role="tab"
                id="pay-tab-qris"
                aria-selected={payment === "qris"}
                aria-controls="pay-panel"
                className={`pay-tab${payment === "qris" ? " on" : ""}`}
                disabled={!qrisAvailable}
                onClick={() => setPayment("qris")}
              >
                QRIS{!qrisAvailable && payCfg?.reachable ? " · belum tersedia" : ""}
              </button>
              <button
                type="button"
                role="tab"
                id="pay-tab-transfer"
                aria-selected={payment === "transfer_bank"}
                aria-controls="pay-panel"
                className={`pay-tab${payment === "transfer_bank" ? " on" : ""}`}
                disabled={!transferAvailable}
                onClick={() => setPayment("transfer_bank")}
              >
                Transfer bank
                {!transferAvailable && payCfg?.reachable ? " · belum tersedia" : ""}
              </button>
            </div>
            <div
              className="pay-detail"
              role="tabpanel"
              id="pay-panel"
              aria-labelledby={payment === "qris" ? "pay-tab-qris" : "pay-tab-transfer"}
            >
              {payment === "qris" ? (
                qrisAvailable && payCfg ? (
                  <>
                    {payCfg.qris.imageUrl ? (
                      <img
                        className="pay-qr"
                        src={payCfg.qris.imageUrl}
                        alt="QRIS pembayaran Ide Bisnis dari Control"
                        loading="lazy"
                      />
                    ) : null}
                    <p className="pay-detail-line">
                      Scan dari e-wallet / m-banking apa pun
                      {payCfg.qris.receiverName ? (
                        <>
                          {" "}· a.n. <b>{payCfg.qris.receiverName}</b>
                        </>
                      ) : null}
                    </p>
                    {payCfg.qris.text ? (
                      <>
                        <p className="pay-detail-line">
                          Teks QRIS: <code className="pay-code">{payCfg.qris.text}</code>
                        </p>
                        <button
                          type="button"
                          className="pay-copy"
                          onClick={() => copyText("qris", payCfg.qris.text ?? "")}
                        >
                          {copied === "qris" ? "Tersalin ✓" : "Salin teks QRIS"}
                        </button>
                      </>
                    ) : null}
                  </>
                ) : (
                  <p className="pay-detail-line">
                    QRIS belum tersedia — belum diisi admin di Control.
                  </p>
                )
              ) : transferAvailable && payCfg ? (
                <>
                  <p className="pay-detail-line">
                    {payCfg.bankTransfer.bankName} · a.n.{" "}
                    <b>{payCfg.bankTransfer.accountName}</b>
                  </p>
                  <p className="pay-account">{payCfg.bankTransfer.accountNumber}</p>
                  <button
                    type="button"
                    className="pay-copy"
                    onClick={() =>
                      copyText("rekening", payCfg.bankTransfer.accountNumber ?? "")
                    }
                  >
                    {copied === "rekening" ? "Tersalin ✓" : "Salin nomor rekening"}
                  </button>
                </>
              ) : (
                <p className="pay-detail-line">
                  Transfer bank belum tersedia — data rekening belum diisi admin di
                  Control.
                </p>
              )}
            </div>
            <span className="field-label" style={{ marginTop: 6 }}>
              Bukti bayar (opsional)
            </span>
            <ProofUpload id="bukti-bayar" file={proofFile} onChange={setProofFile} />
            <p className="proof-note">
              Sudah bayar? Lampirkan screenshot struknya sekarang biar verifikasinya cepat —
              status pesanan langsung menunggu verifikasi. Belum sempat, bukti bisa diupload
              susulan dari Blueprint Saya selama pesanan masih menunggu pembayaran.
            </p>
            <label className="field-label" htmlFor="referral" style={{ marginTop: 14 }}>
              Kode referral (opsional)
            </label>
            <input
              id="referral"
              className="input"
              value={referral}
              onChange={(e) => setReferral(e.target.value)}
              name="referral" maxLength={40}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="Kode referral MKS-… (opsional)"
            />
            <label className="field-label" htmlFor="catatan">
              Catatan (opsional)
            </label>
            <input
              id="catatan"
              className="input"
              style={{ marginBottom: 0 }}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              name="catatan" maxLength={300}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder="Mis. sudah punya akun kaki5"
            />
          </div>
        </div>
        <div className="panel" style={{ position: "sticky", top: 16 }}>
          <h4>Ringkasan pesanan</h4>
          <p className="sub">{b.title}</p>
          <div className="summary-row">
            <span>Paket</span>
            <b>{selectedPackageLabel(pkg, b)}</b>
          </div>
          <div className="summary-row">
            <span>Isi</span>
            <b>{isi}</b>
          </div>
          {promoApplied ? (
            <>
              <div className="summary-row">
                <span>Harga sebelum diskon</span>
                <b>{rupiah(promoApplied.originalAmount)}</b>
              </div>
              <div className="summary-row">
                <span>Potongan promo · {promoApplied.promoCode}</span>
                <b className="promo-discount-text">
                  −{rupiah(promoApplied.discountAmount)}
                </b>
              </div>
              <div className="summary-row">
                <span>Total bayar</span>
                <b className="summary-price">{rupiah(promoApplied.finalAmount)}</b>
              </div>
            </>
          ) : (
            <div className="summary-row">
              <span>Harga</span>
              <b className={selectedPrice !== null ? "summary-price" : undefined}>
                {catalogPriceLabel(catalog, entry, selectedPrice)}
              </b>
            </div>
          )}
          <div className="summary-row">
            <span>Metode bayar</span>
            <b>
              {!payCfg
                ? "Memuat dari Control…"
                : !payCfg.reachable
                  ? "Control belum terbaca"
                  : !anyPaymentAvailable
                    ? "Belum tersedia"
                    : payment === "qris"
                      ? "QRIS"
                      : `${payCfg.bankTransfer.bankName} · ${payCfg.bankTransfer.accountNumber}`}
            </b>
          </div>
          <div className="summary-row">
            <span>Bukti bayar</span>
            <b>{proofFile ? "Terlampir ✓" : "Belum diupload"}</b>
          </div>
          <div className="summary-row">
            <span>Akses belajar</span>
            <b>Terbuka sesudah terverifikasi di Control</b>
          </div>
          {pkg !== "blueprint" && (
            <div className="summary-row">
              <span>Lisensi bundle {b.appName}</span>
              <b>{bundleLicenseShort(b.appName)} · login Akun Kasol yang sama</b>
            </div>
          )}
          {error && (
            <p className="alert" role="alert" style={{ marginTop: 14 }}>
              {error}
            </p>
          )}
          <button
            type="submit"
            className="btn btn-lime checkout-submit"
            style={{ width: "100%", marginTop: 18 }}
            disabled={create.isPending || !selectedAvailable || !canCheckout}
          >
            {create.isPending
              ? "Mengirim…"
              : catalog.isPending || !payCfg
                ? "Memuat katalog & pembayaran…"
                : !canCheckout
                  ? "Belum bisa dibeli"
                  : !anyPaymentAvailable
                    ? "Pembayaran belum tersedia"
                    : "Buat Pesanan & Bayar →"}
          </button>
          <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.65, margin: "12px 0 0" }}>
            {pkg === "blueprint"
              ? "Paket ini tidak termasuk lisensi aplikasi. Total di atas tersimpan sebagai snapshot harga pesananmu."
              : `Total di atas tersimpan sebagai snapshot harga pesananmu. ${bundleLicenseText(b.appName)}`}
          </p>
        </div>
      </form>
    </div>
  );
}

/* Tombol smart bukti bayar di kartu Blueprint Saya (keputusan pemilik
   2026-12-11): area upload besar di kartu diganti satu tombol di bawah
   Baca Preview yang label + warnanya berubah mengikuti konteks
   pesanan; detail konfirmasi bayar (tujuan bayar dari Control, status,
   upload/ganti bukti) dibuka sebagai modal. Pola tombol smart yang
   sama dengan kaki5 purchase.js. */
function proofSmartState(order: Order): {
  label: string;
  tone: "need" | "sent" | "rejected" | "done";
  aria: string;
} {
  const title = bySlug(order.blueprintSlug).title;
  if (order.status === "terverifikasi") {
    return order.proof
      ? {
          label: "Bukti terverifikasi ✓",
          tone: "done",
          aria: `Lihat detail pembayaran ${title} yang sudah terverifikasi`,
        }
      : {
          label: "Pembayaran terverifikasi ✓",
          tone: "done",
          aria: `Lihat detail pembayaran ${title} yang sudah terverifikasi`,
        };
  }
  if (order.status === "dibatalkan") {
    return {
      label: "Pesanan dibatalkan",
      tone: "rejected",
      aria: `Lihat detail pesanan ${title} yang dibatalkan`,
    };
  }
  if (order.status === "ditolak") {
    return {
      label: order.proof ? "Upload ulang bukti" : "Upload bukti bayar",
      tone: "rejected",
      aria: `Pesanan ${title} ditolak — buka konfirmasi pembayaran untuk upload bukti baru`,
    };
  }
  return order.proof
    ? {
        label: "Bukti terkirim ✓",
        tone: "sent",
        aria: `Bukti bayar ${title} sudah terkirim — lihat detail konfirmasi pembayaran`,
      }
    : {
        label: "Upload bukti bayar",
        tone: "need",
        aria: `Upload bukti bayar ${title} untuk konfirmasi pembayaran`,
      };
}

function PaymentConfirmModal({
  order,
  token,
  onClose,
}: {
  order: Order;
  token: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const b = bySlug(order.blueprintSlug);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const verified = order.status === "terverifikasi";
  const cancelled = order.status === "dibatalkan";
  /* Koreksi pemilik 2026-12-11: kalau sudah bayar / bukti sudah
     terupload (atau file bukti baru sudah dipilih), gambar QRIS dan
     tujuan pembayaran tidak ditampilkan lagi di modal — cukup metode
     pembayarannya saja. Tujuan hanya tampil saat bukti belum ada. */
  const showDestination = !verified && !cancelled && !order.proof && !file;
  /* Tujuan bayar dibaca dari data pembayaran Control yang sama dengan
     checkout (settings qris_url/bank_info), bukan hardcode. */
  const paymentMethods = useQuery({
    queryKey: ["payment-methods"],
    queryFn: () => api.getPaymentMethods({}),
    enabled: showDestination,
  });
  const payCfg = paymentMethods.data;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);
  const upload = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error("Pilih file bukti bayar dulu ya.");
      return api.uploadPaymentProof({
        sessionToken: token,
        orderId: order.id,
        proof: await proofPayload(file),
      });
    },
    onSuccess: () => {
      setFile(null);
      setError("");
      setSaved(true);
      queryClient.invalidateQueries({ queryKey: ["state"] });
    },
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Upload bukti gagal. Coba lagi."),
  });
  const copyAccount = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="ws-modal-backdrop pb-safe" onClick={onClose}>
      <div
        className="ws-modal pay-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Detail konfirmasi pembayaran ${b.title}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ws-modal-head">
          <span className="eyebrow">Konfirmasi pembayaran</span>
          <button
            type="button"
            className="ws-modal-close tooltip-below"
            aria-label="Tutup detail konfirmasi pembayaran"
            data-tooltip="Tutup"
            autoFocus
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <h4>{b.title}</h4>
        <div className="summary-row">
          <span>Kode pesanan</span>
          <b>{order.orderRef}</b>
        </div>
        <div className="summary-row">
          <span>Paket</span>
          <b>{packageName(order.package)}</b>
        </div>
        {order.promoDiscount > 0 && order.amountBeforeDiscount !== null ? (
          <>
            <div className="summary-row">
              <span>Harga sebelum diskon</span>
              <b>{rupiah(order.amountBeforeDiscount)}</b>
            </div>
            <div className="summary-row">
              <span>Potongan promo{order.promoCode ? ` · ${order.promoCode}` : ""}</span>
              <b className="promo-discount-text">−{rupiah(order.promoDiscount)}</b>
            </div>
          </>
        ) : null}
        <div className="summary-row">
          <span>Total pesanan</span>
          <b>{order.amount !== null ? rupiah(order.amount) : "Belum terkonfirmasi"}</b>
        </div>
        {order.bundleApp && (
          <div className="summary-row">
            <span>Bundle aplikasi</span>
            <b>{order.bundleApp} · {bundleLicenseShort(order.bundleApp)}, login Akun Kasol yang sama sesudah terverifikasi</b>
          </div>
        )}
        <div className="summary-row">
          <span>Metode pembayaran</span>
          <b>{order.paymentMethod === "qris" ? "QRIS" : "Transfer bank"}</b>
        </div>
        <div className="summary-row">
          <span>Status</span>
          <b>{statusLabel(order.status)}</b>
        </div>
        <div className="summary-row">
          <span>Diajukan</span>
          <b>
            {new Date(order.createdAt).toLocaleDateString("id-ID", {
              day: "numeric",
              month: "short",
              year: "numeric",
            })}
          </b>
        </div>
        {showDestination && (
          <>
            <span className="field-label" style={{ marginTop: 16 }}>
              Tujuan pembayaran
            </span>
            {paymentMethods.isPending ? (
              <p className="proof-note" aria-live="polite">
                Memuat data pembayaran dari Control…
              </p>
            ) : !payCfg?.reachable ? (
              <p className="alert" role="alert" style={{ marginTop: 8 }}>
                Data pembayaran dari Control lagi nggak bisa dibaca.{" "}
                <button
                  type="button"
                  className="pay-retry"
                  onClick={() => paymentMethods.refetch()}
                >
                  Coba lagi
                </button>
              </p>
            ) : order.paymentMethod === "qris" ? (
              payCfg.qris.available ? (
                <div className="pay-detail" style={{ marginTop: 8 }}>
                  {payCfg.qris.imageUrl ? (
                    <img
                      className="pay-qr"
                      src={payCfg.qris.imageUrl}
                      alt="QRIS pembayaran Ide Bisnis dari Control"
                      loading="lazy"
                    />
                  ) : null}
                  <p className="pay-detail-line">
                    Scan dari e-wallet / m-banking apa pun
                    {payCfg.qris.receiverName ? (
                      <>
                        {" "}· a.n. <b>{payCfg.qris.receiverName}</b>
                      </>
                    ) : null}
                  </p>
                </div>
              ) : (
                <p className="proof-note">
                  QRIS belum tersedia — belum diisi admin di Control.
                </p>
              )
            ) : payCfg.bankTransfer.available ? (
              <div className="pay-detail" style={{ marginTop: 8 }}>
                <p className="pay-detail-line">
                  {payCfg.bankTransfer.bankName} · a.n.{" "}
                  <b>{payCfg.bankTransfer.accountName}</b>
                </p>
                <p className="pay-account">{payCfg.bankTransfer.accountNumber}</p>
                <button
                  type="button"
                  className="pay-copy"
                  onClick={() =>
                    copyAccount(payCfg.bankTransfer.accountNumber ?? "")
                  }
                >
                  {copied ? "Tersalin ✓" : "Salin nomor rekening"}
                </button>
              </div>
            ) : (
              <p className="proof-note">
                Transfer bank belum tersedia — data rekening belum diisi admin di
                Control.
              </p>
            )}
          </>
        )}
        <span className="field-label" style={{ marginTop: 16 }}>
          Bukti bayar
        </span>
        {verified || cancelled ? (
          order.proof ? (
            <p className="proof-status">
              {verified ? "Bukti bayar terverifikasi ✓" : "Bukti bayar tersimpan"} ·{" "}
              {order.proof.fileName}
              {order.proof.url ? (
                <>
                  {" "}·{" "}
                  <a href={order.proof.url} target="_blank" rel="noreferrer">
                    Lihat bukti
                  </a>
                </>
              ) : null}
            </p>
          ) : (
            <p className="proof-status">
              {verified
                ? "Pembayaran pesanan ini sudah terverifikasi admin di Control."
                : "Pesanan ini sudah dibatalkan."}
            </p>
          )
        ) : (
          <>
            <ProofUpload
              id={`bukti-${order.id}`}
              file={file}
              onChange={(f) => {
                setFile(f);
                setSaved(false);
              }}
              existing={order.proof}
              compact
            />
            {order.status === "ditolak" && !file && (
              <p className="proof-note">
                Pesanan ini ditolak admin di Control. Upload bukti bayar baru — pesanan
                kembali menunggu verifikasi sesudah bukti masuk.
              </p>
            )}
            {!order.proof && !file && order.status !== "ditolak" && (
              <p className="proof-note">
                Pesanan ini belum ada bukti bayarnya. Upload screenshot struk{" "}
                {order.paymentMethod === "qris" ? "QRIS" : "transfer"}-mu biar
                admin bisa memverifikasi di Control.
              </p>
            )}
              {saved && !file && (
              <p className="proof-status" role="status">
                Bukti bayar tersimpan ✓ — menunggu verifikasi admin di Control.
              </p>
            )}
            {error && (
              <p className="alert" role="alert" style={{ marginTop: 10 }}>
                {error}
              </p>
            )}
          </>
        )}
        <div className="pay-modal-foot">
          {!verified && !cancelled && file && (
            <button
              type="button"
              className="btn btn-deep btn-sm"
              disabled={upload.isPending}
              onClick={() => upload.mutate()}
            >
              {upload.isPending
                ? "Mengupload…"
                : order.proof
                  ? "Simpan bukti baru"
                  : "Kirim bukti bayar"}
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}

function Mine({
  go,
  account,
  token,
  onAuth,
  orders,
  ordersError,
  learningError,
  progress,
  worksheet,
}: {
  go: (v: View) => void;
  account: Account | null;
  token: string;
  onAuth: (token: string) => void;
  orders: Order[];
  ordersError: string | null;
  learningError: string | null;
  progress: State["progress"];
  worksheet: State["worksheet"];
}) {
  const queryClient = useQueryClient();
  /* Pesanan yang detail konfirmasi bayarnya sedang dibuka (modal). */
  const [payOrderId, setPayOrderId] = useState<string | null>(null);
  const payOrder = orders.find((o) => o.id === payOrderId) ?? null;
  const logout = useMutation({
    mutationFn: () => api.logoutAccount({ sessionToken: token }),
    onSuccess: () => {
      onAuth("");
      queryClient.invalidateQueries({ queryKey: ["state"] });
    },
    onError: () => {
      onAuth("");
      queryClient.invalidateQueries({ queryKey: ["state"] });
    },
  });
  const owned = new Set(orders.map((o) => o.blueprintSlug));
  /* Progress preview gratis bisa ada sebelum ada pesanan (bab 1–2
     dikerjakan tanpa membeli). Kartu belajarnya wajib tetap tampil
     di Blueprint Saya; kalau hanya dirender dari pesanan, progress
     yang tersimpan di Control terlihat hilang padahal datanya ada. */
  const progressOnly = BLUEPRINTS.filter(
    (b) =>
      !owned.has(b.slug) &&
      (progress.some((p) => p.blueprintSlug === b.slug && p.done) ||
        worksheet.some(
          (w) => w.blueprintSlug === b.slug && w.value.trim() !== "",
        )),
  );

  const rec = BLUEPRINTS.find(
    (b) => !owned.has(b.slug) && !progressOnly.some((p) => p.slug === b.slug),
  );

  if (!account) {
    return (
      <div className="section">
        <span className="eyebrow">Blueprint Saya · Akun Kasol</span>
        <h3 className="sec" style={{ fontSize: "clamp(26px,3.6vw,38px)" }}>
          Masuk untuk membuka blueprintmu
        </h3>
        <p className="lead" style={{ marginBottom: 26 }}>
          Blueprint yang kamu beli, progress belajar, dan bundle aplikasi Kasol tersimpan di
          akunmu — masuk dengan nomor WA dan PIN 6 digit.
        </p>
        <div className="cols" style={{ marginTop: 0 }}>
          <KasolLogin onAuth={onAuth} />
          <div style={{ display: "grid", gap: 14 }}>
            <div className="step">
              <h4>Satu akun untuk blueprintmu</h4>
              <p>WA + PIN 6 digit membuka Blueprint Saya, checkout, dan progress belajarmu.</p>
            </div>
            <div className="step">
              <h4>Progress tidak hilang</h4>
              <p>Checklist tiap bab tersimpan per akun, lanjut belajar dari perangkat mana pun.</p>
            </div>
            <div className="step">
              <h4>Bundle mengikuti akun</h4>
              <p>Lisensi bundle mengikuti ketentuan masing-masing aplikasi dan menempel ke Akun Kasolmu. Sesudah terverifikasi cukup login aplikasi bundle dengan akun yang sama.</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="section">
      <span className="eyebrow">Blueprint Saya · Akun Kasol terhubung</span>
      <h3 className="sec" style={{ fontSize: "clamp(26px,3.6vw,38px)" }}>
        Halo, {account.name.split(/\s+/)[0]} — lanjut belajar yuk
      </h3>
      <div className="account-bar">
        <span className="account-avatar" aria-hidden="true">
          {account.name.trim().charAt(0).toUpperCase()}
        </span>
        <span className="grow">
          <b>{account.name}</b>
          <span>
            WA {account.whatsappMasked}
            {account.referralCode ? ` · Referral ${account.referralCode}` : ""}
          </span>
        </span>
        <button
          type="button"
          className="btn btn-logout btn-sm"
          disabled={logout.isPending}
          onClick={() => logout.mutate()}
        >
          {logout.isPending ? "Keluar…" : "Keluar"}
        </button>
      </div>
      <p className="lead" style={{ marginBottom: 26 }}>
        Semua blueprint milik akunmu, progress-nya, dan status pesanannya dari Control —
        satu layar, satu Akun Kasol.
      </p>
      {ordersError && (
        <div className="alert" role="alert" style={{ marginBottom: 14 }}>
          <p style={{ margin: 0 }}>
            {ordersError} Akses belajar tetap terkunci sampai status pesananmu
            terbaca terverifikasi dari Control.
          </p>
          {ordersError.includes("Keluar lalu masuk lagi") && (
            <button
              type="button"
              className="btn btn-logout btn-sm"
              style={{ marginTop: 10 }}
              disabled={logout.isPending}
              onClick={() => logout.mutate()}
            >
              {logout.isPending ? "Keluar…" : "Keluar & masuk lagi"}
            </button>
          )}
        </div>
      )}
      {learningError && (
        <div className="alert" role="alert" style={{ marginBottom: 14 }}>
          <p style={{ margin: 0 }}>
            {learningError} Progress yang tampil di bawah bisa jadi belum
            lengkap sampai data belajarmu terbaca lagi dari Control.
          </p>
        </div>
      )}
      {orders.length === 0 && ordersError ? (
        <div className="empty" style={{ margin: "0 0 14px" }}>
          <b>Daftar blueprintmu belum terbaca.</b>
          <br />
          Kami belum bisa memastikan blueprint apa saja yang sudah milik akunmu
          sampai pesananmu terbaca dari Control.
          <div style={{ marginTop: 16 }}>
            <button type="button" className="btn btn-deep btn-sm" onClick={() => go({ name: "catalog" })}>
              Jelajahi Katalog
            </button>
          </div>
        </div>
      ) : orders.length === 0 && progressOnly.length === 0 ? (
        <div className="empty" style={{ margin: "0 0 14px" }}>
          <b>Belum ada blueprint.</b>
          <br />
          Jelajahi katalog, baca preview gratis bab 1–2, dan ajukan pembelian blueprint yang
          cocok dengan modalmu.
          <div style={{ marginTop: 16 }}>
            <button type="button" className="btn btn-deep btn-sm" onClick={() => go({ name: "catalog" })}>
              Jelajahi Katalog
            </button>
          </div>
        </div>
      ) : (
        orders.map((o) => {
          const b = bySlug(o.blueprintSlug);
          const pct = progressPct(b, progress, worksheet);
          const chapter = currentChapterNumber(b, progress, worksheet);
          return (
            <div key={o.id} className="dash-card">
              <img className="thumb" src={b.img} alt={b.imgAlt} loading="lazy" draggable={false} />
              <div className="grow">
                <h4>{b.title}</h4>
                <p>
                  Bab {chapter} dari {chapterCountFor(b)} · {chaptersFor(b)[chapter - 1]?.title} ·{" "}
                  <span className="bundle-tag">
                    {o.status === "terverifikasi"
                      ? "Akses belajar terbuka"
                      : statusLabel(o.status)}
                  </span>
                </p>
                <p style={{ marginTop: 4 }}>
                  {packageName(o.package)}
                  {o.amount !== null ? ` · ${rupiah(o.amount)}` : ""}
                  {o.promoDiscount > 0 && o.amountBeforeDiscount !== null ? (
                    <>
                      {" "}· promo{o.promoCode ? ` ${o.promoCode}` : ""}{" "}
                      <span className="promo-discount-text">
                        −{rupiah(o.promoDiscount)}
                      </span>{" "}
                      dari {rupiah(o.amountBeforeDiscount)}
                    </>
                  ) : null}{" "}
                  · {o.orderRef} · diajukan{" "}
                  {new Date(o.createdAt).toLocaleDateString("id-ID", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}
                </p>
                <div
                  className="bar"
                  role="progressbar"
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`Progress ${b.title} ${pct} persen`}
                >
                  <i style={{ width: `${pct}%` }} />
                </div>
                <div className="mock-row" style={{ color: "var(--muted)", maxWidth: 340 }}>
                  <span>Progress belajar</span>
                  <span>{pct}%</span>
                </div>
              </div>
              <div className="dash-actions">
                <button
                  type="button"
                  className="btn btn-deep"
                  onClick={() => go({ name: "learn", slug: b.slug })}
                >
                  {o.status === "terverifikasi" ? "Lanjut Belajar →" : "Baca Preview →"}
                </button>
                {(() => {
                  const smart = proofSmartState(o);
                  return (
                    <button
                      type="button"
                      className={`btn btn-smart ${smart.tone}`}
                      aria-label={smart.aria}
                      aria-haspopup="dialog"
                      onClick={() => setPayOrderId(o.id)}
                    >
                      {smart.label}
                    </button>
                  );
                })()}
              </div>
            </div>
          );
        })
      )}
      {progressOnly.map((b) => {
        const pct = progressPct(b, progress, worksheet);
        const chapter = currentChapterNumber(b, progress, worksheet);
        const verified = checklistGate(b, progress, worksheet).verifiedCounts.reduce(
        (n, c) => n + c,
        0,
        );
        return (
        <div key={`progress-${b.slug}`} className="dash-card">
          <img className="thumb" src={b.img} alt={b.imgAlt} loading="lazy" draggable={false} />
          <div className="grow">
            <h4>{b.title}</h4>
            <p>
              Bab {chapter} dari {chapterCountFor(b)} · {chaptersFor(b)[chapter - 1]?.title} ·{" "}
              <span className="bundle-tag">Preview gratis · belum dibeli</span>
            </p>
            <p style={{ marginTop: 4 }}>
              {verified} checklist terverifikasi tersimpan di Akun Kasolmu.
              Bab berbayar terbuka sesudah pembelian terverifikasi.
            </p>
            <div
              className="bar"
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Progress ${b.title} ${pct} persen`}
            >
              <i style={{ width: `${pct}%` }} />
            </div>
            <div className="mock-row" style={{ color: "var(--muted)", maxWidth: 340 }}>
              <span>Progress belajar</span>
              <span>{pct}%</span>
            </div>
          </div>
          <div className="dash-actions">
            <button
              type="button"
              className="btn btn-deep"
              onClick={() => go({ name: "learn", slug: b.slug })}
            >
              Lanjut Preview →
            </button>
            <button
              type="button"
              className="btn btn-lime"
              onClick={() => go({ name: "detail", slug: b.slug })}
            >
              Lihat Paket
            </button>
          </div>
        </div>
        );
        })}
      {rec && (
        <div className="dash-card rec-card">
          <img className="thumb rec-thumb" src={rec.img} alt={rec.imgAlt} loading="lazy" draggable={false} />
          <div className="grow">
            <h4>Rekomendasi ide pendamping</h4>
            <p>
              {rec.title} — {rec.tagline}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-lime"
            onClick={() => go({ name: "detail", slug: rec.slug })}
          >
            Lihat Blueprint
          </button>
        </div>
      )}
      {payOrder && (
        <PaymentConfirmModal
          order={payOrder}
          token={token}
          onClose={() => setPayOrderId(null)}
        />
      )}
    </div>
  );
}
