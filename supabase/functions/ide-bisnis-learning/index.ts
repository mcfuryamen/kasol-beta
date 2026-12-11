// ============================================================================
// ide-bisnis-learning — Supabase Edge Function (Deno)
// Progress belajar + worksheet + salinan edit Template SOP web Ide Bisnis
// di Supabase Control/Akun Kasol (porting penuh dari SQLite artifact,
// keputusan nobi 2026-12-11 tahap 1; salinan edit Template SOP mengikuti
// akun disinkronkan 2026-12-12).
// ============================================================================
// Kontrak:
//   POST /functions/v1/ide-bisnis-learning
//   headers: Authorization: Bearer <JWT sesi Akun Kasol>, apikey: <anon key>
//   Blueprint diidentifikasi blueprint_key kanonik katalog, atau
//   blueprint_slug (slug katalog ATAU slug website lama, dipetakan server).
//   body salah satu:
//     { action: 'get_state', blueprint_key? | blueprint_slug? }
//     { action: 'save_worksheet', blueprint_key|blueprint_slug,
//       entries: [{ field_key, value, data? }] }        // 1..80 entri
//     { action: 'verify_checklist', blueprint_key|blueprint_slug,
//       item_key }  // atau chapter_index + item_index (0-based)
//     { action: 'unverify_checklist', ...sama seperti verify... }
//     { action: 'save_template_edit', blueprint_key|blueprint_slug,
//       document_id, content: { title, purpose, useWhen,
//       sections: [{ heading, items[] }] } }
//     { action: 'reset_template_edit', blueprint_key|blueprint_slug,
//       document_id }
//   200 { ok: true, ... } (lihat control/docs/13-ide-bisnis-catalog.md)
//   get_state ikut mengembalikan template_edits milik gid sesi.
//   400 invalid_body/invalid_request | 401 no_session/not_signed_in
//   403 origin_not_allowed/not_owned/template_not_owned
//   405 method_not_allowed
//   409 checklist_locked/worksheet_incomplete/worksheet_not_available
//   413 body_too_large | 500 server_error
//
// Gerbang (server, bukan cuma UI):
// - gid TIDAK pernah dipercaya dari body: JWT diverifikasi ke Supabase Auth,
//   gid diambil dari RPC account_my_profile memakai JWT sesi itu.
// - Bab 1-2 (chapter_index 0-1) preview gratis: checklist-nya bisa
//   diverifikasi dan worksheet-nya diisi tanpa membeli, tetap berurutan.
// - Step checklist berurutan: verify bab N hanya sesudah SEMUA item bab
//   sebelumnya terverifikasi penuh (done + kolom inti worksheet Snack Box
//   terisi). save_worksheet bab N>1 dengan nilai terisi juga menunggu
//   bab sebelumnya penuh; mengosongkan kolom selalu boleh.
// - Bab berbayar (chapter_index >= 2): verify/save hanya bila ada pesanan
//   ide_bisnis_orders berstatus 'terverifikasi' untuk gid + blueprint itu.
// - Verifikasi checklist HANYA lewat aksi eksplisit verify_checklist
//   (trigger tombol akhir modal). save_worksheet tidak pernah menandai
//   selesai; mengosongkan kolom inti membatalkan verifikasi item pemiliknya.
// - Worksheet interaktif saat ini hanya Snack Box (peta kolom di bawah,
//   sinkron client/src/snack-box-worksheet.ts website); blueprint lain
//   dijawab worksheet_not_available, progress-nya tetap jalan.
// - Salinan edit Template SOP mengikuti akun (tabel
//   ide_bisnis_template_edits): baca hanya salinan sendiri (get_state);
//   save/reset hanya pemilik pesanan paket blueprint_app_template
//   berstatus 'terverifikasi' untuk blueprint itu, dicek server dari
//   ide_bisnis_orders — sama seperti requireTemplateEditorAccess di
//   preview. Isi divalidasi server: judul/Tujuan/Kapan/judul bagian/
//   setiap poin tidak kosong (poin kosong ditolak invalid_request),
//   batas judul 200 / Tujuan-Kapan 1.000 / judul bagian 200 / poin
//   2.000 huruf, maks 30 bagian x 60 poin. Dokumen master tidak pernah
//   berubah; reset menghapus baris salinan pemiliknya.
// - Tabel ide_bisnis_progress / ide_bisnis_worksheet_entries /
//   ide_bisnis_template_edits RLS default deny. Service role hanya di
//   function ini.
//
// ENV otomatis runtime Supabase: SUPABASE_URL, SUPABASE_ANON_KEY,
// SUPABASE_SERVICE_ROLE_KEY. Opsional IDE_BISNIS_CORS_ORIGIN (pisah koma)
// MENAMBAH origin baseline (sama dengan ide-bisnis-orders).
// ============================================================================

const SB_URL = (Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');
const SB_ANON = Deno.env.get('SUPABASE_ANON_KEY') || '';
const SB_SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

const BASELINE_ORIGINS = [
  'https://idebisnis.kasirsolo.com',
  'http://localhost:8082',
  'http://127.0.0.1:8082',
];
const ALLOWED_ORIGINS = Array.from(new Set([
  ...BASELINE_ORIGINS,
  ...(Deno.env.get('IDE_BISNIS_CORS_ORIGIN') || '')
    .split(',').map((s) => s.trim()).filter(Boolean),
]));

const FREE_CHAPTERS = 2; // bab 1-2 preview gratis
// 2 MiB: salinan edit Template SOP terbesar yang sah (30 bagian x 60
// poin) tidak boleh tertolak batas body; worksheet/checklist jauh di
// bawah ini dan tetap dibatasi validasinya masing-masing.
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_ENTRIES = 80;
const MAX_VALUE_CHARS = 2000;

type JsonRecord = Record<string, unknown>;

interface Blueprint {
  key: string;
  slug: string;        // slug katalog Control (disimpan di tabel)
  websiteSlug: string; // slug website lama (alias diterima, dikembalikan)
  checklistCounts: number[]; // item checklist per bab, urut bab 1..n
}

// Jumlah item per bab sinkron persis dengan checklist klien saat ini
// (idebisnis/src/blueprint-chapters.ts + snack-box-content.ts, sama
// dengan CHECKLIST_COUNTS server preview). Manajemen SDM masuk bab
// materi 2026-12-11 menambah 1 item checklist di akhir bab
// manajemen/operasional tiap blueprint (Snack Box bab 8, Dimsum bab 8,
// Kopi bab 7, Laundry bab 9, Kelontong bab 8, Rosok bab 7) supaya
// kunci progress item lama tidak bergeser dan progress lama yang
// sudah tersimpan tetap sah apa adanya. Blueprint/item tak dikenal
// ditolak; tidak ada template bab cadangan.
const BLUEPRINTS: Blueprint[] = [
  { key: 'IB-SNACK-BOX', slug: 'snack-box-rumahan', websiteSlug: 'snack-box-rumahan',
    checklistCounts: [4, 4, 4, 4, 4, 4, 4, 5, 4, 4] },
  { key: 'IB-DIMSUM-FROZEN', slug: 'dimsum-frozen', websiteSlug: 'dimsum-frozen',
    checklistCounts: [3, 3, 3, 3, 4, 3, 3, 4, 3] },
  { key: 'IB-KOPI-GEROBAKAN', slug: 'kopi-gerobakan', websiteSlug: 'kopi-gerobak',
    checklistCounts: [4, 3, 3, 3, 4, 3, 4, 3] },
  { key: 'IB-LAUNDRY-KILOAN', slug: 'laundry-kiloan', websiteSlug: 'laundry-kiloan',
    checklistCounts: [3, 4, 3, 3, 4, 4, 3, 3, 4, 3, 3] },
  { key: 'IB-TOKO-KELONTONG', slug: 'toko-kelontong-modern', websiteSlug: 'toko-kelontong',
    checklistCounts: [3, 3, 3, 3, 3, 4, 3, 4, 3] },
  { key: 'IB-AGEN-ROSOK', slug: 'agen-rosok', websiteSlug: 'rosok-lapak',
    checklistCounts: [3, 3, 3, 4, 3, 3, 5, 3] },
];
const BY_KEY = new Map(BLUEPRINTS.map((b) => [b.key, b]));
const BY_SLUG = new Map(BLUEPRINTS.flatMap((b) => [[b.slug, b], [b.websiteSlug, b]] as const));

// Kolom worksheet Snack Box per bab (chapter_index 0-based), sinkron
// SNACK_WORKSHEET + competitorFields() website.
const SNACK_FIELDS_BY_CHAPTER: string[][] = [
  [1, 2, 3, 4, 5].flatMap((i) =>
    [`pesaing${i}_nama`, `pesaing${i}_isi`, `pesaing${i}_harga`,
     `pesaing${i}_min_order`, `pesaing${i}_catatan`])
    .concat(['calon_pembeli', 'celah_pasar', 'budget_pembeli',
             'catatan_wawancara', 'hasil_tester']),
  ['paket_hemat_isi', 'paket_hemat_harga', 'paket_standar_isi',
   'paket_standar_harga', 'paket_premium_isi', 'paket_premium_harga',
   'min_order', 'dp_persen', 'aturan_ongkir', 'alasan_repeat',
   'keputusan_lanjut'],
  ['modal_alat', 'modal_kemasan_awal', 'modal_bahan_uji', 'dana_cadangan',
   'alat_menyusul', 'uji_kapasitas_menit', 'kapasitas_harian', 'hpp_bahan',
   'hpp_kemasan', 'hpp_lain', 'biaya_tetap_bulan', 'target_penghasilan',
   'hari_produksi'],
  ['menu_inti', 'supplier_utama', 'stok_minimum', 'supplier_cadangan'],
  ['resep_standar', 'garis_waktu', 'hasil_uji_batch', 'cek_kualitas'],
  ['form_pesanan', 'status_kaki5', 'batas_kapasitas', 'rekap_kas'],
  ['katalog_wa', 'kontak_pertama', 'penerima_tester', 'sumber_order'],
  ['rekening_usaha', 'gaji_pemilik', 'menu_di_kaki5', 'stok_minimum_mgmt',
   'kpi_mingguan'],
  ['target_30', 'target_60', 'target_90', 'pencegahan_risiko',
   'batas_modal_uji', 'tanggal_evaluasi'],
  ['catatan_minggu1', 'catatan_minggu2', 'catatan_minggu34',
   'target_bulan_berikut'],
];
const SNACK_FIELD_CHAPTER = new Map<string, number>(
  SNACK_FIELDS_BY_CHAPTER.flatMap((fields, chapter) =>
    fields.map((f) => [f, chapter] as const)),
);

// Kolom inti wajib penuh per item checklist Snack Box, kunci
// `${chapterIdx}-${itemIdx}` — sinkron SNACK_REQUIRED_FIELDS server website.
const SNACK_REQUIRED_FIELDS: Record<string, string[]> = {
  '0-0': [1, 2, 3, 4, 5].flatMap((i) =>
    [`pesaing${i}_nama`, `pesaing${i}_isi`, `pesaing${i}_harga`]),
  '0-1': ['calon_pembeli', 'celah_pasar'],
  '0-2': ['budget_pembeli', 'catatan_wawancara'],
  '0-3': ['hasil_tester'],
  '1-0': ['paket_hemat_isi', 'paket_hemat_harga', 'paket_standar_isi',
          'paket_standar_harga', 'paket_premium_isi', 'paket_premium_harga'],
  '1-1': ['min_order', 'dp_persen', 'aturan_ongkir'],
  '1-2': ['alasan_repeat'],
  '1-3': ['keputusan_lanjut'],
  '2-0': ['modal_alat', 'modal_kemasan_awal', 'modal_bahan_uji', 'dana_cadangan'],
  '2-1': ['uji_kapasitas_menit', 'kapasitas_harian'],
  '2-2': ['hpp_bahan', 'hpp_kemasan', 'hpp_lain'],
  '2-3': ['biaya_tetap_bulan', 'target_penghasilan', 'hari_produksi'],
  '3-0': ['menu_inti'],
  '3-1': ['supplier_utama'],
  '3-2': ['stok_minimum'],
  '3-3': ['supplier_cadangan'],
  '4-0': ['resep_standar'],
  '4-1': ['garis_waktu'],
  '4-2': ['hasil_uji_batch'],
  '4-3': ['cek_kualitas'],
  '5-0': ['form_pesanan'],
  '5-1': ['status_kaki5'],
  '5-2': ['batas_kapasitas'],
  '5-3': ['rekap_kas'],
  '6-0': ['katalog_wa'],
  '6-1': ['kontak_pertama'],
  '6-2': ['penerima_tester'],
  '6-3': ['sumber_order'],
  '7-0': ['rekening_usaha'],
  '7-1': ['menu_di_kaki5'],
  '7-2': ['stok_minimum_mgmt'],
  '7-3': ['kpi_mingguan'],
  '8-0': ['target_30', 'target_60', 'target_90'],
  '8-1': ['pencegahan_risiko'],
  '8-2': ['batas_modal_uji'],
  '8-3': ['tanggal_evaluasi'],
};
// Kolom inti -> item pemiliknya, untuk membatalkan verifikasi bila dikosongkan.
const SNACK_REQUIRED_FIELD_ITEM = new Map<string, string>();
for (const [item, fields] of Object.entries(SNACK_REQUIRED_FIELDS)) {
  const [c, j] = item.split('-').map(Number);
  for (const f of fields) SNACK_REQUIRED_FIELD_ITEM.set(f, `bab${c + 1}-${j + 1}`);
}

function corsHeaders(origin: string | null): HeadersInit {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : '';
  const h: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
  if (allow) h['Access-Control-Allow-Origin'] = allow;
  return h;
}

const json = (body: unknown, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) },
  });

const fail = (code: string, status: number, origin: string | null,
              extra: JsonRecord = {}) =>
  json({ ok: false, code, ...extra }, status, origin);

async function fetchJson(
  path: string,
  init: RequestInit,
): Promise<{ status: number; data: unknown }> {
  const res = await fetch(`${SB_URL}${path}`, init);
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  return { status: res.status, data };
}

function serviceRest(
  path: string,
  init: RequestInit = {},
): Promise<{ status: number; data: unknown }> {
  return fetchJson(path, {
    ...init,
    headers: {
      apikey: SB_SERVICE,
      Authorization: `Bearer ${SB_SERVICE}`,
      'Content-Type': 'application/json',
      ...((init.headers as Record<string, string>) || {}),
    },
  });
}

/** Verifikasi JWT ke Auth, lalu resolusi gid lewat RPC sesi (bukan body). */
async function sessionGid(userJwt: string): Promise<string | null> {
  const user = await fetchJson('/auth/v1/user', {
    headers: { apikey: SB_ANON, Authorization: `Bearer ${userJwt}` },
  });
  if (user.status !== 200) return null;
  const profile = await fetchJson('/rest/v1/rpc/account_my_profile', {
    method: 'POST',
    headers: {
      apikey: SB_ANON,
      Authorization: `Bearer ${userJwt}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
  });
  const p = profile.data as JsonRecord | null;
  if (profile.status !== 200 || !p || p.ok !== true ||
      typeof p.gid !== 'string' || !p.gid) return null;
  return p.gid;
}

function resolveBlueprint(body: JsonRecord): Blueprint | null {
  const byKey = typeof body.blueprint_key === 'string'
    ? BY_KEY.get(body.blueprint_key) : undefined;
  const bySlug = typeof body.blueprint_slug === 'string'
    ? BY_SLUG.get(body.blueprint_slug) : undefined;
  if (byKey && bySlug && byKey.key !== bySlug.key) return null;
  return byKey ?? bySlug ?? null;
}

const itemKeyOf = (b: Blueprint, chapter: number, item: number) =>
  `${b.key === 'IB-SNACK-BOX' ? '' : 'v2-'}bab${chapter + 1}-${item + 1}`;

function parseItem(
  b: Blueprint,
  body: JsonRecord,
): { chapter: number; item: number; itemKey: string } | null {
  let chapter = -1;
  let item = -1;
  if (typeof body.item_key === 'string') {
    const m = /^(v2-)?bab(\d+)-(\d+)$/.exec(body.item_key);
    if (!m) return null;
    chapter = Number(m[2]) - 1;
    item = Number(m[3]) - 1;
    if (body.item_key !== itemKeyOf(b, chapter, item)) return null;
  } else if (Number.isInteger(body.chapter_index) &&
             Number.isInteger(body.item_index)) {
    chapter = body.chapter_index as number;
    item = body.item_index as number;
  } else {
    return null;
  }
  if (chapter < 0 || chapter >= b.checklistCounts.length ||
      item < 0 || item >= (b.checklistCounts[chapter] ?? 0)) return null;
  return { chapter, item, itemKey: itemKeyOf(b, chapter, item) };
}

const PROGRESS_COLUMNS =
  'blueprint_key,blueprint_slug,chapter_index,item_index,item_key,done,verified_at,updated_at';
const WORKSHEET_COLUMNS =
  'blueprint_key,blueprint_slug,field_key,chapter_index,value,data,updated_at';
const TEMPLATE_EDIT_COLUMNS =
  'blueprint_key,blueprint_slug,document_id,content,updated_at';

function publicProgress(row: JsonRecord): JsonRecord {
  const b = BY_KEY.get(String(row.blueprint_key));
  return { ...row, website_slug: b?.websiteSlug ?? row.blueprint_slug };
}
function publicWorksheet(row: JsonRecord): JsonRecord {
  const b = BY_KEY.get(String(row.blueprint_key));
  return { ...row, website_slug: b?.websiteSlug ?? row.blueprint_slug };
}
function publicTemplateEdit(row: JsonRecord): JsonRecord {
  const b = BY_KEY.get(String(row.blueprint_key));
  return { ...row, website_slug: b?.websiteSlug ?? row.blueprint_slug };
}

async function ownRows(
  table: string,
  columns: string,
  gid: string,
  blueprintKey?: string,
): Promise<JsonRecord[]> {
  const q = new URLSearchParams({
    select: columns,
    global_identity_id: `eq.${gid}`,
    order: table === 'ide_bisnis_progress'
      ? 'blueprint_key.asc,chapter_index.asc,item_index.asc'
      : table === 'ide_bisnis_template_edits'
        ? 'blueprint_key.asc,document_id.asc'
        : 'blueprint_key.asc,chapter_index.asc,field_key.asc',
    limit: '1000',
  });
  if (blueprintKey) q.set('blueprint_key', `eq.${blueprintKey}`);
  const res = await serviceRest(`/rest/v1/${table}?${q}`);
  if (res.status !== 200 || !Array.isArray(res.data)) {
    throw new Error(`${table} read failed`);
  }
  return res.data as JsonRecord[];
}

/** Blueprint yang akses belajarnya terbuka: pesanan terverifikasi milik gid. */
async function ownedBlueprintKeys(gid: string): Promise<Set<string>> {
  const q = new URLSearchParams({
    select: 'blueprint_key',
    global_identity_id: `eq.${gid}`,
    status: 'eq.terverifikasi',
    limit: '100',
  });
  const res = await serviceRest(`/rest/v1/ide_bisnis_orders?${q}`);
  if (res.status !== 200 || !Array.isArray(res.data)) {
    throw new Error('orders read failed');
  }
  return new Set((res.data as JsonRecord[]).map((r) => String(r.blueprint_key)));
}

/** Gerbang editor Template SOP: pesanan paket +Template terverifikasi. */
async function templateEditorBlueprintKeys(gid: string): Promise<Set<string>> {
  const q = new URLSearchParams({
    select: 'blueprint_key',
    global_identity_id: `eq.${gid}`,
    status: 'eq.terverifikasi',
    package_key: 'eq.blueprint_app_template',
    limit: '100',
  });
  const res = await serviceRest(`/rest/v1/ide_bisnis_orders?${q}`);
  if (res.status !== 200 || !Array.isArray(res.data)) {
    throw new Error('orders read failed');
  }
  return new Set((res.data as JsonRecord[]).map((r) => String(r.blueprint_key)));
}

interface TemplateEditContent {
  title: string;
  purpose: string;
  useWhen: string;
  sections: { heading: string; items: string[] }[];
}

function trimmedText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= max ? trimmed : null;
}

/** Validasi isi salinan persis batas editor/preview; poin kosong ditolak. */
function parseTemplateEditContent(value: unknown): TemplateEditContent | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as JsonRecord;
  const title = trimmedText(row.title, 200);
  const purpose = trimmedText(row.purpose, 1000);
  const useWhen = trimmedText(row.useWhen, 1000);
  if (!title || !purpose || !useWhen) return null;
  if (!Array.isArray(row.sections) || row.sections.length < 1 ||
      row.sections.length > 30) return null;
  const sections: TemplateEditContent['sections'] = [];
  for (const rawSection of row.sections as unknown[]) {
    if (!rawSection || typeof rawSection !== 'object' ||
        Array.isArray(rawSection)) return null;
    const section = rawSection as JsonRecord;
    const heading = trimmedText(section.heading, 200);
    if (!heading) return null;
    if (!Array.isArray(section.items) || section.items.length < 1 ||
        section.items.length > 60) return null;
    const items: string[] = [];
    for (const rawItem of section.items as unknown[]) {
      const item = trimmedText(rawItem, 2000);
      if (!item) return null;
      items.push(item);
    }
    sections.push({ heading, items });
  }
  return { title, purpose, useWhen, sections };
}

function parseTemplateTarget(
  body: JsonRecord,
): { b: Blueprint; documentId: string } | null {
  const b = resolveBlueprint(body);
  const documentId = typeof body.document_id === 'string'
    ? body.document_id : '';
  if (!b || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(documentId)) return null;
  return { b, documentId };
}

interface LearningState {
  doneSet: Set<string>;
  values: Map<string, string>;
}

async function learningState(gid: string, b: Blueprint): Promise<LearningState> {
  const [progress, worksheet] = await Promise.all([
    ownRows('ide_bisnis_progress', PROGRESS_COLUMNS, gid, b.key),
    ownRows('ide_bisnis_worksheet_entries', WORKSHEET_COLUMNS, gid, b.key),
  ]);
  return {
    doneSet: new Set(progress.filter((r) => r.done === true)
      .map((r) => String(r.item_key))),
    values: new Map(worksheet.map((r) =>
      [String(r.field_key), String(r.value ?? '')])),
  };
}

function itemVerified(
  b: Blueprint,
  state: LearningState,
  chapter: number,
  item: number,
): boolean {
  if (!state.doneSet.has(itemKeyOf(b, chapter, item))) return false;
  if (b.key !== 'IB-SNACK-BOX') return true;
  const required = SNACK_REQUIRED_FIELDS[`${chapter}-${item}`] ?? [];
  return required.every((f) => (state.values.get(f) ?? '').trim());
}

/** Bab pertama sebelum `chapter` yang checklist-nya belum penuh, atau null. */
function prerequisiteChapter(
  b: Blueprint,
  state: LearningState,
  chapter: number,
): number | null {
  for (let p = 0; p < chapter; p++) {
    const total = b.checklistCounts[p] ?? 0;
    for (let j = 0; j < total; j++) {
      if (!itemVerified(b, state, p, j)) return p;
    }
  }
  return null;
}

async function getState(
  body: JsonRecord,
  gid: string,
  origin: string | null,
): Promise<Response> {
  const filter = (body.blueprint_key !== undefined ||
                  body.blueprint_slug !== undefined)
    ? resolveBlueprint(body) : undefined;
  if (filter === null) return fail('invalid_request', 400, origin);
  const [progress, worksheet, templateEdits, owned] = await Promise.all([
    ownRows('ide_bisnis_progress', PROGRESS_COLUMNS, gid, filter?.key),
    ownRows('ide_bisnis_worksheet_entries', WORKSHEET_COLUMNS, gid, filter?.key),
    // Salinan edit Template SOP milik gid sesi saja; salinan lama tetap
    // terbaca pemiliknya walau hak editnya sedang tidak aktif.
    ownRows('ide_bisnis_template_edits', TEMPLATE_EDIT_COLUMNS, gid, filter?.key),
    ownedBlueprintKeys(gid),
  ]);
  const entitlements: JsonRecord = {};
  for (const b of BLUEPRINTS) {
    entitlements[b.key] = {
      blueprint_slug: b.slug,
      website_slug: b.websiteSlug,
      owned: owned.has(b.key),
      free_chapters: FREE_CHAPTERS,
      chapter_count: b.checklistCounts.length,
      checklist_counts: b.checklistCounts,
    };
  }
  return json({
    ok: true,
    progress: progress.map(publicProgress),
    worksheet: worksheet.map(publicWorksheet),
    template_edits: templateEdits.map(publicTemplateEdit),
    owned_blueprint_keys: [...owned],
    entitlements,
  }, 200, origin);
}

async function saveWorksheet(
  body: JsonRecord,
  gid: string,
  origin: string | null,
): Promise<Response> {
  const b = resolveBlueprint(body);
  if (!b) return fail('invalid_request', 400, origin);
  if (b.key !== 'IB-SNACK-BOX') {
    return fail('worksheet_not_available', 409, origin);
  }
  if (!Array.isArray(body.entries) || body.entries.length < 1 ||
      body.entries.length > MAX_ENTRIES) {
    return fail('invalid_request', 400, origin);
  }
  const entries: { field: string; chapter: number; value: string;
                   data: JsonRecord }[] = [];
  const seen = new Set<string>();
  for (const raw of body.entries as unknown[]) {
    const e = raw as JsonRecord;
    const field = typeof e?.field_key === 'string' ? e.field_key : '';
    const chapter = SNACK_FIELD_CHAPTER.get(field);
    if (chapter === undefined || seen.has(field) ||
        typeof e.value !== 'string' || e.value.length > MAX_VALUE_CHARS) {
      return fail('invalid_request', 400, origin);
    }
    const data = e.data === undefined ? {} : e.data;
    if (!data || typeof data !== 'object' || Array.isArray(data) ||
        JSON.stringify(data).length > 4000) {
      return fail('invalid_request', 400, origin);
    }
    seen.add(field);
    entries.push({ field, chapter, value: e.value.trim(), data: data as JsonRecord });
  }

  // Gerbang bab berbayar + berurutan untuk isian terisi; kosong = hapus,
  // selalu boleh (termasuk membatalkan verifikasi item pemiliknya).
  const filled = entries.filter((e) => e.value);
  if (filled.some((e) => e.chapter >= FREE_CHAPTERS)) {
    const owned = await ownedBlueprintKeys(gid);
    if (!owned.has(b.key)) return fail('not_owned', 403, origin);
  }
  const maxFilledChapter = Math.max(-1, ...filled.map((e) => e.chapter));
  if (maxFilledChapter >= 1) {
    const state = await learningState(gid, b);
    // Nilai yang sedang disimpan ikut dihitung untuk kolom inti bab
    // sebelumnya bila satu request mengisi lintas bab berurutan.
    for (const e of filled) state.values.set(e.field, e.value);
    const prereq = prerequisiteChapter(b, state, maxFilledChapter);
    if (prereq !== null) {
      return fail('checklist_locked', 409, origin,
        { prerequisite_chapter: prereq + 1 });
    }
  }

  const now = new Date().toISOString();
  const upserts = filled.map((e) => ({
    global_identity_id: gid,
    blueprint_key: b.key,
    blueprint_slug: b.slug,
    field_key: e.field,
    chapter_index: e.chapter,
    value: e.value,
    data: e.data,
    updated_at: now,
  }));
  let savedRows: JsonRecord[] = [];
  if (upserts.length > 0) {
    const res = await serviceRest(
      '/rest/v1/ide_bisnis_worksheet_entries' +
      `?on_conflict=global_identity_id,blueprint_key,field_key&select=${WORKSHEET_COLUMNS}`,
      {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify(upserts),
      },
    );
    if ((res.status !== 200 && res.status !== 201) || !Array.isArray(res.data)) {
      console.error(`ide-bisnis-learning save worksheet gagal: HTTP ${res.status}`);
      return fail('server_error', 500, origin);
    }
    savedRows = res.data as JsonRecord[];
  }

  const cleared = entries.filter((e) => !e.value);
  let deleted = 0;
  if (cleared.length > 0) {
    const q = new URLSearchParams({
      global_identity_id: `eq.${gid}`,
      blueprint_key: `eq.${b.key}`,
      field_key: `in.(${cleared.map((e) => e.field).join(',')})`,
      select: 'field_key',
    });
    const res = await serviceRest(`/rest/v1/ide_bisnis_worksheet_entries?${q}`, {
      method: 'DELETE',
      headers: { Prefer: 'return=representation' },
    });
    if (res.status !== 200 || !Array.isArray(res.data)) {
      console.error(`ide-bisnis-learning hapus worksheet gagal: HTTP ${res.status}`);
      return fail('server_error', 500, origin);
    }
    deleted = res.data.length;
  }

  // Mengosongkan kolom inti membatalkan verifikasi item pemiliknya:
  // checklist tidak boleh tetap selesai dengan data inti bolong.
  const unverified = [...new Set(cleared
    .map((e) => SNACK_REQUIRED_FIELD_ITEM.get(e.field))
    .filter((k): k is string => !!k))];
  if (unverified.length > 0) {
    const q = new URLSearchParams({
      global_identity_id: `eq.${gid}`,
      blueprint_key: `eq.${b.key}`,
      item_key: `in.(${unverified.join(',')})`,
      done: 'eq.true',
    });
    const res = await serviceRest(`/rest/v1/ide_bisnis_progress?${q}`, {
      method: 'PATCH',
      body: JSON.stringify({ done: false, verified_at: null, updated_at: now }),
    });
    if (res.status !== 200 && res.status !== 204) {
      console.error(`ide-bisnis-learning unverify otomatis gagal: HTTP ${res.status}`);
      return fail('server_error', 500, origin);
    }
  }

  return json({
    ok: true,
    saved: savedRows.length,
    deleted,
    unverified_item_keys: unverified,
    worksheet: savedRows.map(publicWorksheet),
  }, 200, origin);
}

async function upsertProgress(
  gid: string,
  b: Blueprint,
  chapter: number,
  item: number,
  itemKey: string,
  done: boolean,
): Promise<JsonRecord> {
  const now = new Date().toISOString();
  const res = await serviceRest(
    '/rest/v1/ide_bisnis_progress' +
    `?on_conflict=global_identity_id,blueprint_key,item_key&select=${PROGRESS_COLUMNS}`,
    {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify({
        global_identity_id: gid,
        blueprint_key: b.key,
        blueprint_slug: b.slug,
        chapter_index: chapter,
        item_index: item,
        item_key: itemKey,
        done,
        verified_at: done ? now : null,
        updated_at: now,
      }),
    },
  );
  if ((res.status !== 200 && res.status !== 201) ||
      !Array.isArray(res.data) || !res.data[0]) {
    throw new Error(`progress upsert failed HTTP ${res.status}`);
  }
  return publicProgress(res.data[0] as JsonRecord);
}

async function verifyChecklist(
  body: JsonRecord,
  gid: string,
  origin: string | null,
  done: boolean,
): Promise<Response> {
  const b = resolveBlueprint(body);
  if (!b) return fail('invalid_request', 400, origin);
  const parsed = parseItem(b, body);
  if (!parsed) return fail('invalid_request', 400, origin);
  const { chapter, item, itemKey } = parsed;

  if (done) {
    // Aksi eksplisit verify saja yang sampai sini. Bab berbayar wajib
    // pesanan terverifikasi; bab gratis tetap berurutan + data inti penuh.
    if (chapter >= FREE_CHAPTERS) {
      const owned = await ownedBlueprintKeys(gid);
      if (!owned.has(b.key)) return fail('not_owned', 403, origin);
    }
    const state = await learningState(gid, b);
    const prereq = prerequisiteChapter(b, state, chapter);
    if (prereq !== null) {
      return fail('checklist_locked', 409, origin,
        { prerequisite_chapter: prereq + 1 });
    }
    if (b.key === 'IB-SNACK-BOX') {
      const required = SNACK_REQUIRED_FIELDS[`${chapter}-${item}`] ?? [];
      const missing = required.filter((f) => !(state.values.get(f) ?? '').trim());
      if (missing.length > 0) {
        return fail('worksheet_incomplete', 409, origin,
          { missing_fields: missing });
      }
    }
  }
  // unverify tanpa gerbang: pemilik selalu bisa membatalkan tanda selesai.
  const progress = await upsertProgress(gid, b, chapter, item, itemKey, done);
  return json({ ok: true, progress }, 200, origin);
}

async function saveTemplateEdit(
  body: JsonRecord,
  gid: string,
  origin: string | null,
): Promise<Response> {
  const target = parseTemplateTarget(body);
  if (!target) return fail('invalid_request', 400, origin);
  const content = parseTemplateEditContent(body.content);
  if (!content) return fail('invalid_request', 400, origin);
  const entitled = await templateEditorBlueprintKeys(gid);
  if (!entitled.has(target.b.key)) {
    return fail('template_not_owned', 403, origin);
  }
  const now = new Date().toISOString();
  const res = await serviceRest(
    '/rest/v1/ide_bisnis_template_edits' +
    '?on_conflict=global_identity_id,blueprint_key,document_id' +
    `&select=${TEMPLATE_EDIT_COLUMNS}`,
    {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify({
        global_identity_id: gid,
        blueprint_key: target.b.key,
        blueprint_slug: target.b.slug,
        document_id: target.documentId,
        content,
        updated_at: now,
      }),
    },
  );
  if ((res.status !== 200 && res.status !== 201) ||
      !Array.isArray(res.data) || !res.data[0]) {
    console.error(`ide-bisnis-learning save template edit gagal: HTTP ${res.status}`);
    return fail('server_error', 500, origin);
  }
  return json({
    ok: true,
    template_edit: publicTemplateEdit(res.data[0] as JsonRecord),
  }, 200, origin);
}

async function resetTemplateEdit(
  body: JsonRecord,
  gid: string,
  origin: string | null,
): Promise<Response> {
  const target = parseTemplateTarget(body);
  if (!target) return fail('invalid_request', 400, origin);
  const entitled = await templateEditorBlueprintKeys(gid);
  if (!entitled.has(target.b.key)) {
    return fail('template_not_owned', 403, origin);
  }
  const q = new URLSearchParams({
    global_identity_id: `eq.${gid}`,
    blueprint_key: `eq.${target.b.key}`,
    document_id: `eq.${target.documentId}`,
    select: 'document_id',
  });
  const res = await serviceRest(`/rest/v1/ide_bisnis_template_edits?${q}`, {
    method: 'DELETE',
    headers: { Prefer: 'return=representation' },
  });
  if (res.status !== 200 || !Array.isArray(res.data)) {
    console.error(`ide-bisnis-learning reset template edit gagal: HTTP ${res.status}`);
    return fail('server_error', 500, origin);
  }
  return json({ ok: true, deleted: res.data.length }, 200, origin);
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (req.method !== 'POST') return fail('method_not_allowed', 405, origin);
  // Origin asing ditolak di server, bukan hanya disembunyikan CORS.
  // Tanpa Origin = server-ke-server website, tetap wajib JWT sesi valid.
  if (origin && !ALLOWED_ORIGINS.includes(origin)) {
    return fail('origin_not_allowed', 403, origin);
  }
  if (!SB_URL || !SB_ANON || !SB_SERVICE) return fail('server_error', 500, origin);

  const auth = req.headers.get('authorization') || '';
  const userJwt = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
  if (!userJwt) return fail('no_session', 401, origin);

  const declared = Number(req.headers.get('content-length') || 0);
  if (declared > MAX_BODY_BYTES) return fail('body_too_large', 413, origin);
  let body: JsonRecord;
  try {
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) return fail('body_too_large', 413, origin);
    body = JSON.parse(text) as JsonRecord;
  } catch {
    return fail('invalid_body', 400, origin);
  }

  try {
    const gid = await sessionGid(userJwt);
    if (!gid) return fail('not_signed_in', 401, origin);
    switch (body.action) {
      case 'get_state': return await getState(body, gid, origin);
      case 'save_worksheet': return await saveWorksheet(body, gid, origin);
      case 'verify_checklist': return await verifyChecklist(body, gid, origin, true);
      case 'unverify_checklist': return await verifyChecklist(body, gid, origin, false);
      case 'save_template_edit': return await saveTemplateEdit(body, gid, origin);
      case 'reset_template_edit': return await resetTemplateEdit(body, gid, origin);
      default: return fail('invalid_request', 400, origin);
    }
  } catch (e) {
    console.error(`ide-bisnis-learning: ${e instanceof Error ? e.message : 'error'}`);
    return fail('server_error', 500, origin);
  }
});
