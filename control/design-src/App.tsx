import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";
import { KopiCms } from "./KopiCms";

type Bootstrap = ApiResponse<typeof api, "controlBootstrap">;
type Row = Record<string, unknown>;
type View =
  | "analitik" | "katalog" | "klien" | "laporan" | "agent" | "pegawai"
  | "kontak" | "konten" | "growup" | "pengaturan" | "sinkronisasi" | "bantuan";

/* ---------- helper data ---------- */
const s = (v: unknown): string =>
  v === null || v === undefined ? "" : typeof v === "string" ? v : String(v);
const n = (v: unknown): number => {
  const x = typeof v === "number" ? v : Number(v);
  return Number.isFinite(x) ? x : 0;
};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const rows = (d: Bootstrap | undefined, table: string): Row[] => d?.data[table] ?? [];
const rp = (v: unknown): string =>
  "Rp" + Math.round(n(v)).toLocaleString("id-ID");
const num = (v: number): string => v.toLocaleString("id-ID");
function fmtDate(v: unknown): string {
  const t = s(v);
  if (!t) return "—";
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return t;
  return d.toLocaleDateString("id-ID", {
    day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta",
  });
}
function fmtDateTime(v: unknown): string {
  const t = s(v);
  if (!t) return "—";
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return t;
  return (
    d.toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: "Asia/Jakarta" }) +
    " · " +
    d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }) +
    " WIB"
  );
}
const initials = (name: string): string =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";
const titleCase = (v: string): string =>
  v.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const displayName = (v: unknown): string => {
  const key = s(v).toLowerCase();
  if (key === "qris") return "QRIS";
  if (key === "kopi-gerobak") return "Kopi Gerobakan";
  return titleCase(s(v));
};

const STATUS_LABELS: Record<string, string> = {
  live: "Tayang",
  ready: "Siap",
  development: "Pengembangan",
  draft: "Draf",
  done: "Selesai",
  error: "Gagal",
  pending: "Menunggu",
  active: "Aktif",
  approved: "Disetujui",
  revoked: "Dicabut",
  belum: "Belum dihubungi",
  menunggu_pembayaran: "Menunggu pembayaran",
  menunggu_verifikasi: "Menunggu verifikasi",
  dibuka: "Dibuka",
  ditutup: "Ditutup",
  draf: "Draf",
  screening: "Seleksi awal",
  wawancara: "Wawancara",
  diterima: "Diterima",
  cuti: "Cuti",
  nonaktif: "Nonaktif",
  dibaca: "Dibaca",
  ditindaklanjuti: "Ditindaklanjuti",
  selesai: "Selesai",
  optout: "Jangan kontak",
  dibalas: "Dibalas",
  berminat: "Berminat",
};

const statusLabel = (status: unknown): string => {
  const value = s(status);
  return value ? (STATUS_LABELS[value.toLowerCase()] ?? titleCase(value)) : "—";
};

function statusChip(status: string): ReactNode {
  const k = status.toLowerCase();
  const tone =
    ["live", "aktif", "active", "terverifikasi", "approved", "dipakai", "done", "tampil", "ready", "terkirim"].includes(k)
      ? "green"
      : ["menunggu_pembayaran", "menunggu_verifikasi", "pending", "draft", "baru", "development", "belum"].includes(k)
        ? "amber"
        : ["error", "batal", "ditolak", "revoked"].includes(k)
          ? "red"
          : "grey";
  return <span className={`chip ${tone}`}>{status ? statusLabel(status) : "Tanpa status"}</span>;
}

/* ---------- ikon garis sederhana ---------- */
const PATHS: Record<string, ReactNode> = {
  analitik: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  katalog: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
  klien: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.4 3.4-5 6.5-5s5.7 1.6 6.5 5M16 5.2a3.5 3.5 0 0 1 0 5.9M17.8 15.3c2 .6 3.3 2.1 3.8 4.7" /></>,
  laporan: <><path d="M6 2.5h8L19 7v14.5H6z" /><path d="M14 2.5V7h5M9.5 16v-3M13 16V9.5M16.5 16v-5" /></>,
  agent: <><rect x="4" y="8" width="16" height="11" rx="3" /><path d="M12 8V4M8.5 4h7" /><circle cx="9" cy="13.5" r="1" fill="currentColor" /><circle cx="15" cy="13.5" r="1" fill="currentColor" /></>,
  pegawai: <><rect x="3" y="7.5" width="18" height="12" rx="2.5" /><path d="M9 7.5V6a3 3 0 0 1 3-3v0a3 3 0 0 1 3 3v1.5M3 13h18" /></>,
  kontak: <><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="m3.5 7 8.5 6 8.5-6" /></>,
  konten: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.7 2.6 4 5.7 4 9s-1.3 6.4-4 9c-2.7-2.6-4-5.7-4-9s1.3-6.4 4-9Z" /></>,
  pengaturan: <><circle cx="12" cy="12" r="3.2" /><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1" /></>,
  sinkron: <><path d="M20 12a8 8 0 1 1-2.3-5.6M20 3.5V8h-4.5" /></>,
  bantuan: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.3A2.6 2.6 0 1 1 12 12.4V14" /><circle cx="12" cy="17.2" r="1" fill="currentColor" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20.5 20.5-4.6-4.6" /></>,
  moon: <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5 5l1.8 1.8M17.2 17.2 19 19M19 5l-1.8 1.8M6.8 17.2 5 19" /></>,
  bell: <><path d="M6 16v-5a6 6 0 1 1 12 0v5l1.5 3h-15Z" /><path d="M10 21a2.2 2.2 0 0 0 4 0" /></>,
  chev: <path d="m9 5 7 7-7 7" />,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5" /><circle cx="12" cy="7.8" r="1" fill="currentColor" /></>,
  check: <><circle cx="12" cy="12" r="9" /><path d="m8.2 12.4 2.6 2.6 5-5.4" /></>,
  send: <><path d="M21 3 10.5 13.5M21 3l-6.8 18-3.7-7.5L3 9.8Z" /></>,
  trophy: <><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0Z" /><path d="M7 5H4a3 3 0 0 0 3.2 4M17 5h3a3 3 0 0 1-3.2 4" /></>,
  box: <><path d="m12 3 8.5 4.5v9L12 21l-8.5-4.5v-9Z" /><path d="m3.5 7.5 8.5 4.5 8.5-4.5M12 12v9" /></>,
  key: <><circle cx="8" cy="15" r="4.5" /><path d="m11.2 11.8 8.3-8.3M16.5 6.5l3 3M13.8 9.2l2.4 2.4" /></>,
  wallet: <><rect x="3" y="6" width="18" height="13" rx="3" /><path d="M3 10h18" /><circle cx="16.8" cy="15" r="1.1" fill="currentColor" /></>,
  wa: <path d="M12 3.5a8.5 8.5 0 0 0-7.3 12.8L3.5 20.5l4.3-1.1A8.5 8.5 0 1 0 12 3.5Z" />,
  dots: <><circle cx="5" cy="12" r="1.6" fill="currentColor" /><circle cx="12" cy="12" r="1.6" fill="currentColor" /><circle cx="19" cy="12" r="1.6" fill="currentColor" /></>,
  x: <path d="M5 5l14 14M19 5L5 19" />,
  growup: <><path d="M5 15c-1.5 1.2-2 5-2 5s3.8-.5 5-2M14 4c3-2 7-2 7-2s0 4-2 7l-8 8H7v-4Z" /><circle cx="15" cy="9" r="2" /></>,
};
function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name] ?? PATHS.info}
    </svg>
  );
}

const MENUS: { id: View; title: string; desc: string; group: "Utama" | "Pengelolaan" }[] = [
  { id: "analitik", title: "Analitik", desc: "Pantau pertumbuhan, antrean tindakan, dan kesehatan ekosistem KasirSolo.", group: "Utama" },
  { id: "katalog", title: "Katalog", desc: "Kelola software, hardware, jasa layanan, lisensi, dan konten blueprint.", group: "Utama" },
  { id: "klien", title: "Klien & Mitra", desc: "Kelola klien, mitra, outreach, referral, dan verifikasi pesanan.", group: "Utama" },
  { id: "laporan", title: "Laporan", desc: "Pantau pendapatan, pembayaran, pencairan, dan dompet mitra.", group: "Utama" },
  { id: "agent", title: "Agent AI", desc: "Tinjau draft, tugas, dan bank materi Agent AI sebelum digunakan.", group: "Pengelolaan" },
  { id: "pegawai", title: "Pegawai", desc: "Kelola tim internal, lowongan, kandidat, dan akses Control.", group: "Pengelolaan" },
  { id: "kontak", title: "Kontak", desc: "Tinjau pesan masuk dan riwayat komunikasi WhatsApp.", group: "Pengelolaan" },
  { id: "konten", title: "Konten Web", desc: "Kelola teks, harga, dan status tampil halaman publik.", group: "Pengelolaan" },
  { id: "growup", title: "Grow Up", desc: "Antrian posting media sosial dan bank materi konten.", group: "Pengelolaan" },
  { id: "pengaturan", title: "Pengaturan", desc: "Atur profil usaha, pembayaran, Otak AI Global, referral, dan keamanan.", group: "Pengelolaan" },
  { id: "sinkronisasi", title: "Status Data", desc: "Periksa data terbaru dan pembaruan operasional.", group: "Pengelolaan" },
  { id: "bantuan", title: "Bantuan", desc: "Panduan singkat untuk bekerja di setiap menu Control.", group: "Pengelolaan" },
];

type Sheet = {
  title: string; sub?: string; icon: string; tone: string;
  wide?: boolean; xl?: boolean; footerNote?: string; hideFooter?: boolean; body: ReactNode;
};

/* ---------- CRUD modul operasional ---------- */
type CrudEntity =
  | "product" | "hardware" | "service" | "license" | "promo"
  | "contact" | "outreach" | "order" | "code" | "payout"
  | "agentDraft" | "agentTask" | "material"
  | "employee" | "jobOpening" | "candidate" | "inboxMessage"
  | "contentSection" | "setting" | "socialPost";

type CrudField = {
  key: string;
  label: string;
  type?: "text" | "textarea" | "number" | "select" | "checkbox" | "checkboxes" | "chips" | "date" | "password";
  format?: "lines" | "comma" | "json";
  options?: { value: string; label: string }[];
  placeholder?: string;
  hint?: string;
  required?: boolean;
  wide?: boolean;
  rows?: number;
  disabledOnEdit?: boolean;
};

type CrudConfig = {
  entity: CrudEntity;
  title: string;
  icon: string;
  tone: string;
  idField: string;
  fields: CrudField[];
  defaults?: Row;
  externalId?: (values: Record<string, unknown>, row: Row | null) => string;
  initialValues?: (row: Row | null) => Record<string, unknown>;
  buildData?: (values: Record<string, unknown>, row: Row | null) => Row;
  deleteLabel?: string;
  deleteActionLabel?: string;
  forceEditTitle?: boolean;
};

const crudOrigin = (row: Row | null | undefined): "local" | "external" =>
  row?._crud_origin === "local" ? "local" : "external";

const newCrudId = (entity: CrudEntity): string =>
  `${entity}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function fieldInitialValue(field: CrudField, row: Row | null, defaults?: Row): unknown {
  const raw = row?.[field.key] ?? defaults?.[field.key];
  if (field.type === "checkbox") return raw === true;
  if (field.type === "checkboxes") return arr(raw).map(s);
  if (field.format === "lines") return arr(raw).map(s).join("\n");
  if (field.format === "comma") return arr(raw).map(s).join(", ");
  if (field.format === "json") return raw === undefined ? "" : JSON.stringify(raw, null, 2);
  if (field.type === "date" && raw) return s(raw).slice(0, 10);
  return raw === null || raw === undefined ? "" : s(raw);
}

function CrudForm({
  config,
  row,
  onDone,
  onCancel,
}: {
  config: CrudConfig;
  row: Row | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState<Record<string, unknown>>(() => {
    if (config.initialValues) return config.initialValues(row);
    const initial: Record<string, unknown> = {};
    for (const field of config.fields) {
      initial[field.key] = fieldInitialValue(field, row, config.defaults);
    }
    return initial;
  });
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isEdit = row !== null || config.forceEditTitle === true;
  const canDelete = row !== null;

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["control-bootstrap"] });

  const save = useMutation({
    mutationFn: async () => {
      const data: Row = { ...(row ?? {}), ...(config.defaults ?? {}) };
      delete data._crud_origin;
      delete data._crud_updated_at;
      if (config.buildData) {
        for (const field of config.fields) {
          const value = values[field.key];
          if (field.required && (value === "" || value === undefined || value === null ||
            (Array.isArray(value) && value.length === 0))) {
            throw new Error(`${field.label} wajib diisi.`);
          }
        }
        Object.assign(data, config.buildData(values, row));
      } else {
        for (const field of config.fields) {
          const value = values[field.key];
          if (field.required && (value === "" || value === undefined || value === null ||
            (Array.isArray(value) && value.length === 0))) {
            throw new Error(`${field.label} wajib diisi.`);
          }
          if (field.type === "checkbox" || field.type === "checkboxes") {
            data[field.key] = value;
          } else if (field.format === "lines") {
            data[field.key] = s(value).split("\n").map((x) => x.trim()).filter(Boolean);
          } else if (field.format === "comma") {
            data[field.key] = s(value).split(",").map((x) => x.trim()).filter(Boolean);
          } else if (field.format === "json") {
            const text = s(value).trim();
            if (!text) data[field.key] = null;
            else {
              try {
                data[field.key] = JSON.parse(text) as unknown;
              } catch {
                throw new Error(`${field.label} belum valid. Periksa tanda kurung, koma, dan tanda kutipnya.`);
              }
            }
          } else if (field.type === "number") {
            data[field.key] = s(value).trim() === "" ? null : Number(value);
            if (data[field.key] !== null && !Number.isFinite(data[field.key] as number)) {
              throw new Error(`${field.label} harus berupa angka.`);
            }
          } else {
            data[field.key] = s(value).trim();
          }
        }
      }
      const externalId = config.externalId
        ? config.externalId(values, row)
        : row
          ? s(row[config.idField])
          : s(data[config.idField]) || newCrudId(config.entity);
      if (!externalId.trim()) throw new Error("Identitas data wajib diisi.");
      data[config.idField] = externalId;
      return api.saveCrudRecord({
        entity: config.entity,
        externalId,
        origin: isEdit ? crudOrigin(row) : "local",
        data,
      });
    },
    onSuccess: async () => {
      await invalidate();
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Data belum bisa disimpan."),
  });

  const remove = useMutation({
    mutationFn: async () => {
      if (!row) return;
      const externalId = config.externalId
        ? config.externalId(values, row)
        : s(row[config.idField]);
      return api.deleteCrudRecord({
        entity: config.entity,
        externalId,
        origin: crudOrigin(row),
      });
    },
    onSuccess: async () => {
      await invalidate();
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Data belum bisa diproses."),
  });

  const setValue = (key: string, value: unknown) =>
    setValues((prev) => ({ ...prev, [key]: value }));

  return (
    <form
      className="crud-form"
      onSubmit={(e) => {
        e.preventDefault();
        setError("");
        save.mutate();
      }}
    >
      <div className="crud-grid">
        {config.fields.map((field) => {
          const value = values[field.key];
          const disabled = Boolean(isEdit && field.disabledOnEdit);
          return (
            <div key={field.key} className={`crud-field${field.wide || field.type === "textarea" ? " wide" : ""}`}>
              <label className="crud-label" htmlFor={`crud-${config.entity}-${field.key}`}>
                {field.label}{field.required ? " *" : ""}
              </label>
              {field.type === "checkbox" ? (
                <button
                  type="button"
                  className={`crud-toggle${value === true ? " on" : ""}`}
                  aria-pressed={value === true}
                  aria-label={field.label}
                  onClick={() => setValue(field.key, value !== true)}
                >
                  <span>{value === true ? "Aktif" : "Nonaktif"}</span>
                  <span className="cms-check-box">{value === true ? "✓" : ""}</span>
                </button>
              ) : field.type === "checkboxes" ? (
                <div className="crud-checks" role="group" aria-label={field.label}>
                  {(field.options ?? []).map((option) => {
                    const selected = arr(value).map(s).includes(option.value);
                    return (
                      <button
                        key={option.value}
                        type="button"
                        className={`crud-check${selected ? " on" : ""}`}
                        aria-pressed={selected}
                        onClick={() => {
                          const current = arr(value).map(s);
                          setValue(
                            field.key,
                            selected
                              ? current.filter((x) => x !== option.value)
                              : [...current, option.value],
                          );
                        }}
                      >
                        {selected ? "✓ " : ""}{option.label}
                      </button>
                    );
                  })}
                </div>
              ) : field.type === "chips" ? (
                <div className="crud-checks" role="group" aria-label={field.label}>
                  {(field.options ?? []).map((option) => {
                    const selected = s(value) === option.value;
                    return (
                      <button key={option.value} type="button"
                        className={`crud-check${selected ? " on" : ""}`} aria-pressed={selected}
                        onClick={() => setValue(field.key, option.value)}>
                        {selected ? "✓ " : ""}{option.label}
                      </button>
                    );
                  })}
                </div>
              ) : field.type === "select" ? (
                <select
                  id={`crud-${config.entity}-${field.key}`}
                  className="form-input"
                  aria-label={field.label}
                  value={s(value)}
                  disabled={disabled}
                  onChange={(e) => setValue(field.key, e.target.value)}
                >
                  <option value="">Pilih {field.label.toLowerCase()}</option>
                  {(field.options ?? []).map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              ) : field.type === "textarea" ? (
                <textarea
                  id={`crud-${config.entity}-${field.key}`}
                  className="form-input"
                  aria-label={field.label}
                  value={s(value)}
                  placeholder={field.placeholder}
                  rows={field.rows ?? 4}
                  disabled={disabled}
                  onChange={(e) => setValue(field.key, e.target.value)}
                />
              ) : (
                <input
                  id={`crud-${config.entity}-${field.key}`}
                  className="form-input"
                  aria-label={field.label}
                  type={field.type === "number" ? "number" : field.type === "date" ? "date" : field.type === "password" ? "password" : "text"}
                  value={s(value)}
                  placeholder={field.placeholder}
                  disabled={disabled}
                  onChange={(e) => setValue(field.key, e.target.value)}
                />
              )}
              {field.hint && <span className="crud-hint">{field.hint}</span>}
            </div>
          );
        })}
      </div>

      {error && <div className="crud-error" role="alert">{error}</div>}

      <div className="crud-actions">
        {canDelete && !confirmDelete && (
          <button
            type="button"
            className="btn ghost"
            style={{ color: "var(--red)" }}
            onClick={() => setConfirmDelete(true)}
          >
            {config.deleteActionLabel ?? "Hapus"}
          </button>
        )}
        {canDelete && confirmDelete && (
          <span className="crud-delete-confirm">
            {config.deleteLabel ?? "Hapus data ini?"}
            <button
              type="button"
              className="btn danger small"
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
            >
              {remove.isPending ? "Memproses…" : `Ya, ${(config.deleteActionLabel ?? "hapus").toLowerCase()}`}
            </button>
            <button type="button" className="btn ghost small" onClick={() => setConfirmDelete(false)}>
              Batal
            </button>
          </span>
        )}
        <span className="spacer" />
        <button type="button" className="btn ghost" onClick={onCancel}>Batal</button>
        <button type="submit" className="btn" disabled={save.isPending || remove.isPending}>
          {save.isPending ? "Menyimpan…" : isEdit ? "Simpan perubahan" : "Tambah data"}
        </button>
      </div>
    </form>
  );
}

function QuickCrudButton({
  entity,
  row,
  data,
  label,
  tone = "",
  onDone,
}: {
  entity: CrudEntity;
  row: Row;
  data: Row;
  label: string;
  tone?: string;
  onDone?: () => void;
}) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const idField = entity === "contact" ? "identity_key" : entity === "contentSection" || entity === "setting" ? "key" : "id";
  const mutation = useMutation({
    mutationFn: () =>
      api.saveCrudRecord({
        entity,
        externalId: s(row[idField]),
        origin: crudOrigin(row),
        data: { ...row, ...data },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["control-bootstrap"] });
      onDone?.();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Perubahan belum bisa disimpan."),
  });
  return (
    <>
      <button
        type="button"
        className={`mini-btn ${tone}`}
        disabled={mutation.isPending}
        onClick={() => {
          setError("");
          mutation.mutate();
        }}
      >
        {mutation.isPending ? "Menyimpan…" : label}
      </button>
      {error && <span className="chip red">{error}</span>}
    </>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [view, setView] = useState<View>("analitik");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    try {
      const saved = localStorage.getItem("control-theme");
      if (saved === "dark" || saved === "light") return saved;
    } catch { /* abaikan */ }
    return typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches
      ? "dark" : "light";
  });
  const [query, setQuery] = useState("");
  const [mobileSearch, setMobileSearch] = useState(false);
  const [showLainnya, setShowLainnya] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem("control-theme", theme); } catch { /* abaikan */ }
  }, [theme]);

  const boot = useQuery({
    queryKey: ["control-bootstrap"],
    queryFn: () => api.controlBootstrap({}),
    staleTime: 60_000,
    retry: 1,
  });
  const data = boot.data;
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["control-bootstrap"] });

  const counts = useMemo(() => {
    const orders = rows(data, "ide_bisnis_orders");
    const drafts = rows(data, "agent_outputs").filter((r) => s(r.status) === "draft").length;
    const pendingOrders = orders.filter((r) =>
      ["menunggu_pembayaran", "menunggu_verifikasi"].includes(s(r.status))).length;
    return { drafts, pendingOrders };
  }, [data]);

  const badge = (id: View): number =>
    id === "klien" ? counts.pendingOrders : id === "agent" ? counts.drafts : 0;

  const go = (v: View) => {
    setView(v);
    setShowLainnya(false);
    setQuery("");
    window.scrollTo({ top: 0 });
  };

  if (boot.isPending) {
    return (
      <div className="loading">
        <div>
          <div className="spinner" />
          <b style={{ color: "var(--ink)" }}>Memuat Kasol Control…</b>
          <p>Menyiapkan katalog, klien, mitra, outreach, lisensi, laporan, dan Agent AI.</p>
        </div>
      </div>
    );
  }
  if (boot.isError || !data) {
    return (
      <div className="loading">
        <div className="empty" style={{ maxWidth: 480 }}>
          <b>Kasol Control belum bisa dimuat</b>
          <p>{boot.error instanceof Error ? boot.error.message : "Koneksi ke sistem Control terputus. Periksa jaringan lalu coba lagi."}</p>
          <p style={{ marginTop: 14 }}>
            <button className="btn" onClick={refresh}>Coba muat ulang</button>
          </p>
        </div>
      </div>
    );
  }

  const menu = MENUS.find((m) => m.id === view) ?? MENUS[0]!;
  const totalRows = data.tables.reduce((sum, t) => sum + t.count, 0);
  const failedTables = data.tables.filter((t) => !t.ok);

  const openSupabasePanel = () =>
    setSheet({
      title: data.ok ? "Data terbaru" : "Data terbaru sebagian",
      sub: `Terakhir diperiksa ${fmtDateTime(data.fetchedAt)}`,
      icon: "sinkron",
      tone: data.ok ? "green" : "amber",
      wide: true,
      body: (
        <div>
          <p style={{ marginTop: 0, color: "var(--muted)", fontSize: 13.5, lineHeight: 1.55 }}>
            {num(totalRows)} data operasional termuat dari {data.tables.filter((t) => t.ok).length} sumber.
            Seluruh angka, badge, dan antrean tindakan di Control mengikuti data terbaru ini.
          </p>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Sumber data</th><th style={{ textAlign: "right" }}>Data</th><th>Status</th></tr></thead>
              <tbody>
                {data.tables.map((t) => (
                  <tr key={t.name}>
                    <td><b>{t.label}</b></td>
                    <td style={{ textAlign: "right", fontWeight: 800 }}>{num(t.count)}</td>
                    <td>{t.ok ? <span className="chip green">Terbaru</span> : <span className="chip red">Belum terhubung</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p style={{ marginTop: 16 }}>
            <button className="btn" onClick={() => { refresh(); setSheet(null); }}>
              <Icon name="sinkron" size={17} /> Muat ulang data
            </button>
          </p>
        </div>
      ),
    });

  const openCrud = (config: CrudConfig, row: Row | null = null) => {
    setSheet({
      title: `${row || config.forceEditTitle ? "Ubah" : "Tambah"} ${config.title}`,
      sub: row || config.forceEditTitle
        ? "Perubahan langsung tercermin di seluruh Control setelah disimpan."
        : "Data baru langsung tampil di modul terkait setelah disimpan.",
      icon: config.icon,
      tone: config.tone,
      wide: true,
      footerNote: "Kasol Control · Data operasional",
      body: (
        <CrudForm
          config={config}
          row={row}
          onDone={() => setSheet(null)}
          onCancel={() => setSheet(null)}
        />
      ),
    });
  };

  const ctx: Ctx = { data, go, open: setSheet, refresh, badge, crud: openCrud, close: () => setSheet(null) };

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-mark" src="assets/logo.png" alt="Logo Kasol" />
          <div><b>Kasol Control</b><span>Pusat kendali KasirSolo</span></div>
        </div>
        {(["Utama", "Pengelolaan"] as const).map((group) => (
          <div key={group}>
            <div className="nav-group">{group.toUpperCase()}</div>
            {MENUS.filter((m) => m.group === group).map((m) => (
              <button key={m.id} className={`nav-item${view === m.id ? " on" : ""}`} onClick={() => go(m.id)}>
                <Icon name={m.id} size={20} /> {m.title}
                {badge(m.id) > 0 && <span className="nav-badge">{badge(m.id)}</span>}
              </button>
            ))}
          </div>
        ))}
        <div className="side-foot">
          <div className="side-user">
            <div className="avatar">AM</div>
            <div><b>Admin Kasol</b><span>Pengelola Control</span></div>
            <button className="mini-btn" style={{marginLeft:"auto"}} onClick={() => void api.adminLogout()}>Keluar</button>
          </div>
        </div>
      </aside>

      <main className="main">
        <div className="topbar">
          <div>
            <h1>{menu.title}</h1>
            <div className="sub">{menu.desc}</div>
          </div>
          <div className="top-actions">
            <label className="searchbox">
              <Icon name="search" size={18} />
              <input aria-label="Cari klien, pesanan, produk, lisensi, mitra"
                placeholder="Cari klien, pesanan, produk, lisensi, mitra…"
                value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <button className={`supa-pill${data.ok ? "" : " bad"}`} onClick={openSupabasePanel}
              aria-label="Status sistem dan jumlah data">
              <span className="pulse" />
              <span className="supa-label">
                {data.ok ? "Data terbaru" : "Data terbaru sebagian"} · {num(totalRows)} data
              </span>
            </button>
            <button className="icon-btn mobile-only" aria-label="Cari" onClick={() => setMobileSearch((v) => !v)}>
              <Icon name="search" size={19} />
            </button>
            <button className="icon-btn" aria-label={theme === "dark" ? "Mode terang" : "Mode gelap"}
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
              <Icon name={theme === "dark" ? "sun" : "moon"} size={19} />
            </button>
            <button className="icon-btn" aria-label="Perlu tindakan" onClick={() => go("analitik")}>
              <Icon name="bell" size={19} />
              {(counts.pendingOrders + counts.drafts) > 0 && <span className="dot" />}
            </button>
          </div>
        </div>

        {mobileSearch && (
          <label className="searchbox" style={{ display: "flex", minWidth: 0, marginBottom: 14 }}>
            <Icon name="search" size={18} />
            <input aria-label="Cari" placeholder="Cari klien, produk, mitra, outreach…"
              value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
          </label>
        )}

        {query.trim() ? (
          <SearchResults ctx={ctx} query={query.trim()} />
        ) : (
          <>
            {failedTables.length > 0 && (
              <div className="strip" role="alert">
                <div className="strip-ico"><Icon name="info" /></div>
                <div>
                  <b>{failedTables.length} sumber data belum termuat.</b>{" "}
                  Sebagian layar mungkin belum menampilkan informasi terbaru. Muat ulang untuk mencoba lagi.{" "}
                  <button className="btn ghost" style={{ height: 34 }} onClick={refresh}>Muat ulang</button>
                </div>
              </div>
            )}
            {view === "analitik" && <Analitik ctx={ctx} />}
            {view === "katalog" && <Katalog ctx={ctx} />}
            {view === "klien" && <Klien ctx={ctx} />}
            {view === "laporan" && <Laporan ctx={ctx} />}
            {view === "agent" && <AgentAI ctx={ctx} />}
            {view === "pegawai" && <Pegawai ctx={ctx} />}
            {view === "kontak" && <Kontak ctx={ctx} />}
            {view === "konten" && <Konten ctx={ctx} />}
            {view === "growup" && <GrowUp ctx={ctx} />}
            {view === "pengaturan" && <Pengaturan ctx={ctx} />}
            {view === "sinkronisasi" && <Sinkronisasi ctx={ctx} onPanel={openSupabasePanel} />}
            {view === "bantuan" && <Bantuan ctx={ctx} />}
          </>
        )}
      </main>

      <nav className="bottom-nav" aria-label="Navigasi utama">
        {MENUS.slice(0, 4).map((m) => (
          <button key={m.id} className={view === m.id ? "on" : ""} onClick={() => go(m.id)}>
            <Icon name={m.id} size={21} /> {m.title}
            {badge(m.id) > 0 && <span className="nav-badge">{badge(m.id)}</span>}
          </button>
        ))}
        <button className={MENUS.slice(4).some((m) => m.id === view) ? "on" : ""}
          onClick={() => setShowLainnya(true)}>
          <Icon name="dots" size={21} /> Lainnya
          {counts.drafts > 0 && <span className="nav-badge">{counts.drafts}</span>}
        </button>
      </nav>

      {showLainnya && (
        <div className="overlay" onClick={() => setShowLainnya(false)}>
          <div className="sheet" role="dialog" aria-label="Menu pengelolaan" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <div className="qico blue"><Icon name="dots" /></div>
              <div><h2>Pengelolaan</h2><div className="sub">Menu Control lainnya</div></div>
            </div>
            <div className="sheet-body" style={{ paddingBottom: 18 }}>
              {MENUS.slice(4).map((m) => (
                <button key={m.id} className="row-item" onClick={() => go(m.id)}>
                  <span className="qico blue"><Icon name={m.id} /></span>
                  <span className="row-main"><b>{m.title}</b><span>{m.desc}</span></span>
                  {badge(m.id) > 0 && <span className="chip red">{badge(m.id)}</span>}
                  <span className="chev"><Icon name="chev" size={18} /></span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {sheet && (
        <div className="overlay" onClick={() => setSheet(null)}>
          <div className={`sheet${sheet.xl ? " xl" : sheet.wide ? " wide" : ""}`} role="dialog" aria-label={sheet.title}
            onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <div className={`qico ${sheet.tone}`}><Icon name={sheet.icon} /></div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <h2>{sheet.title}</h2>
                {sheet.sub && <div className="sub">{sheet.sub}</div>}
              </div>
              <button className="icon-btn" aria-label="Tutup" onClick={() => setSheet(null)}>
                <Icon name="x" size={18} />
              </button>
            </div>
            <div className="sheet-body">{sheet.body}</div>
            {!sheet.hideFooter && (<div className="sheet-foot">
              <span className="ro-chip" style={{ marginRight: "auto" }}>
                {sheet.footerNote ?? "Kasol Control · Data operasional"}
              </span>
              <button className="btn ghost" onClick={() => setSheet(null)}>Tutup</button>
            </div>)}
          </div>
        </div>
      )}
    </div>
  );
}

type Ctx = {
  data: Bootstrap;
  go: (v: View) => void;
  open: (sheet: Sheet) => void;
  refresh: () => void;
  badge: (id: View) => number;
  crud: (config: CrudConfig, row?: Row | null) => void;
  close: () => void;
};

const opts = (...values: [string, string][]): { value: string; label: string }[] =>
  values.map(([value, label]) => ({ value, label }));

const productConfig = (): CrudConfig => ({
  entity: "product", title: "Produk Software", icon: "katalog", tone: "orange", idField: "id",
  defaults: { status: "development", visible: true, active: true, order_index: 99 },
  fields: [
    { key: "name", label: "Nama produk", required: true },
    { key: "app_type", label: "Kode aplikasi", required: true, placeholder: "mis. kaki5" },
    { key: "tagline", label: "Tagline", wide: true },
    { key: "description", label: "Deskripsi", type: "textarea", rows: 4 },
    { key: "price_label", label: "Harga tampil", placeholder: "mis. Rp499.000" },
    { key: "price_before_label", label: "Harga coret", placeholder: "mis. Rp799.000" },
    { key: "status", label: "Status produk", type: "select", options: opts(["live", "Tayang"], ["ready", "Siap"], ["development", "Pengembangan"], ["draft", "Draf"]) },
    { key: "kode_produk", label: "Kode produk" },
    { key: "tx_quota", label: "Kuota transaksi", type: "number" },
    { key: "max_devices", label: "Maksimum perangkat", type: "number" },
    { key: "max_users", label: "Maksimum pengguna", type: "number" },
    { key: "order_index", label: "Urutan tampil", type: "number" },
    { key: "features", label: "Fitur utama", type: "textarea", format: "lines", hint: "Satu fitur per baris.", rows: 5 },
    { key: "store_url", label: "Tautan toko" },
    { key: "vercel_url", label: "Tautan aplikasi" },
    { key: "visible", label: "Tampil di katalog", type: "checkbox" },
    { key: "active", label: "Produk aktif", type: "checkbox" },
  ],
  deleteLabel: "Hapus produk ini dari katalog?",
});

const hardwareConfig = (): CrudConfig => ({
  entity: "hardware", title: "Hardware", icon: "box", tone: "amber", idField: "id",
  fields: [
    { key: "name", label: "Nama hardware", required: true },
    { key: "category", label: "Kategori" },
    { key: "desc", label: "Deskripsi", type: "textarea", rows: 4 },
    { key: "price", label: "Harga (Rp)", type: "number", required: true },
    { key: "tag", label: "Label promosi" },
    { key: "weight", label: "Berat" },
    { key: "dimensions", label: "Dimensi" },
    { key: "specs", label: "Spesifikasi", type: "textarea", format: "lines", hint: "Satu spesifikasi per baris.", rows: 5 },
    { key: "inBox", label: "Isi paket", type: "textarea", format: "lines", hint: "Satu item per baris.", rows: 4 },
  ],
  deleteLabel: "Hapus hardware ini dari katalog?",
});

const serviceConfig = (): CrudConfig => ({
  entity: "service", title: "Jasa Layanan", icon: "pegawai", tone: "green", idField: "id",
  fields: [
    { key: "title", label: "Nama layanan", required: true },
    { key: "subtitle", label: "Kategori layanan" },
    { key: "desc", label: "Ruang lingkup layanan", type: "textarea", rows: 6, required: true },
  ],
  deleteLabel: "Hapus jasa layanan ini?",
});

const licenseConfig = (product?: Row): CrudConfig => ({
  entity: "license", title: "Lisensi", icon: "key", tone: "blue", idField: "id",
  defaults: { app_type: s(product?.app_type), product_id: s(product?.id), status: "active", plan: "standar" },
  fields: [
    { key: "app_type", label: "Kode aplikasi", required: true },
    { key: "plan", label: "Paket lisensi", required: true },
    { key: "outlet_ref", label: "Outlet / referensi" },
    { key: "status", label: "Status lisensi", type: "select", options: opts(["active", "Aktif"], ["pending", "Menunggu"], ["revoked", "Dicabut"], ["expired", "Kedaluwarsa"]) },
    { key: "max_devices", label: "Maksimum perangkat", type: "number" },
    { key: "expires_at", label: "Berakhir pada", type: "date" },
    { key: "current_serial_masked", label: "Serial tersamar", placeholder: "••••1234" },
  ],
  deleteLabel: "Hapus lisensi ini?",
});

const promoConfig = (): CrudConfig => ({
  entity: "promo", title: "Promo Ide Bisnis", icon: "wallet", tone: "amber", idField: "id",
  defaults: { status: "aktif", discount_type: "percent" },
  fields: [
    { key: "name", label: "Nama promo", required: true },
    { key: "code", label: "Kode promo" },
    { key: "description", label: "Keterangan promo", type: "textarea", rows: 3 },
    { key: "discount_type", label: "Jenis diskon", type: "select", options: opts(["percent", "Persen"], ["nominal", "Nominal rupiah"]) },
    { key: "discount_value", label: "Nilai diskon", type: "number" },
    { key: "status", label: "Status promo", type: "select", options: opts(["aktif", "Aktif"], ["draft", "Draf"], ["nonaktif", "Nonaktif"]) },
    { key: "starts_at", label: "Mulai", type: "date" },
    { key: "ends_at", label: "Berakhir", type: "date" },
  ],
  deleteLabel: "Hapus promo ini?",
});

const contactConfig = (): CrudConfig => ({
  entity: "contact", title: "Kontak Klien & Mitra", icon: "klien", tone: "blue", idField: "identity_key",
  defaults: { kinds: ["klien"], status_klien: "baru", status_mitra: "aktif", tier_mitra: "bronze" },
  fields: [
    { key: "nama", label: "Nama kontak", required: true },
    { key: "wa", label: "Nomor WhatsApp", required: true, placeholder: "08…" },
    { key: "kota", label: "Kota / kabupaten" },
    { key: "provinsi", label: "Provinsi" },
    { key: "kinds", label: "Peran kontak", type: "checkboxes", options: opts(["klien", "Klien"], ["mitra", "Mitra"]), required: true },
    { key: "tier_mitra", label: "Tier mitra", type: "chips", options: opts(["bronze", "Bronze"], ["silver", "Silver"], ["gold", "Gold"]) },
    { key: "status_klien", label: "Status klien", type: "select", options: opts(["baru", "Baru"], ["aktif", "Aktif"], ["dihubungi", "Dihubungi"], ["tertarik", "Tertarik"], ["menunggu_verifikasi", "Menunggu verifikasi"], ["batal", "Batal"], ["arsip", "Arsip"]) },
    { key: "status_mitra", label: "Status mitra", type: "select", options: opts(["aktif", "Aktif"], ["pending", "Menunggu"], ["nonaktif", "Nonaktif"]) },
    { key: "app_types", label: "Aplikasi terkait", format: "comma", placeholder: "kaki5, rosok", hint: "Pisahkan dengan koma.", wide: true },
  ],
  deleteLabel: "Arsipkan kontak ini? Klien diarsipkan dan mitra dinonaktifkan; lisensi, pesanan, dan riwayat tetap tersimpan dan bisa dipulihkan.",
  deleteActionLabel: "Arsipkan",
});

const outreachConfig = (): CrudConfig => ({
  entity: "outreach", title: "Kontak Outreach", icon: "send", tone: "amber", idField: "id",
  defaults: { status: "belum", source: "manual", sent_count: 0 },
  fields: [
    { key: "nama", label: "Nama usaha", required: true },
    { key: "nomor_wa", label: "Nomor WhatsApp", required: true, placeholder: "08…" },
    { key: "kategori", label: "Kategori usaha" },
    { key: "status", label: "Status tindak lanjut", type: "select", options: opts(["belum", "Belum dihubungi"], ["terkirim", "Terkirim"], ["dibalas", "Dibalas"], ["berminat", "Berminat"], ["optout", "Jangan kontak"]) },
    { key: "alamat", label: "Alamat", type: "textarea", rows: 3 },
    { key: "catatan", label: "Catatan", type: "textarea", rows: 3 },
    { key: "source", label: "Sumber kontak" },
  ],
  deleteLabel: "Hapus kontak outreach ini?",
});

const orderConfig = (): CrudConfig => ({
  entity: "order", title: "Pesanan Ide Bisnis", icon: "wallet", tone: "green", idField: "id",
  defaults: { status: "menunggu_pembayaran", payment_method: "qris" },
  fields: [
    { key: "buyer_name", label: "Nama pembeli", required: true },
    { key: "buyer_wa", label: "WhatsApp pembeli", required: true },
    { key: "blueprint_slug", label: "Blueprint", required: true, placeholder: "kopi-gerobak" },
    { key: "package_key", label: "Paket", required: true, placeholder: "blueprint / bundle / template" },
    { key: "amount", label: "Nominal (Rp)", type: "number", required: true },
    { key: "payment_method", label: "Metode pembayaran", type: "select", options: opts(["qris", "QRIS"], ["transfer", "Transfer bank"]) },
    { key: "status", label: "Status pesanan", type: "select", options: opts(["menunggu_pembayaran", "Menunggu pembayaran"], ["menunggu_verifikasi", "Menunggu verifikasi"], ["terverifikasi", "Terverifikasi"], ["ditolak", "Ditolak"], ["batal", "Batal"]) },
    { key: "referral_code", label: "Kode referral" },
    { key: "note", label: "Catatan", type: "textarea", rows: 3 },
  ],
  deleteLabel: "Hapus pesanan ini?",
});

const codeConfig = (): CrudConfig => ({
  entity: "code", title: "Kode Diskon & Referral", icon: "key", tone: "orange", idField: "id",
  defaults: { kind: "discount", discount_type: "percent", status: "aktif" },
  fields: [
    { key: "code_masked", label: "Kode", required: true, hint: "Kode ditampilkan tersamar di daftar." },
    { key: "kind", label: "Jenis kode", type: "select", options: opts(["discount", "Diskon"], ["license", "Lisensi"], ["referral", "Referral"]) },
    { key: "app_type", label: "Kode aplikasi", placeholder: "Kosongkan untuk semua aplikasi" },
    { key: "discount_type", label: "Jenis diskon", type: "select", options: opts(["percent", "Persen"], ["nominal", "Nominal rupiah"]) },
    { key: "discount_value", label: "Nilai diskon", type: "number" },
    { key: "discount_max_uses", label: "Maksimum pemakaian", type: "number" },
    { key: "grant_plan", label: "Paket yang diberikan" },
    { key: "status", label: "Status kode", type: "select", options: opts(["aktif", "Aktif"], ["nonaktif", "Nonaktif"], ["kedaluwarsa", "Kedaluwarsa"]) },
    { key: "expires_at", label: "Berakhir pada", type: "date" },
  ],
  deleteLabel: "Hapus kode ini?",
});

const payoutConfig = (): CrudConfig => ({
  entity: "payout", title: "Pencairan Mitra", icon: "wallet", tone: "amber", idField: "id",
  defaults: { status: "pending", payout_type: "transfer" },
  fields: [
    { key: "amount_rupiah", label: "Nominal pencairan (Rp)", type: "number", required: true },
    { key: "points_used", label: "Poin digunakan", type: "number" },
    { key: "bank_name", label: "Bank tujuan" },
    { key: "payout_type", label: "Jenis pencairan", type: "select", options: opts(["transfer", "Transfer bank"], ["ewallet", "E-wallet"], ["tunai", "Tunai"]) },
    { key: "status", label: "Status pencairan", type: "select", options: opts(["pending", "Menunggu"], ["approved", "Disetujui"], ["paid", "Dibayar"], ["ditolak", "Ditolak"]) },
    { key: "admin_note", label: "Catatan admin", type: "textarea", rows: 3 },
  ],
  deleteLabel: "Hapus catatan pencairan ini?",
});

const agentDraftConfig = (): CrudConfig => ({
  entity: "agentDraft", title: "Draft Agent AI", icon: "agent", tone: "blue", idField: "id",
  defaults: { status: "draft", agent: "manual", jenis: "konten" },
  fields: [
    { key: "judul", label: "Judul draft", required: true, wide: true },
    { key: "agent", label: "Agent" },
    { key: "jenis", label: "Jenis draft" },
    { key: "model", label: "Model AI" },
    { key: "status", label: "Status draft", type: "select", options: opts(["draft", "Draf"], ["approved", "Disetujui"], ["dipakai", "Dipakai"], ["ditolak", "Ditolak"]) },
    { key: "isi", label: "Isi draft", type: "textarea", rows: 10, required: true },
    { key: "review_note", label: "Catatan tinjauan", type: "textarea", rows: 3 },
  ],
  deleteLabel: "Hapus draft Agent AI ini?",
});

const agentTaskConfig = (): CrudConfig => ({
  entity: "agentTask", title: "Tugas Agent AI", icon: "agent", tone: "blue", idField: "id",
  defaults: { status: "pending", priority: "normal", attempts: 0, max_attempts: 3 },
  fields: [
    { key: "agent", label: "Agent", required: true },
    { key: "tipe", label: "Jenis tugas", required: true },
    { key: "status", label: "Status tugas", type: "select", options: opts(["pending", "Menunggu"], ["running", "Berjalan"], ["done", "Selesai"], ["error", "Gagal"], ["batal", "Batal"]) },
    { key: "priority", label: "Prioritas", type: "select", options: opts(["rendah", "Rendah"], ["normal", "Normal"], ["tinggi", "Tinggi"]) },
    { key: "max_attempts", label: "Maksimum percobaan", type: "number" },
    { key: "last_error", label: "Catatan kendala", type: "textarea", rows: 3 },
  ],
  deleteLabel: "Hapus tugas Agent AI ini?",
});

const materialConfig = (): CrudConfig => ({
  entity: "material", title: "Bank Materi", icon: "konten", tone: "green", idField: "id",
  defaults: { dipakai: false },
  fields: [
    { key: "judul", label: "Judul materi", required: true, wide: true },
    { key: "kategori", label: "Kategori" },
    { key: "platform", label: "Platform" },
    { key: "dipakai", label: "Sudah dipakai", type: "checkbox" },
  ],
  deleteLabel: "Hapus materi ini dari bank materi?",
});

const employeeConfig = (): CrudConfig => ({
  entity: "employee", title: "Pegawai", icon: "pegawai", tone: "blue", idField: "id",
  defaults: { status: "aktif", peran: "operator" },
  fields: [
    { key: "nama", label: "Nama pegawai", required: true },
    { key: "jabatan", label: "Jabatan", required: true },
    { key: "departemen", label: "Departemen" },
    { key: "peran", label: "Peran akses Control", type: "select", options: opts(["pemilik", "Pemilik"], ["admin", "Admin"], ["operator", "Operator"], ["viewer", "Pengamat"]) },
    { key: "no_whatsapp", label: "Nomor WhatsApp" },
    { key: "email", label: "Email" },
    { key: "status", label: "Status pegawai", type: "select", options: opts(["aktif", "Aktif"], ["cuti", "Cuti"], ["nonaktif", "Nonaktif"]) },
    { key: "tanggal_mulai", label: "Tanggal mulai", type: "date" },
    { key: "catatan", label: "Catatan", type: "textarea", rows: 3 },
  ],
  deleteLabel: "Hapus pegawai ini dari tim internal?",
});

const jobOpeningConfig = (): CrudConfig => ({
  entity: "jobOpening", title: "Lowongan", icon: "pegawai", tone: "amber", idField: "id",
  defaults: { status: "dibuka", tipe: "penuh_waktu" },
  fields: [
    { key: "judul", label: "Judul lowongan", required: true },
    { key: "departemen", label: "Departemen" },
    { key: "lokasi", label: "Lokasi kerja" },
    { key: "tipe", label: "Jenis pekerjaan", type: "select", options: opts(["penuh_waktu", "Penuh waktu"], ["paruh_waktu", "Paruh waktu"], ["kontrak", "Kontrak"], ["magang", "Magang"]) },
    { key: "status", label: "Status lowongan", type: "select", options: opts(["dibuka", "Dibuka"], ["draf", "Draf"], ["ditutup", "Ditutup"]) },
    { key: "deskripsi", label: "Deskripsi pekerjaan", type: "textarea", rows: 5 },
  ],
  deleteLabel: "Hapus lowongan ini?",
});

const candidateConfig = (): CrudConfig => ({
  entity: "candidate", title: "Kandidat", icon: "klien", tone: "green", idField: "id",
  defaults: { status: "baru" },
  fields: [
    { key: "nama", label: "Nama kandidat", required: true },
    { key: "posisi", label: "Posisi dilamar", required: true },
    { key: "no_whatsapp", label: "Nomor WhatsApp" },
    { key: "email", label: "Email" },
    { key: "status", label: "Tahap rekrutmen", type: "select", options: opts(["baru", "Baru"], ["screening", "Seleksi awal"], ["wawancara", "Wawancara"], ["diterima", "Diterima"], ["ditolak", "Ditolak"]) },
    { key: "catatan", label: "Catatan penilaian", type: "textarea", rows: 4 },
  ],
  deleteLabel: "Hapus kandidat ini?",
});

const inboxConfig = (): CrudConfig => ({
  entity: "inboxMessage", title: "Pesan Masuk", icon: "kontak", tone: "blue", idField: "id",
  defaults: { status: "baru", sumber: "formulir web" },
  fields: [
    { key: "nama", label: "Nama pengirim", required: true },
    { key: "no_whatsapp", label: "Nomor WhatsApp" },
    { key: "email", label: "Email" },
    { key: "subjek", label: "Subjek pesan", required: true, wide: true },
    { key: "pesan", label: "Isi pesan", type: "textarea", rows: 6, required: true },
    { key: "status", label: "Status tindak lanjut", type: "select", options: opts(["baru", "Baru"], ["dibaca", "Dibaca"], ["ditindaklanjuti", "Ditindaklanjuti"], ["selesai", "Selesai"]) },
    { key: "sumber", label: "Sumber pesan" },
  ],
  deleteLabel: "Hapus pesan masuk ini?",
});

const contentSectionConfig = (): CrudConfig => ({
  entity: "contentSection", title: "Bagian Konten Web", icon: "konten", tone: "green", idField: "key",
  fields: [
    { key: "key", label: "Kode bagian", required: true, disabledOnEdit: true, placeholder: "mis. testimonials", hint: "Kode bagian tidak diubah setelah dibuat." },
    { key: "value", label: "Isi bagian", type: "textarea", format: "json", rows: 14, required: true, hint: "Isi mengikuti struktur bagian konten yang sudah ada." },
  ],
  deleteLabel: "Hapus bagian konten web ini?",
});

function settingConfig(
  key: string,
  title: string,
  icon: string,
  tone: string,
  fields: CrudField[],
  initial: Record<string, unknown>,
  buildValue: (values: Record<string, unknown>) => unknown,
  forceEditTitle = true,
): CrudConfig {
  return {
    entity: "setting",
    title,
    icon,
    tone,
    idField: "key",
    fields,
    externalId: () => key,
    initialValues: () => initial,
    buildData: (values) => ({ key, value: buildValue(values) }),
    deleteLabel: `Hapus pengaturan ${title.toLowerCase()} ini?`,
    forceEditTitle,
  };
}

/* ---------- Analitik ---------- */
function Analitik({ ctx }: { ctx: Ctx }) {
  const [range, setRange] = useState<7 | 30>(30);
  const d = ctx.data;
  const products = rows(d, "products");
  const clients = rows(d, "clients");
  const licenses = rows(d, "licenses");
  const orders = rows(d, "ide_bisnis_orders");
  const outreach = rows(d, "outreach_contacts");
  const drafts = rows(d, "agent_outputs").filter((r) => s(r.status) === "draft");
  const pendingOrders = orders.filter((r) =>
    ["menunggu_pembayaran", "menunggu_verifikasi"].includes(s(r.status)));
  const leadBelum = outreach.filter((r) => s(r.status) === "belum");
  const klienAktif = clients.filter((r) => s(r.status) === "aktif" || s(r.license_status) === "aktif");
  const produkTampil = products.filter((r) => r.visible !== false && r.active !== false);

  const trend = useMemo(() => {
    const days: { label: string; klien: number; lisensi: number }[] = [];
    const now = new Date();
    for (let i = range - 1; i >= 0; i--) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = day.toDateString();
      const inDay = (v: unknown) => {
        const t = new Date(s(v));
        return !Number.isNaN(t.getTime()) && t.toDateString() === key;
      };
      days.push({
        label: day.toLocaleDateString("id-ID", { day: "numeric", month: "short" }),
        klien: clients.filter((r) => inDay(r.created_at)).length,
        lisensi: licenses.filter((r) => inDay(r.created_at)).length,
      });
    }
    return days;
  }, [range, clients, licenses]);
  const maxTrend = Math.max(1, ...trend.map((t) => Math.max(t.klien, t.lisensi)));
  const line = (pick: (t: (typeof trend)[number]) => number) =>
    trend.map((t, i) => `${(i / Math.max(1, trend.length - 1)) * 560 + 20},${190 - (pick(t) / maxTrend) * 160}`).join(" ");

  const perApp = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of clients) map.set(s(c.app_type) || "lainnya", (map.get(s(c.app_type) || "lainnya") ?? 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [clients]);
  const kategori = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of outreach) map.set(s(o.kategori) || "Tanpa kategori", (map.get(s(o.kategori) || "Tanpa kategori") ?? 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [outreach]);

  const perhatian: { icon: string; tone: string; title: string; sub: string; chip: string; chipTone: string; view: View }[] = [];
  if (pendingOrders.length)
    perhatian.push({ icon: "check", tone: "red", title: `${pendingOrders.length} pesanan Ide Bisnis perlu ditindaklanjuti`, sub: pendingOrders.map((o) => `${s(o.buyer_name) || "Pembeli"} · ${displayName(o.blueprint_slug)} · ${rp(o.amount)}`).join(" · "), chip: "Prioritas", chipTone: "red", view: "klien" });
  if (drafts.length)
    perhatian.push({ icon: "agent", tone: "blue", title: `${drafts.length} draft Agent AI menunggu tinjauan`, sub: "Setujui atau revisi sebelum draft digunakan.", chip: "Tinjau", chipTone: "blue", view: "agent" });
  if (leadBelum.length)
    perhatian.push({ icon: "send", tone: "amber", title: `${num(leadBelum.length)} calon klien belum dihubungi`, sub: `${num(outreach.length - leadBelum.length)} dari ${num(outreach.length)} kontak outreach sudah ditindaklanjuti.`, chip: "Outreach", chipTone: "amber", view: "klien" });
  const aiProviders = settingValue(d, "ai_providers");
  const aiAktif = arr(aiProviders).some((p) => (p as Row).aktif === true && (p as Row).apiKeyConfigured === true);
  perhatian.push({
    icon: "agent", tone: aiAktif ? "green" : "amber",
    title: aiAktif ? "Otak AI Global aktif" : "Otak AI Global belum aktif",
    sub: aiAktif ? `${arr(aiProviders).length} layanan AI siap digunakan sebagai jalur utama dan cadangan.` : "Hubungkan layanan AI dan API key agar Agent AI dapat bekerja.",
    chip: "Pengaturan", chipTone: aiAktif ? "green" : "amber", view: "pengaturan",
  });

  return (
    <>
      <div className="strip">
        <div className="strip-ico"><Icon name="info" /></div>
        <div>
          <b>Ringkasan operasional terbaru.</b> {num(products.length)} produk · {num(clients.length)} klien ·{" "}
          {num(rows(d, "crm_contacts").length)} kontak klien &amp; mitra · {num(outreach.length)} outreach ·{" "}
          {num(licenses.length)} lisensi — diperbarui {fmtDateTime(d.fetchedAt)}.{" "}
          <span className={`chip ${d.ok ? "green" : "amber"}`}>{d.ok ? "Data terbaru" : "Terhubung sebagian"}</span>
        </div>
      </div>

      <div className="kpi-grid">
        <button className="kpi" style={{ "--kpi-c": "var(--accent)" } as React.CSSProperties} onClick={() => ctx.go("katalog")}>
          <span className="k-label"><span className="k-dot" />Produk tampil</span>
          <div className="k-num">{num(produkTampil.length)}</div>
          <span className="k-note info">dari {num(products.length)} produk katalog</span>
        </button>
        <button className="kpi" style={{ "--kpi-c": "var(--green)" } as React.CSSProperties} onClick={() => ctx.go("klien")}>
          <span className="k-label"><span className="k-dot" />Klien aktif</span>
          <div className="k-num">{num(klienAktif.length)}</div>
          <span className="k-note">dari {num(clients.length)} klien tercatat</span>
        </button>
        <button className="kpi" style={{ "--kpi-c": "var(--blue)" } as React.CSSProperties} onClick={() => ctx.go("katalog")}>
          <span className="k-label"><span className="k-dot" />Lisensi aktif</span>
          <div className="k-num">{num(licenses.filter((r) => s(r.status) === "active").length)}</div>
          <span className="k-note info">{num(rows(d, "license_devices").length)} perangkat terdaftar</span>
        </button>
        <button className="kpi" style={{ "--kpi-c": "var(--amber)" } as React.CSSProperties} onClick={() => ctx.go("klien")}>
          <span className="k-label"><span className="k-dot" />Pesanan menunggu</span>
          <div className="k-num">{num(pendingOrders.length)}</div>
          <span className="k-note warn">{pendingOrders.length > 0 ? "Perlu verifikasi" : "Antrean bersih"}</span>
        </button>
        <button className="kpi" style={{ "--kpi-c": "var(--red)" } as React.CSSProperties} onClick={() => ctx.go("klien")}>
          <span className="k-label"><span className="k-dot" />Calon klien belum dihubungi</span>
          <div className="k-num">{num(leadBelum.length)}</div>
          <span className="k-note warn">dari {num(outreach.length)} kontak outreach</span>
        </button>
      </div>

      <div className="grid-2">
        <div>
          <section className="card">
            <div className="card-head">
              <div><h2>Pertumbuhan klien & lisensi</h2><div className="card-sub">Perbandingan klien baru dan lisensi yang diterbitkan.</div></div>
              <div className="spacer seg" role="group" aria-label="Rentang tren">
                <button className={range === 7 ? "on" : ""} onClick={() => setRange(7)}>7 hari</button>
                <button className={range === 30 ? "on" : ""} onClick={() => setRange(30)}>30 hari</button>
              </div>
            </div>
            <svg viewBox="0 0 600 215" style={{ width: "100%", height: "auto" }} role="img"
              aria-label={`Tren ${range} hari: ${trend.reduce((a, t) => a + t.klien, 0)} klien baru, ${trend.reduce((a, t) => a + t.lisensi, 0)} lisensi terbit`}>
              {[30, 80, 130, 190].map((y) => (
                <line key={y} x1="20" x2="580" y1={y} y2={y} stroke="var(--line)" strokeWidth="1" />
              ))}
              <polyline points={line((t) => t.klien)} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
              <polyline points={line((t) => t.lisensi)} fill="none" stroke="var(--blue)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
              <text x="20" y="212" fontSize="11" fill="var(--muted)">{trend[0]?.label}</text>
              <text x="580" y="212" fontSize="11" fill="var(--muted)" textAnchor="end">{trend[trend.length - 1]?.label}</text>
            </svg>
            <div style={{ display: "flex", gap: 16, fontSize: 12.5, color: "var(--muted)", fontWeight: 700 }}>
              <span><span className="chip orange">●</span> Klien baru ({trend.reduce((a, t) => a + t.klien, 0)})</span>
              <span><span className="chip blue">●</span> Lisensi terbit ({trend.reduce((a, t) => a + t.lisensi, 0)})</span>
            </div>
          </section>

          <section className="card">
            <div className="card-head"><div><h2>Klien per aplikasi</h2><div className="card-sub">{num(clients.length)} klien tercatat di seluruh aplikasi KasirSolo.</div></div></div>
            {perApp.length === 0 ? <Empty title="Belum ada klien" text="Klien yang terdaftar akan tampil di sini berdasarkan aplikasinya." /> :
              perApp.map(([app, count]) => (
                <div className="bar-row" key={app}>
                  <span style={{ fontWeight: 700 }}>{titleCase(app)}</span>
                  <span className="bar-track"><span className="bar-fill" style={{ display: "block", width: `${(count / Math.max(1, clients.length)) * 100}%` }} /></span>
                  <b style={{ textAlign: "right" }}>{num(count)}</b>
                </div>
              ))}
          </section>

          <section className="card">
            <div className="card-head"><div><h2>Outreach per kategori</h2><div className="card-sub">{num(outreach.length)} kontak dalam daftar tindak lanjut · {num(leadBelum.length)} belum dihubungi.</div></div></div>
            {kategori.map(([kat, count]) => (
              <div className="bar-row" key={kat}>
                <span style={{ fontWeight: 700 }}>{kat}</span>
                <span className="bar-track"><span className="bar-fill" style={{ display: "block", width: `${(count / Math.max(1, outreach.length)) * 100}%` }} /></span>
                <b style={{ textAlign: "right" }}>{num(count)}</b>
              </div>
            ))}
          </section>
        </div>

        <section className="card">
          <div className="card-head"><div><h2>Perlu tindakan</h2><div className="card-sub">Prioritas kerja yang perlu diselesaikan lebih dulu.</div></div></div>
          {perhatian.map((p, i) => (
            <button key={i} className="row-item" onClick={() => ctx.go(p.view)}>
              <span className={`qico ${p.tone}`}><Icon name={p.icon} /></span>
              <span className="row-main"><b style={{ whiteSpace: "normal" }}>{p.title}</b>
                <span style={{ whiteSpace: "normal" }}>{p.sub}</span></span>
              <span className={`chip ${p.chipTone}`}>{p.chip}</span>
              <span className="chev"><Icon name="chev" size={18} /></span>
            </button>
          ))}
          <div style={{ borderTop: "1px solid var(--line)", paddingTop: 13, marginTop: 4, fontSize: 13, color: "var(--muted)", lineHeight: 1.6 }}>
            Mitra aktif <b style={{ color: "var(--ink)" }}>{num(rows(d, "referral_partners").filter((r) => s(r.status) === "aktif").length)}</b> ·
            Akun Kasol <b style={{ color: "var(--ink)" }}>{num(rows(d, "global_identities").length)}</b> ·
            Kode diskon/lisensi <b style={{ color: "var(--ink)" }}>{num(rows(d, "license_codes").length)}</b> ·
            Bank materi <b style={{ color: "var(--ink)" }}>{num(rows(d, "content_materials").length)}</b>
          </div>
        </section>
      </div>
    </>
  );
}

function Empty({ title, text }: { title: string; text: string }) {
  return <div className="empty"><b>{title}</b><p>{text}</p></div>;
}

function readableValue(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Ya" : "Tidak";
  if (Array.isArray(v)) return `${v.length} item`;
  if (typeof v === "object") return `${Object.keys(v).length} pengaturan`;
  return s(v);
}

function itemTitle(item: unknown, fallback: string): string {
  if (!item || typeof item !== "object") return readableValue(item);
  const row = item as Row;
  return s(row.name) || s(row.title) || s(row.label) || s(row.heading) || s(row.id) || s(row.key) || fallback;
}

function itemSummary(item: unknown): string {
  if (!item || typeof item !== "object") return "";
  const row = item as Row;
  const preferred = ["desc", "description", "subtitle", "tagline", "category", "status", "price_label", "price"]
    .map((key) => readableValue(row[key]))
    .filter((value) => value !== "—");
  if (preferred.length > 0) return preferred.slice(0, 3).join(" · ");
  return Object.entries(row)
    .filter(([key]) => !["id", "created_at", "updated_at"].includes(key))
    .slice(0, 3)
    .map(([key, value]) => `${titleCase(key)}: ${readableValue(value)}`)
    .join(" · ");
}

function ContentDetail({ value }: { value: unknown }) {
  if (Array.isArray(value)) {
    if (value.length === 0) return <Empty title="Bagian ini masih kosong" text="Item yang diterbitkan akan tampil di sini." />;
    return (
      <div>
        {value.map((item, i) => (
          <div key={i} className="row-item" style={{ cursor: "default" }}>
            <span className="qico green"><Icon name="konten" /></span>
            <span className="row-main">
              <b style={{ whiteSpace: "normal" }}>{itemTitle(item, `Item ${i + 1}`)}</b>
              {itemSummary(item) && <span style={{ whiteSpace: "normal" }}>{itemSummary(item)}</span>}
            </span>
          </div>
        ))}
      </div>
    );
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Row);
    if (entries.length === 0) return <Empty title="Bagian ini masih kosong" text="Pengaturan yang diterbitkan akan tampil di sini." />;
    return (
      <dl className="kv">
        {entries.map(([key, item]) => (
          <div key={key} style={{ display: "contents" }}>
            <dt>{titleCase(key)}</dt>
            <dd>{Array.isArray(item) && item.length > 0
              ? item.slice(0, 4).map((entry, i) => itemTitle(entry, `Item ${i + 1}`)).join(" · ")
              : readableValue(item)}</dd>
          </div>
        ))}
      </dl>
    );
  }
  return <p style={{ lineHeight: 1.65, margin: 0 }}>{readableValue(value)}</p>;
}

function settingValue(d: Bootstrap, key: string): unknown {
  return rows(d, "settings").find((r) => s(r.key) === key)?.value;
}
function siteValue(d: Bootstrap, key: string): unknown {
  return rows(d, "site_content").find((r) => s(r.key) === key)?.value;
}

/* ---------- Katalog ---------- */
function Katalog({ ctx }: { ctx: Ctx }) {
  const [tab, setTab] = useState<"software" | "hardware" | "jasa">("software");
  const [q, setQ] = useState("");
  const d = ctx.data;
  const products = [...rows(d, "products")].sort((a, b) => n(a.order_index) - n(b.order_index));
  const hardware = arr(siteValue(d, "hardware")) as Row[];
  const services = arr(siteValue(d, "services")) as Row[];
  const match = (text: string) => text.toLowerCase().includes(q.trim().toLowerCase());

  return (
    <>
      <div className="tabs" role="tablist" aria-label="Jenis katalog">
        <button className={tab === "software" ? "on" : ""} onClick={() => setTab("software")}>Software · {products.length}</button>
        <button className={tab === "hardware" ? "on" : ""} onClick={() => setTab("hardware")}>Hardware · {hardware.length}</button>
        <button className={tab === "jasa" ? "on" : ""} onClick={() => setTab("jasa")}>Jasa Layanan · {services.length}</button>
      </div>
      <div className="toolbar">
        <label className="searchbox" style={{ display: "flex" }}>
          <Icon name="search" size={18} />
          <input aria-label="Cari di katalog" placeholder="Cari produk…" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <button
          className="btn"
          onClick={() => ctx.crud(tab === "software" ? productConfig() : tab === "hardware" ? hardwareConfig() : serviceConfig())}
        >
          + Tambah {tab === "software" ? "Software" : tab === "hardware" ? "Hardware" : "Jasa"}
        </button>
      </div>

      {tab === "software" && (
        products.filter((p) => match(s(p.name) + s(p.tagline))).length === 0
          ? <Empty title="Tidak ada produk yang cocok" text="Coba kata kunci lain atau kosongkan pencarian untuk melihat seluruh katalog." />
          : <div className="prod-grid">
              {products.filter((p) => match(s(p.name) + s(p.tagline))).map((p) => (
                <button key={s(p.id)} className="prod" onClick={() => openProduct(ctx, p)}>
                  <span className="qico orange" style={{ width: 46, height: 46, fontWeight: 800, fontSize: 17 }}>
                    {initials(s(p.name))}
                  </span>
                  <h3>{s(p.name)}</h3>
                  <p>{s(p.tagline) || s(p.description) || "—"}</p>
                  <div style={{ display: "flex", gap: 6, marginTop: 12, flexWrap: "wrap" }}>
                    {statusChip(s(p.status))}
                    {p.visible === false && <span className="chip grey">Sembunyi</span>}
                    <span className="chip blue">{num(rows(d, "licenses").filter((l) => s(l.app_type) === s(p.app_type)).length)} lisensi</span>
                    <span className="chip grey">{num(rows(d, "clients").filter((c) => s(c.app_type) === s(p.app_type)).length)} klien</span>
                  </div>
                  <div className="price">
                    {s(p.price_before_label) && <s>{s(p.price_before_label)}</s>}
                    {s(p.price_label) || "Harga belum ditetapkan"}
                  </div>
                </button>
              ))}
            </div>
      )}

      {tab === "hardware" && (
        hardware.filter((h) => match(s(h.name) + s(h.category))).length === 0
          ? <Empty title="Belum ada hardware yang cocok" text="Produk hardware yang diterbitkan akan tampil di sini. Kosongkan pencarian untuk melihat seluruh katalog." />
          : <div className="prod-grid">
              {hardware.filter((h) => match(s(h.name) + s(h.category))).map((h, i) => (
                <button key={s(h.id) || i} className="prod" onClick={() => ctx.open({
                  title: s(h.name), sub: s(h.category) || "Hardware", icon: "box", tone: "amber",
                  body: (
                    <div>
                      <p style={{ marginTop: 0, lineHeight: 1.6 }}>{s(h.desc)}</p>
                      <dl className="kv">
                        <dt>Harga</dt><dd>{rp(h.price)}</dd>
                        <dt>Berat</dt><dd>{s(h.weight) || "—"}</dd>
                        <dt>Dimensi</dt><dd>{s(h.dimensions) || "—"}</dd>
                        <dt>Label</dt><dd>{s(h.tag) || "—"}</dd>
                      </dl>
                      {arr(h.specs).length > 0 && (<>
                        <h3>Spesifikasi</h3>
                        <ul>{arr(h.specs).map((x, j) => <li key={j}>{s(x)}</li>)}</ul>
                      </>)}
                      {arr(h.inBox).length > 0 && (<>
                        <h3>Isi paket</h3>
                        <ul>{arr(h.inBox).map((x, j) => <li key={j}>{s(x)}</li>)}</ul>
                      </>)}
                      <p style={{ color: "var(--muted)", fontSize: 12.5 }}>Harga, spesifikasi, dan isi paket mengikuti katalog hardware yang tayang.</p>
                      <div className="section-actions">
                        <button className="btn" onClick={() => ctx.crud(hardwareConfig(), h)}>Ubah hardware</button>
                      </div>
                    </div>
                  ),
                })}>
                  <span className="qico amber" style={{ width: 46, height: 46 }}><Icon name="box" size={23} /></span>
                  <h3>{s(h.name)}</h3>
                  <p>{s(h.desc)}</p>
                  <div style={{ display: "flex", gap: 6, marginTop: 12 }}>
                    {s(h.tag) && <span className="chip amber">{s(h.tag)}</span>}
                    {s(h.category) && <span className="chip grey">{s(h.category)}</span>}
                  </div>
                  <div className="price">{rp(h.price)}</div>
                </button>
              ))}
            </div>
      )}

      {tab === "jasa" && (
        services.filter((x) => match(s(x.title) + s(x.subtitle))).length === 0
          ? <Empty title="Belum ada jasa yang cocok" text="Jasa layanan yang diterbitkan akan tampil di sini. Kosongkan pencarian untuk melihat seluruh layanan." />
          : <div className="prod-grid">
              {services.filter((x) => match(s(x.title) + s(x.subtitle))).map((x, i) => (
                <button key={s(x.id) || i} className="prod" onClick={() => ctx.open({
                  title: s(x.title), sub: s(x.subtitle), icon: "pegawai", tone: "green",
                  body: <div><p style={{ marginTop: 0, lineHeight: 1.65 }}>{s(x.desc)}</p>
                    <p style={{ color: "var(--muted)", fontSize: 12.5 }}>Ruang lingkup layanan mengikuti penawaran yang tayang. Jadwal pelaksanaan disepakati bersama klien.</p>
                    <div className="section-actions">
                      <button className="btn" onClick={() => ctx.crud(serviceConfig(), x)}>Ubah jasa layanan</button>
                    </div></div>,
                })}>
                  <span className="qico green" style={{ width: 46, height: 46 }}><Icon name="pegawai" size={23} /></span>
                  <h3>{s(x.title)}</h3>
                  <p>{s(x.desc)}</p>
                  <div style={{ marginTop: 12 }}><span className="chip green">{s(x.subtitle) || "Jasa"}</span></div>
                </button>
              ))}
            </div>
      )}
    </>
  );
}

function openProduct(ctx: Ctx, p: Row) {
  const isIde = s(p.name).toLowerCase().includes("ide bisnis");
  ctx.open({
    title: s(p.name),
    sub: `${s(p.tagline) || titleCase(s(p.app_type))} · ${s(p.price_label) || "harga belum ditetapkan"}`,
    icon: "katalog", tone: "orange", wide: true, xl: isIde,
    footerNote: isIde
      ? "Konten Ide Bisnis · Draf dan Tayang dikelola dari sini"
      : undefined,
    body: <ProductDetail ctx={ctx} p={p} />,
  });
}

function ProductDetail({ ctx, p }: { ctx: Ctx; p: Row }) {
  const d = ctx.data;
  const licenses = rows(d, "licenses").filter((l) => s(l.app_type) === s(p.app_type) || s(l.product_id) === s(p.id));
  const clients = rows(d, "clients").filter((c) => s(c.app_type) === s(p.app_type));
  const devices = rows(d, "license_devices");
  const isIde = s(p.name).toLowerCase().includes("ide bisnis");
  const isMasjid = s(p.name).toLowerCase().includes("manajemen masjid");
  const blueprints = arr(siteValue(d, "ide_bisnis_catalog")) as Row[];
  const promos = rows(d, "ide_bisnis_promos");
  const orders = rows(d, "ide_bisnis_orders");
  const masjidSites = rows(d, "masjid_sites");
  const [tab, setTab] = useState<"ringkasan" | "blueprint" | "promo" | "pesanan" | "lisensi">("ringkasan");

  const summary = (
    <div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 14 }}>
        {statusChip(s(p.status))}
        <span className="chip grey">{p.visible === false ? "Sembunyi" : "Tampil"}</span>
        <span className="chip blue">{licenses.length} lisensi</span>
        <span className="chip grey">{clients.length} klien</span>
        {s(p.kode_produk) && <span className="chip orange mono">{s(p.kode_produk)}</span>}
      </div>
      {s(p.description) && <p style={{ lineHeight: 1.65, marginTop: 0 }}>{s(p.description)}</p>}
      <div className="section-actions" style={{ marginTop: 0, marginBottom: 14 }}>
        <button className="btn" onClick={() => ctx.crud(productConfig(), p)}>Ubah produk</button>
        <button className="btn ghost" onClick={() => ctx.crud(licenseConfig(p))}>+ Tambah lisensi</button>
      </div>
      <dl className="kv">
        <dt>Harga</dt><dd>{s(p.price_before_label) ? `${s(p.price_before_label)} → ` : ""}{s(p.price_label) || "—"}</dd>
        <dt>Kuota transaksi</dt><dd>{p.tx_quota === null || p.tx_quota === undefined ? "—" : num(n(p.tx_quota))}</dd>
        <dt>Maks perangkat</dt><dd>{p.max_devices === null || p.max_devices === undefined ? "—" : num(n(p.max_devices))}</dd>
        <dt>Maks pengguna</dt><dd>{p.max_users === null || p.max_users === undefined ? "—" : num(n(p.max_users))}</dd>
        <dt>Diperbarui</dt><dd>{fmtDateTime(p.updated_at)}</dd>
      </dl>
      {arr(p.features).length > 0 && (<>
        <h3>Fitur</h3>
        <ul>{arr(p.features).map((f, i) => <li key={i}>{s(f)}</li>)}</ul>
      </>)}
    </div>
  );

  const licenseList = (
    <div>
      <h3>Lisensi produk ini ({licenses.length})</h3>
      {licenses.length === 0
        ? <p style={{ color: "var(--muted)" }}>Belum ada lisensi terbit untuk produk ini.</p>
        : licenses.map((l) => (
            <div key={s(l.id)} className="row-item" style={{ cursor: "default" }}>
              <span className="qico blue"><Icon name="key" /></span>
              <span className="row-main">
                <b>{titleCase(s(l.plan) || "Lisensi")} · {s(l.outlet_ref) || "tanpa outlet"}</b>
                <span>Serial {s(l.current_serial_masked) || "—"} · {devices.filter((x) => s(x.license_id) === s(l.id)).length} perangkat · berakhir {fmtDate(l.expires_at)}</span>
              </span>
              {statusChip(s(l.status))}
              <span className="row-actions">
                <button className="mini-btn" onClick={() => ctx.crud(licenseConfig(p), l)}>Ubah</button>
              </span>
            </div>
          ))}
    </div>
  );

  if (!isIde) {
    return (
      <div>
        {summary}
        {licenseList}
        {isMasjid && (<>
          <h3>Situs Masjid ({masjidSites.length})</h3>
          {masjidSites.length === 0
            ? <p style={{ color: "var(--muted)" }}>Belum ada situs masjid terdaftar.</p>
            : masjidSites.map((m) => (
                <div key={s(m.id)} className="row-item" style={{ cursor: "default" }}>
                  <span className="qico green"><Icon name="konten" /></span>
                  <span className="row-main"><b>{s(m.nama)}</b><span className="mono">{s(m.slug)}</span></span>
                  {statusChip(s(m.status))}
                </div>
              ))}
          <p style={{ color: "var(--muted)", fontSize: 12.5 }}>
            Daftar situs yang terhubung dengan Manajemen Masjid. Masjid Neon dikelola sebagai produk terpisah.
          </p>
        </>)}
      </div>
    );
  }

  const tabs = [
    ["ringkasan", "Ringkasan"],
    ["blueprint", `Blueprint & Konten · ${blueprints.length}`],
    ["promo", `Promo · ${promos.length}`],
    ["pesanan", `Pesanan · ${orders.length}`],
    ["lisensi", `Lisensi · ${licenses.length}`],
  ] as const;

  return (
    <div>
      <div className="tabs" role="tablist" aria-label="Tab detail Ide Bisnis" style={{ marginBottom: 16 }}>
        {tabs.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id}
            className={tab === id ? "on" : ""} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === "ringkasan" && summary}
      {tab !== "ringkasan" && tab !== "lisensi" && (
        <IdeBisnisSection
          ctx={ctx}
          part={tab}
          blueprints={blueprints}
          promos={promos}
          orders={orders}
          onOpenKopiCms={() =>
            ctx.open({
              title: s(p.name),
              sub: "Editor konten — Kopi Gerobakan",
              icon: "laporan",
              tone: "orange",
              xl: true,
              footerNote: "Konten Ide Bisnis · Perubahan tersimpan otomatis",
              body: <KopiCms onBack={() => openProduct(ctx, p)} />,
            })
          }
        />
      )}
      {tab === "lisensi" && licenseList}
    </div>
  );
}

/* ---------- Ide Bisnis: blueprint, promo, pesanan, CMS Kopi ---------- */
function IdeBisnisSection({
  ctx,
  part = "semua",
  blueprints,
  promos,
  orders,
  onOpenKopiCms,
}: {
  ctx: Ctx;
  part?: "semua" | "blueprint" | "promo" | "pesanan";
  blueprints: Row[];
  promos: Row[];
  orders: Row[];
  onOpenKopiCms: () => void;
}) {
  const isKopi = (b: Row) =>
    /kopi/i.test(`${s(b.name)} ${s(b.key)} ${s(b.slug)}`);
  const hasKopi = blueprints.some(isKopi);

  const kopiRow = (b: Row | null) => (
    <button
      className="row-item cms-entry ide-blueprint-row"
      onClick={onOpenKopiCms}
      aria-label="Buka editor konten Kopi Gerobakan"
    >
      <span className="qico orange"><Icon name="laporan" /></span>
      <span className="row-main">
        <b>{b ? s(b.name) : "Kopi Gerobakan"}</b>
        <span>
          {b
            ? `${n(b.chapterCount)} bab · bundle ${s(b.bundleApp) || "—"} · ${arr(b.packages).length} paket · `
            : ""}
          Editor konten: bab, materi, checklist, worksheet, SOP, Draf/Tayang, pratinjau pembeli
        </span>
      </span>
      <span className="chip orange">Editor konten</span>
      {b && statusChip(s(b.status))}
      <span className="chev"><Icon name="chev" size={18} /></span>
    </button>
  );

  return (
    <>
      {(part === "semua" || part === "blueprint") && (<>
      <h3>Blueprint Ide Bisnis ({blueprints.length})</h3>
      <p style={{ color: "var(--muted)", fontSize: 13, marginTop: 0, lineHeight: 1.55 }}>
        Kelola bab, materi, checklist, worksheet, dan dokumen SOP blueprint.
        Status Tayang menentukan versi yang dibaca pembeli.
      </p>
      {blueprints.map((b, i) =>
        isKopi(b) ? (
          <div key={s(b.key) || i}>{kopiRow(b)}</div>
        ) : (
          <div key={s(b.key) || i} className="row-item ide-blueprint-row" style={{ cursor: "default" }}>
            <span className="qico orange"><Icon name="laporan" /></span>
            <span className="row-main">
              <b>{s(b.name)}</b>
              <span>{n(b.chapterCount)} bab · bundle {s(b.bundleApp) || "—"} · {arr(b.packages).length} paket</span>
            </span>
            <span className="chip grey">Konten blueprint</span>
            {statusChip(s(b.status))}
          </div>
        ),
      )}
      {!hasKopi && kopiRow(null)}
      </>)}
      {(part === "semua" || part === "promo") && (<>
      <div className="section-actions" style={{ justifyContent: "space-between" }}>
        <h3 style={{ margin: 0 }}>Promo produk ({promos.length})</h3>
        <button className="btn small" onClick={() => ctx.crud(promoConfig())}>+ Tambah promo</button>
      </div>
      {promos.length === 0
        ? <p style={{ color: "var(--muted)" }}>Belum ada promo aktif. Harga coret mengikuti harga katalog yang berlaku.</p>
        : promos.map((promo, i) => (
            <div key={s(promo.id) || i} className="row-item" style={{ cursor: "default" }}>
              <span className="qico amber"><Icon name="wallet" /></span>
              <span className="row-main">
                <b>{itemTitle(promo, `Promo ${i + 1}`)}</b>
                <span>{itemSummary(promo) || "Promo Ide Bisnis"}</span>
              </span>
              {s(promo.status) && statusChip(s(promo.status))}
              <span className="row-actions">
                <button className="mini-btn" onClick={() => ctx.crud(promoConfig(), promo)}>Ubah</button>
              </span>
            </div>
          ))}
      </>)}
      {(part === "semua" || part === "pesanan") && (<>
      <div className="section-actions" style={{ justifyContent: "space-between" }}>
        <h3 style={{ margin: 0 }}>Pesanan ({orders.length})</h3>
        <button className="btn small" onClick={() => ctx.crud(orderConfig())}>+ Tambah pesanan</button>
      </div>
      {orders.map((o) => (
        <div key={s(o.id)} className="row-item" style={{ cursor: "default" }}>
          <span className="qico green"><Icon name="wallet" /></span>
          <span className="row-main">
            <b>{s(o.buyer_name) || "Pembeli"} · {rp(o.amount)}</b>
            <span>{displayName(o.blueprint_slug)} · Paket {displayName(o.package_key)} · {fmtDateTime(o.created_at)}{o.has_proof ? " · bukti bayar masuk" : ""}</span>
          </span>
          {statusChip(s(o.status))}
          <span className="row-actions">
            {s(o.status) !== "terverifikasi" && (
              <QuickCrudButton entity="order" row={o} data={{ status: "terverifikasi", verified_at: new Date().toISOString() }} label="Verifikasi" tone="green" />
            )}
            <button className="mini-btn" onClick={() => ctx.crud(orderConfig(), o)}>Ubah</button>
          </span>
        </div>
      ))}
      </>)}
    </>
  );
}

/* ---------- Klien & Mitra + Outreach ---------- */
function Klien({ ctx }: { ctx: Ctx }) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"daftar" | "outreach">("daftar");
  const [filter, setFilter] = useState<"semua" | "klien" | "mitra" | "hybrid" | "arsip">("semua");
  const [confirmArchive, setConfirmArchive] = useState("");
  const [actionError, setActionError] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const d = ctx.data;
  const contacts = rows(d, "crm_contacts");
  const orders = rows(d, "ide_bisnis_orders");
  const pending = orders.filter((o) => ["menunggu_pembayaran", "menunggu_verifikasi"].includes(s(o.status)));

  const kinds = (c: Row) => arr(c.kinds).map(s);
  const isArchived = (c: Row) => {
    const k = kinds(c);
    const klienOff = !k.includes("klien") || ["arsip", "batal"].includes(s(c.status_klien));
    const mitraOff = !k.includes("mitra") || ["nonaktif", "ditolak", "suspend"].includes(s(c.status_mitra));
    return klienOff && mitraOff && k.length > 0;
  };
  const activeContacts = contacts.filter((c) => !isArchived(c));
  const archiveMutation = useMutation({
    mutationFn: (c: Row) => api.deleteCrudRecord({
      entity: "contact", externalId: s(c.identity_key), origin: "external",
    }),
    onSuccess: async () => {
      setConfirmArchive("");
      await queryClient.invalidateQueries({ queryKey: ["control-bootstrap"] });
    },
    onError: (e) => setActionError(e instanceof Error ? e.message : "Kontak belum bisa diarsipkan."),
  });
  const restoreMutation = useMutation({
    mutationFn: (c: Row) => api.saveCrudRecord({
      entity: "contact", externalId: s(c.identity_key), origin: "external",
      data: { ...c, status_klien: "aktif", status_mitra: "aktif" },
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["control-bootstrap"] });
    },
    onError: (e) => setActionError(e instanceof Error ? e.message : "Kontak belum bisa dipulihkan."),
  });
  const filtered = contacts.filter((c) => {
    const k = kinds(c);
    if (filter === "arsip") { if (!isArchived(c)) return false; }
    else if (isArchived(c)) return false;
    if (filter === "klien" && !k.includes("klien")) return false;
    if (filter === "mitra" && !k.includes("mitra")) return false;
    if (filter === "hybrid" && !(k.includes("klien") && k.includes("mitra"))) return false;
    const text = `${s(c.nama)} ${s(c.wa)} ${s(c.kota)} ${s(c.kode_referral)}`.toLowerCase();
    return text.includes(q.trim().toLowerCase());
  });

  return (
    <>
      <div className="tabs" role="tablist" aria-label="Tab klien dan mitra">
        <button className={tab === "daftar" ? "on" : ""} onClick={() => setTab("daftar")}>Daftar · {activeContacts.length}</button>
        <button className={tab === "outreach" ? "on" : ""} onClick={() => { setTab("outreach"); setPage(0); }}>
          Outreach · {num(rows(d, "outreach_contacts").length)}
        </button>
      </div>

      {pending.length > 0 && tab === "daftar" && (
        <section className="card" style={{ borderColor: "var(--amber)" }}>
          <div className="card-head">
            <div><h2>Verifikasi pesanan ({pending.length})</h2>
              <div className="card-sub">Pesanan Ide Bisnis yang menunggu pembayaran atau verifikasi admin.</div></div>
          </div>
          {pending.map((o) => (
            <div key={s(o.id)} className="row-item" style={{ cursor: "default" }}>
              <span className="qico amber"><Icon name="wallet" /></span>
              <span className="row-main">
                <b>{s(o.buyer_name) || "Pembeli"} · {rp(o.amount)}</b>
                <span>{displayName(o.blueprint_slug)} · Paket {displayName(o.package_key)} · {displayName(o.payment_method)} · {fmtDateTime(o.created_at)}
                  {o.has_proof ? " · bukti bayar sudah masuk" : " · belum ada bukti bayar"}</span>
              </span>
              {statusChip(s(o.status))}
              <span className="row-actions">
                <QuickCrudButton entity="order" row={o} data={{ status: "terverifikasi", verified_at: new Date().toISOString() }} label="Verifikasi" tone="green" />
                <QuickCrudButton entity="order" row={o} data={{ status: "ditolak" }} label="Tolak" tone="danger" />
                <button className="mini-btn" onClick={() => ctx.crud(orderConfig(), o)}>Ubah</button>
              </span>
            </div>
          ))}
        </section>
      )}

      {tab === "daftar" ? (
        <>
          <div className="toolbar">
            <label className="searchbox" style={{ display: "flex" }}>
              <Icon name="search" size={18} />
              <input aria-label="Cari klien atau mitra" placeholder="Cari nama, WA, kota, kode referral…"
                value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            <div className="seg" role="group" aria-label="Filter peran">
              {(["semua", "klien", "mitra", "hybrid", "arsip"] as const).map((f) => (
                <button key={f} className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>
                  {f === "semua" ? "Semua" : f === "hybrid" ? "Klien+Mitra" : titleCase(f)}
                </button>
              ))}
            </div>
            <button className="btn" onClick={() => ctx.crud(contactConfig())}>+ Tambah kontak</button>
          </div>
          <section className="card">
            <div className="card-head"><div>
              <h2>Daftar klien & mitra ({filtered.length})</h2>
              <div className="card-sub">
                {activeContacts.filter((c) => kinds(c).includes("klien") && !kinds(c).includes("mitra")).length} klien saja ·{" "}
                {activeContacts.filter((c) => kinds(c).includes("klien") && kinds(c).includes("mitra")).length} klien+mitra ·{" "}
                {activeContacts.filter((c) => !kinds(c).includes("klien") && kinds(c).includes("mitra")).length} mitra saja ·{" "}
                {contacts.length - activeContacts.length} arsip
              </div>
            </div></div>
            {filtered.length === 0
              ? <Empty title="Tidak ada kontak yang cocok" text="Coba ubah filter peran atau kata kunci pencarian." />
              : filtered.map((c, i) => (
                  <div key={s(c.identity_key) || i} className="row-item" style={{ cursor: "default" }}>
                    <button type="button" onClick={() => openContact(ctx, c)}
                      style={{ display: "flex", alignItems: "center", gap: 13, flex: 1, minWidth: 0, background: "transparent", border: 0, padding: 0, textAlign: "left", cursor: "pointer", color: "inherit", font: "inherit" }}>
                      <span className="avatar" style={{ width: 42, height: 42 }}>{initials(s(c.nama))}</span>
                      <span className="row-main">
                        <b>{s(c.nama) || "Tanpa nama"}</b>
                        <span>{s(c.wa)} · {[s(c.kota), s(c.provinsi)].filter(Boolean).join(", ") || "Kota belum tercatat"}
                          {arr(c.app_types).length > 0 ? ` · ${arr(c.app_types).map(s).join(", ")}` : ""}</span>
                      </span>
                      {kinds(c).includes("klien") && <span className="chip blue">Klien{s(c.status_klien) ? ` · ${statusLabel(c.status_klien)}` : ""}</span>}
                      {kinds(c).includes("mitra") && <span className="chip orange">Mitra{s(c.tier_mitra) ? ` · ${titleCase(s(c.tier_mitra))}` : ""}</span>}
                    </button>
                    <span className="row-actions">
                      <button type="button" className="mini-btn" onClick={() => ctx.crud(contactConfig(), c)}>Ubah</button>
                      {isArchived(c) ? (
                        <button type="button" className="mini-btn green" disabled={restoreMutation.isPending}
                          onClick={() => { setActionError(""); restoreMutation.mutate(c); }}>
                          {restoreMutation.isPending ? "Memulihkan…" : "Pulihkan"}
                        </button>
                      ) : confirmArchive === s(c.identity_key) ? (
                        <>
                          <button type="button" className="mini-btn danger" disabled={archiveMutation.isPending}
                            onClick={() => { setActionError(""); archiveMutation.mutate(c); }}>
                            {archiveMutation.isPending ? "Mengarsipkan…" : "Ya, arsipkan"}
                          </button>
                          <button type="button" className="mini-btn" onClick={() => setConfirmArchive("")}>Batal</button>
                        </>
                      ) : (
                        <button type="button" className="mini-btn danger"
                          onClick={() => setConfirmArchive(s(c.identity_key))}>Arsipkan</button>
                      )}
                    </span>
                  </div>
                ))}
            {actionError && <div className="crud-error" role="alert" style={{ marginTop: 10 }}>{actionError}</div>}
          </section>
        </>
      ) : (
        <Outreach ctx={ctx} page={page} setPage={setPage} />
      )}
    </>
  );
}

function Outreach({ ctx, page, setPage }: { ctx: Ctx; page: number; setPage: (p: number) => void }) {
  const [status, setStatus] = useState("semua");
  const [kategori, setKategori] = useState("semua");
  const [q, setQ] = useState("");
  const d = ctx.data;
  const all = rows(d, "outreach_contacts");
  const kategoris = [...new Set(all.map((o) => s(o.kategori) || "Tanpa kategori"))].sort();
  const filtered = all.filter((o) => {
    if (status !== "semua" && s(o.status) !== status) return false;
    if (kategori !== "semua" && (s(o.kategori) || "Tanpa kategori") !== kategori) return false;
    return `${s(o.nama)} ${s(o.nomor_wa)} ${s(o.alamat)}`.toLowerCase().includes(q.trim().toLowerCase());
  });
  const pageSize = 25;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pages - 1);
  const slice = filtered.slice(safePage * pageSize, safePage * pageSize + pageSize);
  const waMsgs = rows(d, "outreach_whatsapp_messages");

  return (
    <>
      <div className="toolbar">
        <label className="searchbox" style={{ display: "flex" }}>
          <Icon name="search" size={18} />
          <input aria-label="Cari outreach" placeholder="Cari nama usaha, WA, alamat…"
            value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
        </label>
        <div className="seg" role="group" aria-label="Filter status outreach">
          {["semua", "belum", "terkirim"].map((st) => (
            <button key={st} className={status === st ? "on" : ""} onClick={() => { setStatus(st); setPage(0); }}>
              {st === "semua" ? `Semua ${num(all.length)}` : `${statusLabel(st)} ${num(all.filter((o) => s(o.status) === st).length)}`}
            </button>
          ))}
        </div>
        <span className="select-wrap">
          <select aria-label="Filter kategori outreach" value={kategori}
            onChange={(e) => { setKategori(e.target.value); setPage(0); }}>
            <option value="semua">Semua kategori</option>
            {kategoris.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </span>
        <button className="btn" onClick={() => ctx.crud(outreachConfig())}>+ Tambah outreach</button>
      </div>
      <section className="card">
        <div className="card-head"><div>
          <h2>Pipeline outreach ({num(filtered.length)})</h2>
          <div className="card-sub">Pipeline calon klien · {num(waMsgs.length)} riwayat tindak lanjut WhatsApp tercatat.</div>
        </div></div>
        {slice.length === 0
          ? <Empty title="Tidak ada kontak yang cocok" text="Coba ubah status, kategori, atau kata kunci pencarian." />
          : slice.map((o) => {
              const msgs = waMsgs.filter((m) => s(m.outreach_contact_id) === s(o.id));
              return (
                <button key={s(o.id)} className="row-item" onClick={() => ctx.open({
                  title: s(o.nama) || "Kontak outreach",
                  sub: `${s(o.kategori) || "Tanpa kategori"} · ${s(o.nomor_wa)}`,
                  icon: "send", tone: "amber",
                  body: (
                    <div>
                      <dl className="kv">
                        <dt>Status</dt><dd>{statusLabel(o.status)}</dd>
                        <dt>Alamat</dt><dd>{s(o.alamat) || "—"}</dd>
                        <dt>Tindak lanjut</dt><dd>{num(n(o.sent_count))}× · terakhir {fmtDateTime(o.last_contact_at)}</dd>
                        <dt>Sumber kontak</dt><dd>{s(o.source) || "—"}</dd>
                        <dt>Catatan</dt><dd>{s(o.catatan) || "—"}</dd>
                        <dt>Terdaftar sejak</dt><dd>{fmtDate(o.created_at)}</dd>
                      </dl>
                      <div className="section-actions">
                        <button className="btn" onClick={() => ctx.crud(outreachConfig(), o)}>Ubah kontak</button>
                        {s(o.status) !== "terkirim" && (
                          <QuickCrudButton
                            entity="outreach"
                            row={o}
                            data={{ status: "terkirim", sent_count: n(o.sent_count) + 1, last_contact_at: new Date().toISOString() }}
                            label="Tandai terkirim"
                            tone="green"
                            onDone={ctx.close}
                          />
                        )}
                      </div>
                      <h3>Riwayat WhatsApp ({msgs.length})</h3>
                      {msgs.length === 0
                        ? <p style={{ color: "var(--muted)" }}>Belum ada pesan tercatat untuk kontak ini.</p>
                        : msgs.map((m) => (
                            <div key={s(m.id)} className="row-item" style={{ cursor: "default" }}>
                              <span className="qico green"><Icon name="wa" /></span>
                              <span className="row-main"><b style={{ whiteSpace: "normal" }}>{s(m.message_text)}</b>
                                <span>{fmtDateTime(m.created_at)} · {s(m.source)}</span></span>
                            </div>
                          ))}
                    </div>
                  ),
                })}>
                  <span className="qico amber"><Icon name="send" /></span>
                  <span className="row-main">
                    <b>{s(o.nama) || "Tanpa nama"}</b>
                    <span>{s(o.kategori) || "Tanpa kategori"} · {s(o.nomor_wa)} · {s(o.alamat)}</span>
                  </span>
                  {msgs.length > 0 && <span className="chip green">{msgs.length} WA</span>}
                  {statusChip(s(o.status))}
                  <span className="chev"><Icon name="chev" size={18} /></span>
                </button>
              );
            })}
        <div className="pager">
          <button className="btn ghost" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>Sebelumnya</button>
          <span>Halaman {safePage + 1} dari {pages}</span>
          <button className="btn ghost" disabled={safePage >= pages - 1} onClick={() => setPage(safePage + 1)}>Berikutnya</button>
        </div>
      </section>
    </>
  );
}

function ContactDetail({ ctx, c }: { ctx: Ctx; c: Row }) {
  const queryClient = useQueryClient();
  const d = ctx.data;
  const [tab, setTab] = useState<"ringkasan" | "usaha" | "mitra" | "pesanan" | "wa">("ringkasan");
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<"" | "arsip" | "hapus">("");
  const [paham, setPaham] = useState(false);
  const [error, setError] = useState("");
  const identity = rows(d, "global_identities").find((g) => s(g.id) === s(c.global_identity_id));
  const namaUser = (identity && s(identity.display_name)) || s(c.nama) || "Kontak";
  const clientRows = rows(d, "clients").filter(
    (x) => s(x.id) === s(c.client_id) || (c.global_identity_id && s(x.global_identity_id) === s(c.global_identity_id)));
  const partner = rows(d, "referral_partners").find(
    (x) => s(x.id) === s(c.partner_id) || (c.global_identity_id && s(x.global_identity_id) === s(c.global_identity_id)));
  const wallet = partner
    ? rows(d, "referral_wallets").find((w) => s(w.partner_id) === s(partner.id))
    : undefined;
  const payouts = partner
    ? rows(d, "payout_requests").filter((p) => s(p.partner_id) === s(partner.id))
    : [];
  const licenses = rows(d, "licenses").filter(
    (l) => c.global_identity_id && s(l.global_identity_id) === s(c.global_identity_id));
  const devices = rows(d, "license_devices");
  const memberships = rows(d, "app_memberships").filter(
    (m) => c.global_identity_id && s(m.global_identity_id) === s(c.global_identity_id));
  const waMsgs = rows(d, "crm_whatsapp_messages").filter(
    (m) => (c.client_id && s(m.client_id) === s(c.client_id)) ||
           (c.partner_id && s(m.partner_id) === s(c.partner_id)) ||
           s(m.phone_e164).replace(/\D/g, "").endsWith(s(c.wa).replace(/\D/g, "").slice(-9)));
  const orders = rows(d, "ide_bisnis_orders").filter(
    (o) => (c.global_identity_id && s(o.global_identity_id) === s(c.global_identity_id)) ||
           s(o.buyer_wa).replace(/\D/g, "").endsWith(s(c.wa).replace(/\D/g, "").slice(-9)));
  const redemptions = rows(d, "code_redemptions").filter(
    (r) => partner && s(r.referrer_partner_id) === s(partner.id));
  const kinds = arr(c.kinds).map(s);
  const kode = s(partner?.code) || s(c.kode_referral);
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["control-bootstrap"] });
  const archiveMutation = useMutation({
    mutationFn: () => api.deleteCrudRecord({ entity: "contact", externalId: s(c.identity_key), origin: "external" }),
    onSuccess: async () => { await invalidate(); ctx.close(); },
    onError: (e) => setError(e instanceof Error ? e.message : "Kontak belum bisa diarsipkan."),
  });
  const deleteMutation = useMutation({
    mutationFn: () => api.deleteContactPermanent(s(c.identity_key)),
    onSuccess: async () => { await invalidate(); ctx.close(); },
    onError: (e) => setError(e instanceof Error ? e.message : "Kontak belum bisa dihapus permanen."),
  });
  const tabs = [
    ["ringkasan", "Ringkasan", null],
    ["usaha", "Usaha & Lisensi", clientRows.length + licenses.length],
    ["mitra", "Mitra & Dompet", null],
    ["pesanan", "Pesanan", orders.length],
    ["wa", "Riwayat WA", waMsgs.length],
  ] as const;

  if (editing) {
    return (
      <div>
        <h3 style={{ marginTop: 0 }}>Ubah kontak</h3>
        <CrudForm config={contactConfig()} row={{ ...c, nama: namaUser }}
          onDone={() => setEditing(false)} onCancel={() => setEditing(false)} />
      </div>
    );
  }
  return (
    <div>
      <section className="contact-summary">
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
          {kinds.includes("klien") && <span className="chip blue">Klien · {statusLabel(c.status_klien)}</span>}
          {kinds.includes("mitra") && <span className="chip orange">Mitra · {statusLabel(c.status_mitra)} · {titleCase(s(c.tier_mitra) || "bronze")}</span>}
          {identity ? <span className="chip green">Akun Kasol terhubung</span> : <span className="chip amber">Akun Kasol belum terhubung</span>}
          {kode && <span className="chip grey mono">{kode}</span>}
        </div>
        <div className="contact-stats">
          <div><span>PERAN</span><b>{kinds.includes("klien") && kinds.includes("mitra") ? "Klien + Mitra" : kinds.includes("mitra") ? "Mitra" : "Klien"}</b><small>Aktif di daftar</small></div>
          <div><span>STATUS KLIEN</span><b>{statusLabel(c.status_klien) || "—"}</b><small>{arr(c.app_types).map(s).join(", ") || "—"}</small></div>
          <div><span>MITRA</span><b>{partner ? `${statusLabel(partner.status)} · ${titleCase(s(partner.tier) || "bronze")}` : "Belum mitra"}</b><small className="mono">{kode || "—"}</small></div>
          <div><span>BISA DICAIRKAN</span><b>{rp(wallet?.withdrawable)}</b><small>{num(n(wallet?.points_balance))} poin</small></div>
        </div>
      </section>

      <div className="tabs contact-tabs" role="tablist" aria-label="Tab detail kontak">
        {tabs.map(([id, label, count]) => (
          <button key={id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
            {label}{count !== null && <span className="tab-count">{count}</span>}
          </button>
        ))}
      </div>

      {tab === "ringkasan" && (
        <div className="grid-2">
          <section className="card"><div className="card-head"><div><h2>Identitas</h2></div></div>
            <dl className="kv">
              <dt>Nama</dt><dd><b>{namaUser}</b></dd>
              <dt>WhatsApp</dt><dd>{s(c.wa) || "—"}</dd>
              <dt>Kota</dt><dd>{[s(c.kota), s(c.provinsi)].filter(Boolean).join(", ") || "Belum tercatat"}</dd>
              <dt>Terakhir terlihat</dt><dd>{fmtDateTime(c.last_seen)}</dd>
            </dl>
          </section>
          <section className="card"><div className="card-head"><div><h2>Peran &amp; Akun</h2></div></div>
            <dl className="kv">
              <dt>Peran</dt><dd>{kinds.includes("klien") && kinds.includes("mitra") ? "Klien + Mitra" : titleCase(kinds[0] || "—")}</dd>
              <dt>Aplikasi</dt><dd>{arr(c.app_types).map(s).join(", ") || "—"}</dd>
              <dt>Kode referral</dt><dd className="mono">{kode || "Belum ada"}</dd>
              <dt>Akun Kasol</dt><dd>{identity ? `Terhubung · ${s(identity.display_name)}` : "Belum terhubung"}</dd>
              <dt>Nilai klien</dt><dd>{rp(c.nilai_klien)}</dd>
            </dl>
          </section>
        </div>
      )}

      {tab === "usaha" && (<>
        {clientRows.length === 0 && licenses.length === 0 && memberships.length === 0
          ? <Empty title="Belum ada usaha dan lisensi" text="Usaha, lisensi, dan peran aplikasi kontak ini akan tampil di sini." />
          : (<>
            {clientRows.map((x) => (
              <div key={s(x.id)} className="row-item" style={{ cursor: "default" }}>
                <span className="qico blue"><Icon name="katalog" /></span>
                <span className="row-main">
                  <b>{s(x.nama_usaha) || "Usaha"} · {titleCase(s(x.app_type))}</b>
                  <span>{[s(x.kecamatan), s(x.kabkota), s(x.provinsi)].filter(Boolean).join(", ")}
                    {n(x.price_paid) > 0 ? ` · dibayar ${rp(x.price_paid)}` : ""}
                    {n(x.purchase_discount) > 0 ? ` · diskon ${rp(x.purchase_discount)}` : ""}
                    {s(x.referred_by_code) ? ` · referral ${s(x.referred_by_code)}` : ""}</span>
                  <span>Terakhir terlihat {fmtDateTime(x.last_seen)} · perangkat {s(x.device_code) || "—"}</span>
                </span>
                {statusChip(s(x.license_status) || s(x.status))}
              </div>
            ))}
            {licenses.map((l) => (
              <div key={s(l.id)} className="row-item" style={{ cursor: "default" }}>
                <span className="qico blue"><Icon name="key" /></span>
                <span className="row-main">
                  <b>{titleCase(s(l.app_type))} · {titleCase(s(l.plan))}</b>
                  <span>{devices.filter((x) => s(x.license_id) === s(l.id)).length} perangkat · berakhir {fmtDate(l.expires_at)}</span>
                </span>
                {statusChip(s(l.status))}
                <span className="row-actions">
                  <button className="mini-btn" onClick={() => ctx.crud(licenseConfig(), l)}>Ubah</button>
                </span>
              </div>
            ))}
            {memberships.length > 0 && (<>
              <h3>Peran per aplikasi</h3>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {memberships.map((m) => (
                  <span key={s(m.id)} className="chip grey">{titleCase(s(m.app_key))} · {titleCase(s(m.role))}</span>
                ))}
              </div>
            </>)}
          </>)}
      </>)}

      {tab === "mitra" && (partner ? (
        <dl className="kv">
          <dt>Kode referral</dt><dd className="mono">{kode || "—"}</dd>
          <dt>Tier</dt><dd>{titleCase(s(partner.tier) || "bronze")} · {statusLabel(partner.status)}</dd>
          <dt>Saldo poin</dt><dd>{wallet ? `${num(n(wallet.points_balance))} poin · menunggu ${num(n(wallet.points_pending))} · terkumpul ${num(n(wallet.points_earned))}` : "Dompet belum dibuat"}</dd>
          <dt>Saldo rupiah</dt><dd>{wallet ? `${rp(wallet.rupiah_balance)} · bisa dicairkan ${rp(wallet.withdrawable)}` : "—"}</dd>
          <dt>Referral terpakai</dt><dd>{redemptions.length}×</dd>
          {(() => { const ir = ideReferralOf(d, kode); return (<><dt>Tier Ide Bisnis</dt><dd>{ir.pct}% · {ir.sales} penjualan terverifikasi{ir.sales < 10 ? " · tier 10% mulai penjualan ke-11" : ir.sales < 50 ? " · tier 15% mulai penjualan ke-51" : " · tier tertinggi"}</dd><dt>Fee Ide Bisnis</dt><dd>terkumpul {rp(ir.feeTotal)} · siap payout {rp(ir.feeReady)}{ir.feeReady >= 100000 ? " · bisa payout" : " · payout min Rp100.000"}</dd></>); })()}
          <dt>Pencairan</dt><dd>{payouts.length === 0 ? "Belum ada pencairan" : payouts.map((p) => `${rp(p.amount_rupiah)} (${statusLabel(p.status)})`).join(" · ")}</dd>
        </dl>
      ) : <Empty title="Belum menjadi mitra" text="Kontak ini belum punya dompet dan kode referral mitra." />)}

      {tab === "pesanan" && (orders.length === 0
        ? <Empty title="Belum ada pesanan" text="Pesanan Ide Bisnis kontak ini akan tampil di sini." />
        : orders.map((o) => (
          <div key={s(o.id)} className="row-item" style={{ cursor: "default" }}>
            <span className="qico amber"><Icon name="wallet" /></span>
            <span className="row-main">
              <b>{displayName(o.blueprint_slug)} · {rp(o.amount)}</b>
              <span>Paket {displayName(o.package_key)} · {fmtDateTime(o.created_at)}{o.has_proof ? " · bukti bayar masuk" : ""}</span>
            </span>
            {statusChip(s(o.status))}
            <span className="row-actions">
              {s(o.status) !== "terverifikasi" && (
                <QuickCrudButton entity="order" row={o} data={{ status: "terverifikasi", verified_at: new Date().toISOString() }} label="Verifikasi" tone="green" onDone={ctx.close} />
              )}
              <button className="mini-btn" onClick={() => ctx.crud(orderConfig(), o)}>Ubah</button>
            </span>
          </div>
        )))}

      {tab === "wa" && (waMsgs.length === 0
        ? <Empty title="Belum ada riwayat WhatsApp" text="Percakapan WhatsApp tercatat untuk kontak ini akan tampil di sini." />
        : waMsgs.map((m) => (
          <div key={s(m.id)} className="row-item" style={{ cursor: "default" }}>
            <span className="qico green"><Icon name="wa" /></span>
            <span className="row-main"><b style={{ whiteSpace: "normal" }}>{s(m.message_text)}</b>
              <span>{fmtDateTime(m.created_at)}</span></span>
          </div>
        )))}

      {error && <div className="crud-error" role="alert" style={{ marginTop: 12 }}>{error}</div>}
      {confirm === "arsip" && (
        <div className="contact-confirm" role="alertdialog" aria-label="Konfirmasi arsipkan kontak">
          <p>Arsipkan kontak ini? Klien diarsipkan dan mitra dinonaktifkan. Lisensi, pesanan, dan riwayat tetap tersimpan dan bisa dipulihkan.</p>
          <div className="contact-confirm-actions">
            <button className="btn ghost" onClick={() => setConfirm("")}>Batal</button>
            <button className="btn" disabled={archiveMutation.isPending}
              onClick={() => { setError(""); archiveMutation.mutate(); }}>
              {archiveMutation.isPending ? "Mengarsipkan…" : "Ya, arsipkan"}
            </button>
          </div>
        </div>
      )}
      {confirm === "hapus" && (
        <div className="contact-confirm danger" role="alertdialog" aria-label="Konfirmasi hapus permanen kontak">
          <p>Hapus permanen kontak <b>{namaUser}</b>? Data klien dan mitranya hilang dan tidak bisa dipulihkan. Kontak bersaldo, berriwayat pencairan/referral, atau berpembayaran tercatat akan ditolak dan diarahkan ke Arsipkan.</p>
          <button type="button" className={`crud-toggle${paham ? " on" : ""}`} aria-pressed={paham}
            onClick={() => setPaham(!paham)}>
            <span>Saya paham, hapus permanen</span>
            <span className="cms-check-box">{paham ? "✓" : ""}</span>
          </button>
          <div className="contact-confirm-actions">
            <button className="btn ghost" onClick={() => { setConfirm(""); setPaham(false); }}>Batal</button>
            <button className="btn danger" disabled={!paham || deleteMutation.isPending}
              onClick={() => { setError(""); deleteMutation.mutate(); }}>
              {deleteMutation.isPending ? "Menghapus…" : "Hapus permanen"}
            </button>
          </div>
        </div>
      )}
      <div className="contact-foot">
        <button className="btn" onClick={() => setEditing(true)}>Ubah kontak</button>
        <button className="btn ghost" onClick={() => { setError(""); setConfirm("arsip"); }}>Arsipkan kontak</button>
        <span className="spacer" />
        <button className="btn danger" onClick={() => { setError(""); setPaham(false); setConfirm("hapus"); }}>Hapus</button>
      </div>
    </div>
  );
}

function openContact(ctx: Ctx, c: Row) {
  const identity = rows(ctx.data, "global_identities").find((g) => s(g.id) === s(c.global_identity_id));
  const namaUser = (identity && s(identity.display_name)) || s(c.nama) || "Kontak";
  ctx.open({
    title: namaUser,
    sub: s(c.kode_referral) ? `Kode referral ${s(c.kode_referral)}` : "Belum ada kode referral",
    icon: "klien", tone: "blue", wide: true, hideFooter: true,
    body: <ContactDetail ctx={ctx} c={c} />,
  });
}

/* ---------- Laporan ---------- */
function Laporan({ ctx }: { ctx: Ctx }) {
  const d = ctx.data;
  const orders = rows(d, "ide_bisnis_orders");
  const verified = orders.filter((o) => s(o.status) === "terverifikasi");
  const clients = rows(d, "clients");
  const paidClients = clients.filter((c) => n(c.price_paid) > 0);
  const payouts = rows(d, "payout_requests");
  const wallets = rows(d, "referral_wallets");
  const codes = rows(d, "license_codes");
  const redemptions = rows(d, "code_redemptions");
  const sum = (list: Row[], key: string) => list.reduce((a, r) => a + n(r[key]), 0);

  return (
    <>
      <div className="strip">
        <div className="strip-ico"><Icon name="info" /></div>
        <div><b>Ringkasan keuangan operasional.</b> Pantau penjualan Ide Bisnis, pembayaran klien, pencairan mitra, dan saldo dompet dalam satu laporan.</div>
      </div>
      <div className="kpi-grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))" }}>
        <div className="kpi" style={{ "--kpi-c": "var(--green)" } as React.CSSProperties}>
          <span className="k-label"><span className="k-dot" />Penjualan Ide Bisnis terverifikasi</span>
          <div className="k-num" style={{ fontSize: 26 }}>{rp(sum(verified, "amount"))}</div>
          <span className="k-note">{verified.length} dari {orders.length} pesanan</span>
        </div>
        <div className="kpi" style={{ "--kpi-c": "var(--accent)" } as React.CSSProperties}>
          <span className="k-label"><span className="k-dot" />Pembayaran klien tercatat</span>
          <div className="k-num" style={{ fontSize: 26 }}>{rp(sum(paidClients, "price_paid"))}</div>
          <span className="k-note info">{paidClients.length} klien tercatat membayar</span>
        </div>
        <div className="kpi" style={{ "--kpi-c": "var(--amber)" } as React.CSSProperties}>
          <span className="k-label"><span className="k-dot" />Pencairan mitra</span>
          <div className="k-num" style={{ fontSize: 26 }}>{rp(sum(payouts, "amount_rupiah"))}</div>
          <span className="k-note warn">{payouts.length} permintaan</span>
        </div>
        <div className="kpi" style={{ "--kpi-c": "var(--blue)" } as React.CSSProperties}>
          <span className="k-label"><span className="k-dot" />Saldo dompet mitra</span>
          <div className="k-num" style={{ fontSize: 26 }}>{rp(sum(wallets, "rupiah_balance"))}</div>
          <span className="k-note info">{num(sum(wallets, "points_balance"))} poin di {wallets.length} dompet</span>
        </div>
      </div>

      <section className="card">
        <div className="card-head">
          <div><h2>Pesanan Ide Bisnis</h2><div className="card-sub">Riwayat pesanan blueprint dan status pembayarannya.</div></div>
          <div className="spacer"><button className="btn small" onClick={() => ctx.crud(orderConfig())}>+ Tambah pesanan</button></div>
        </div>
        {orders.length === 0 ? <Empty title="Belum ada pesanan" text="Pesanan Ide Bisnis yang masuk akan tampil di sini." /> : (
          <div className="table-wrap"><table className="data">
            <thead><tr><th>Pembeli</th><th>Blueprint</th><th>Paket</th><th style={{ textAlign: "right" }}>Nominal</th><th>Tanggal</th><th>Status</th><th>Aksi</th></tr></thead>
            <tbody>{orders.map((o) => (
              <tr key={s(o.id)}>
                <td><b>{s(o.buyer_name) || "—"}</b><br /><span style={{ color: "var(--muted)" }}>{s(o.buyer_wa)}</span></td>
                <td>{displayName(o.blueprint_slug)}</td><td>{displayName(o.package_key)}</td>
                <td style={{ textAlign: "right", fontWeight: 800 }}>{rp(o.amount)}</td>
                <td>{fmtDate(o.created_at)}</td><td>{statusChip(s(o.status))}</td>
                <td><span className="row-actions">
                  {s(o.status) !== "terverifikasi" && (
                    <QuickCrudButton entity="order" row={o} data={{ status: "terverifikasi", verified_at: new Date().toISOString() }} label="Verifikasi" tone="green" />
                  )}
                  <button className="mini-btn" onClick={() => ctx.crud(orderConfig(), o)}>Ubah</button>
                </span></td>
              </tr>))}
            </tbody></table></div>
        )}
      </section>

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <div><h2>Pencairan mitra ({payouts.length})</h2><div className="card-sub">Permintaan pencairan saldo dan poin mitra.</div></div>
            <div className="spacer"><button className="btn small" onClick={() => ctx.crud(payoutConfig())}>+ Tambah</button></div>
          </div>
          {payouts.length === 0 ? <Empty title="Belum ada pencairan" text="Permintaan pencairan mitra akan tampil di sini." /> :
            payouts.map((p) => (
              <div key={s(p.id)} className="row-item" style={{ cursor: "default" }}>
                <span className="qico amber"><Icon name="wallet" /></span>
                <span className="row-main"><b>{rp(p.amount_rupiah)}</b>
                  <span>{s(p.bank_name)} · {num(n(p.points_used))} poin · {fmtDate(p.created_at)}</span></span>
                {statusChip(s(p.status))}
                <span className="row-actions">
                  {s(p.status) !== "paid" && (
                    <QuickCrudButton entity="payout" row={p} data={{ status: "paid", paid_at: new Date().toISOString() }} label="Tandai dibayar" tone="green" />
                  )}
                  <button className="mini-btn" onClick={() => ctx.crud(payoutConfig(), p)}>Ubah</button>
                </span>
              </div>
            ))}
        </section>
        <section className="card">
          <div className="card-head">
            <div><h2>Kode diskon & referral</h2><div className="card-sub">{codes.length} kode · {redemptions.length}× terpakai · diskon terpakai {rp(sum(redemptions, "discount_value"))}</div></div>
            <div className="spacer"><button className="btn small" onClick={() => ctx.crud(codeConfig())}>+ Tambah kode</button></div>
          </div>
          {codes.length === 0 ? <Empty title="Belum ada kode" text="Kode diskon dan referral yang dibuat akan tampil di sini." /> :
            codes.slice(0, 12).map((c) => (
              <div key={s(c.id)} className="row-item" style={{ cursor: "default" }}>
                <span className="qico orange"><Icon name="key" /></span>
                <span className="row-main">
                  <b className="mono">{s(c.code_masked)}</b>
                  <span>{titleCase(s(c.kind))} · {titleCase(s(c.app_type) || "semua")} · terpakai {num(n(c.discount_used_count) + n(c.redeem_used_count))}×</span>
                </span>
                {statusChip(s(c.status))}
                <span className="row-actions">
                  <button className="mini-btn" onClick={() => ctx.crud(codeConfig(), c)}>Ubah</button>
                </span>
              </div>
            ))}
          {codes.length > 12 && <p style={{ color: "var(--muted)", fontSize: 12.5 }}>Menampilkan 12 dari {codes.length} kode.</p>}
        </section>
      </div>
    </>
  );
}

/* ---------- Agent AI ---------- */
function AgentAI({ ctx }: { ctx: Ctx }) {
  const [tab, setTab] = useState<"draft" | "tugas" | "materi">("draft");
  const d = ctx.data;
  const outputs = [...rows(d, "agent_outputs")].sort((a, b) => s(b.created_at).localeCompare(s(a.created_at)));
  const tasks = [...rows(d, "agent_tasks")].sort((a, b) => s(b.created_at).localeCompare(s(a.created_at)));
  const materials = rows(d, "content_materials");
  const config = (settingValue(d, "agent_config") ?? {}) as Row;
  const heartbeat = (settingValue(d, "runner_heartbeat") ?? {}) as Row;

  return (
    <>
      <div className="kpi-grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))" }}>
        <div className="kpi" style={{ "--kpi-c": "var(--amber)" } as React.CSSProperties}>
          <span className="k-label"><span className="k-dot" />Draft menunggu tinjauan</span>
          <div className="k-num">{outputs.filter((o) => s(o.status) === "draft").length}</div>
          <span className="k-note warn">dari {outputs.length} hasil Agent AI</span>
        </div>
        <div className="kpi" style={{ "--kpi-c": "var(--blue)" } as React.CSSProperties}>
          <span className="k-label"><span className="k-dot" />Tugas agent</span>
          <div className="k-num">{tasks.length}</div>
          <span className="k-note info">{tasks.filter((t) => s(t.status) === "done").length} selesai · {tasks.filter((t) => s(t.status) === "error").length} error</span>
        </div>
        <div className="kpi" style={{ "--kpi-c": "var(--green)" } as React.CSSProperties}>
          <span className="k-label"><span className="k-dot" />Bank materi</span>
          <div className="k-num">{materials.length}</div>
          <span className="k-note">{materials.filter((m) => m.dipakai === true).length} sudah dipakai</span>
        </div>
        <div className="kpi" style={{ "--kpi-c": "var(--accent)" } as React.CSSProperties}>
          <span className="k-label"><span className="k-dot" />Mesin Agent</span>
          <div className="k-num" style={{ fontSize: 20, paddingTop: 8 }}>{s(heartbeat.runner) || "Belum terhubung"}</div>
          <span className="k-note info">Aktif terakhir {fmtDateTime(heartbeat.at)}</span>
        </div>
      </div>

      <div className="tabs" role="tablist" aria-label="Tab Agent AI">
        <button className={tab === "draft" ? "on" : ""} onClick={() => setTab("draft")}>Draft tinjauan · {outputs.length}</button>
        <button className={tab === "tugas" ? "on" : ""} onClick={() => setTab("tugas")}>Tugas · {tasks.length}</button>
        <button className={tab === "materi" ? "on" : ""} onClick={() => setTab("materi")}>Bank materi · {materials.length}</button>
        <button
          className="btn"
          style={{ marginLeft: "auto" }}
          onClick={() => ctx.crud(tab === "draft" ? agentDraftConfig() : tab === "tugas" ? agentTaskConfig() : materialConfig())}
        >
          + Tambah {tab === "draft" ? "draft" : tab === "tugas" ? "tugas" : "materi"}
        </button>
      </div>

      <section className="card">
        {tab === "draft" && (outputs.length === 0
          ? <Empty title="Belum ada draft" text="Hasil kerja Agent AI yang menunggu tinjauan akan tampil di sini." />
          : outputs.map((o) => (
              <button key={s(o.id)} className="row-item" onClick={() => ctx.open({
                title: s(o.judul) || "Draft agent",
                sub: `${s(o.agent)} · ${s(o.jenis)} · model ${s(o.model) || "—"} · ${fmtDateTime(o.created_at)}`,
                icon: "agent", tone: "blue", wide: true,
                body: <div>
                  <div style={{ marginBottom: 12 }}>{statusChip(s(o.status))}</div>
                  <p style={{ whiteSpace: "pre-wrap", lineHeight: 1.65, margin: 0 }}>{s(o.isi) || "Isi kosong."}</p>
                  {s(o.review_note) && <p style={{ color: "var(--muted)" }}>Catatan tinjauan: {s(o.review_note)}</p>}
                  <p style={{ color: "var(--muted)", fontSize: 12.5 }}>Draft hanya digunakan setelah disetujui admin.</p>
                  <div className="section-actions">
                    {s(o.status) !== "approved" && (
                      <QuickCrudButton entity="agentDraft" row={o} data={{ status: "approved", reviewed_at: new Date().toISOString() }} label="Setujui draft" tone="green" onDone={ctx.close} />
                    )}
                    {s(o.status) !== "ditolak" && (
                      <QuickCrudButton entity="agentDraft" row={o} data={{ status: "ditolak", reviewed_at: new Date().toISOString() }} label="Tolak" tone="danger" onDone={ctx.close} />
                    )}
                    <button className="btn ghost" onClick={() => ctx.crud(agentDraftConfig(), o)}>Ubah draft</button>
                  </div>
                </div>,
              })}>
                <span className="qico blue"><Icon name="agent" /></span>
                <span className="row-main"><b>{s(o.judul) || "Tanpa judul"}</b>
                  <span>{s(o.agent)} · {s(o.jenis)} · {fmtDate(o.created_at)}</span></span>
                {statusChip(s(o.status))}
                <span className="chev"><Icon name="chev" size={18} /></span>
              </button>
            )))}
        {tab === "tugas" && (tasks.length === 0
          ? <Empty title="Belum ada tugas" text="Tugas Agent AI yang dijadwalkan dan dijalankan akan tampil di sini." />
          : tasks.map((t) => (
              <div key={s(t.id)} className="row-item" style={{ cursor: "default" }}>
                <span className="qico blue"><Icon name="agent" /></span>
                <span className="row-main"><b>{s(t.agent)} · {s(t.tipe)}</b>
                  <span>Prioritas {s(t.priority)} · percobaan {num(n(t.attempts))}/{num(n(t.max_attempts))} · {fmtDateTime(t.created_at)}
                    {s(t.last_error) ? ` · kendala: ${s(t.last_error).slice(0, 90)}` : ""}</span></span>
                {statusChip(s(t.status))}
                <span className="row-actions">
                  {s(t.status) !== "done" && (
                    <QuickCrudButton entity="agentTask" row={t} data={{ status: "done", finished_at: new Date().toISOString() }} label="Selesai" tone="green" />
                  )}
                  <button className="mini-btn" onClick={() => ctx.crud(agentTaskConfig(), t)}>Ubah</button>
                </span>
              </div>
            )))}
        {tab === "materi" && (materials.length === 0
          ? <Empty title="Bank materi masih kosong" text="Materi konten yang disiapkan untuk Agent AI akan tampil di sini." />
          : materials.slice(0, 40).map((m) => (
              <div key={s(m.id)} className="row-item" style={{ cursor: "default" }}>
                <span className="qico green"><Icon name="konten" /></span>
                <span className="row-main"><b>{s(m.judul) || "Tanpa judul"}</b>
                  <span>{s(m.kategori)} · {s(m.platform)} · {fmtDate(m.created_at)}</span></span>
                {m.dipakai === true ? <span className="chip green">Dipakai</span> : <span className="chip grey">Belum dipakai</span>}
                <span className="row-actions">
                  <QuickCrudButton entity="material" row={m} data={{ dipakai: m.dipakai !== true }} label={m.dipakai === true ? "Tandai belum dipakai" : "Tandai dipakai"} />
                  <button className="mini-btn" onClick={() => ctx.crud(materialConfig(), m)}>Ubah</button>
                </span>
              </div>
            )))}
        {tab === "materi" && materials.length > 40 &&
          <p style={{ color: "var(--muted)", fontSize: 12.5 }}>Menampilkan 40 dari {materials.length} materi.</p>}
      </section>

      <section className="card">
        <div className="card-head"><div><h2>Konfigurasi Agent AI</h2><div className="card-sub">Aturan kerja Agent AI terhubung ke Otak AI Global di Pengaturan.</div></div></div>
        <dl className="kv">
          <dt>Model</dt><dd className="mono">{s(config.model) || "—"}</dd>
          <dt>Variasi</dt><dd>{config.variasi === null || config.variasi === undefined ? "—" : s(config.variasi)}</dd>
          <dt>Follow-up otomatis</dt><dd>{config.followupAuto === true ? `Ya · ${s(config.followupHari)} hari` : "Tidak"}</dd>
          <dt>Arahan global</dt><dd>{s(config.arahanGlobal) || "—"}</dd>
        </dl>
        <p style={{ marginTop: 14, display: "flex", gap: 9, flexWrap: "wrap" }}>
          <button
            className="btn"
            onClick={() => ctx.crud(
              settingConfig(
                "agent_config",
                "Konfigurasi Agent AI",
                "agent",
                "blue",
                [
                  { key: "model", label: "Model Agent AI" },
                  { key: "variasi", label: "Variasi hasil", type: "number" },
                  { key: "followupAuto", label: "Follow-up otomatis", type: "checkbox" },
                  { key: "followupHari", label: "Jeda follow-up (hari)", type: "number" },
                  { key: "arahanGlobal", label: "Arahan global", type: "textarea", rows: 5 },
                ],
                {
                  model: s(config.model),
                  variasi: config.variasi ?? "",
                  followupAuto: config.followupAuto === true,
                  followupHari: config.followupHari ?? "",
                  arahanGlobal: s(config.arahanGlobal),
                },
                (values) => ({
                  model: s(values.model),
                  variasi: s(values.variasi) === "" ? null : Number(values.variasi),
                  followupAuto: values.followupAuto === true,
                  followupHari: s(values.followupHari) === "" ? null : Number(values.followupHari),
                  arahanGlobal: s(values.arahanGlobal),
                }),
              ),
              rows(d, "settings").find((r) => s(r.key) === "agent_config") ?? null,
            )}
          >
            Ubah pengaturan
          </button>
          <button className="btn ghost" onClick={() => ctx.go("pengaturan")}>Buka Otak AI Global</button>
        </p>
      </section>
    </>
  );
}

/* ---------- Pegawai & Kontak ---------- */
function Pegawai({ ctx }: { ctx: Ctx }) {
  const d = ctx.data;
  const employees = rows(d, "employees");
  const jobs = rows(d, "job_openings");
  const candidates = rows(d, "candidates");
  return (
    <>
      <section className="card">
        <div className="card-head">
          <div>
            <h2>Tim internal ({employees.length})</h2>
            <div className="card-sub">Pegawai, jabatan, dan peran akses Control.</div>
          </div>
          <div className="spacer">
            <button className="btn small" onClick={() => ctx.crud(employeeConfig())}>+ Tambah pegawai</button>
          </div>
        </div>
        {employees.length === 0
          ? <Empty title="Belum ada pegawai tercatat" text="Tambahkan anggota tim pertama untuk mulai mengelola peran dan akses Control." />
          : employees.map((employee) => (
              <div key={s(employee.id)} className="row-item" style={{ cursor: "default" }}>
                <span className="avatar" style={{ width: 42, height: 42 }}>{initials(s(employee.nama))}</span>
                <span className="row-main">
                  <b>{s(employee.nama)}</b>
                  <span>{s(employee.jabatan)}{s(employee.departemen) ? ` · ${s(employee.departemen)}` : ""} · {titleCase(s(employee.peran) || "operator")}</span>
                  <span>{[s(employee.no_whatsapp), s(employee.email)].filter(Boolean).join(" · ") || "Kontak belum tercatat"}</span>
                </span>
                {statusChip(s(employee.status) || "aktif")}
                <span className="row-actions">
                  <button className="mini-btn" onClick={() => ctx.crud(employeeConfig(), employee)}>Ubah</button>
                </span>
              </div>
            ))}
      </section>

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <div><h2>Lowongan ({jobs.length})</h2><div className="card-sub">Posisi yang sedang dibuka untuk rekrutmen.</div></div>
            <div className="spacer"><button className="btn small" onClick={() => ctx.crud(jobOpeningConfig())}>+ Tambah</button></div>
          </div>
          {jobs.length === 0
            ? <Empty title="Belum ada lowongan" text="Lowongan pekerjaan yang dibuka akan tampil di sini." />
            : jobs.map((job) => (
                <div key={s(job.id)} className="row-item" style={{ cursor: "default" }}>
                  <span className="qico amber"><Icon name="pegawai" /></span>
                  <span className="row-main">
                    <b>{s(job.judul)}</b>
                    <span>{[s(job.departemen), s(job.lokasi), displayName(job.tipe)].filter(Boolean).join(" · ")}</span>
                  </span>
                  {statusChip(s(job.status))}
                  <span className="row-actions">
                    <button className="mini-btn" onClick={() => ctx.crud(jobOpeningConfig(), job)}>Ubah</button>
                  </span>
                </div>
              ))}
        </section>

        <section className="card">
          <div className="card-head">
            <div><h2>Kandidat ({candidates.length})</h2><div className="card-sub">Pelamar dan tahap proses rekrutmennya.</div></div>
            <div className="spacer"><button className="btn small" onClick={() => ctx.crud(candidateConfig())}>+ Tambah</button></div>
          </div>
          {candidates.length === 0
            ? <Empty title="Belum ada kandidat" text="Kandidat yang melamar akan tampil di sini untuk ditindaklanjuti." />
            : candidates.map((candidate) => (
                <div key={s(candidate.id)} className="row-item" style={{ cursor: "default" }}>
                  <span className="avatar" style={{ width: 42, height: 42 }}>{initials(s(candidate.nama))}</span>
                  <span className="row-main">
                    <b>{s(candidate.nama)}</b>
                    <span>{s(candidate.posisi)} · {[s(candidate.no_whatsapp), s(candidate.email)].filter(Boolean).join(" · ")}</span>
                  </span>
                  {statusChip(s(candidate.status))}
                  <span className="row-actions">
                    <button className="mini-btn" onClick={() => ctx.crud(candidateConfig(), candidate)}>Ubah</button>
                  </span>
                </div>
              ))}
        </section>
      </div>
    </>
  );
}

function Kontak({ ctx }: { ctx: Ctx }) {
  const d = ctx.data;
  const inbox = [...rows(d, "contact_messages")].sort((a, b) =>
    s(b.created_at).localeCompare(s(a.created_at)));
  const crmWa = rows(d, "crm_whatsapp_messages");
  const outreachWa = rows(d, "outreach_whatsapp_messages");
  return (
    <>
      <section className="card">
        <div className="card-head">
          <div>
            <h2>Kotak masuk ({inbox.length})</h2>
            <div className="card-sub">Pesan dari formulir web dan kanal kontak KasirSolo.</div>
          </div>
          <div className="spacer">
            <button className="btn small" onClick={() => ctx.crud(inboxConfig())}>+ Tambah pesan</button>
          </div>
        </div>
        {inbox.length === 0
          ? <Empty title="Kotak masuk masih kosong" text="Pesan yang masuk akan tampil di sini untuk ditindaklanjuti." />
          : inbox.map((message) => (
              <div key={s(message.id)} className="row-item" style={{ cursor: "default" }}>
                <span className="qico blue"><Icon name="kontak" /></span>
                <span className="row-main">
                  <b>{s(message.subjek) || "Pesan masuk"}</b>
                  <span>{s(message.nama)} · {[s(message.no_whatsapp), s(message.email)].filter(Boolean).join(" · ")}</span>
                  <span style={{ whiteSpace: "normal" }}>{s(message.pesan)}</span>
                </span>
                {statusChip(s(message.status) || "baru")}
                <span className="row-actions">
                  {s(message.status) !== "selesai" && (
                    <QuickCrudButton entity="inboxMessage" row={message} data={{ status: "selesai" }} label="Selesai" tone="green" />
                  )}
                  <button className="mini-btn" onClick={() => ctx.crud(inboxConfig(), message)}>Ubah</button>
                </span>
              </div>
            ))}
      </section>
      <section className="card">
        <div className="card-head"><div><h2>Riwayat WhatsApp</h2>
          <div className="card-sub">{crmWa.length} pesan ke klien &amp; mitra · {outreachWa.length} pesan outreach.</div></div>
          <div className="spacer"><button className="btn ghost" onClick={() => ctx.go("klien")}>Buka Klien & Mitra</button></div>
        </div>
        {crmWa.length + outreachWa.length === 0
          ? <Empty title="Belum ada riwayat WhatsApp" text="Pesan WhatsApp yang dikirim dari Control akan tercatat di sini." />
          : [...crmWa, ...outreachWa]
              .sort((a, b) => s(b.created_at).localeCompare(s(a.created_at)))
              .slice(0, 15)
              .map((m) => (
                <div key={s(m.id)} className="row-item" style={{ cursor: "default" }}>
                  <span className="qico green"><Icon name="wa" /></span>
                  <span className="row-main"><b style={{ whiteSpace: "normal" }}>{s(m.message_text)}</b>
                    <span>{s(m.phone_e164)} · {fmtDateTime(m.created_at)}</span></span>
                </div>
              ))}
      </section>
    </>
  );
}

/* ---------- Konten Web ---------- */
const CONTENT_LABELS: Record<string, string> = {
  hardware: "Katalog Hardware",
  services: "Jasa Layanan",
  ide_bisnis_catalog: "Katalog Ide Bisnis",
  testimonials: "Testimoni Klien",
  projects: "Portofolio Proyek",
  cities: "Kota Layanan",
  apps: "Aplikasi KasirSolo",
  portal: "Portal Klien",
  about: "Tentang KasirSolo",
  site: "Identitas Situs",
  founderSlots: "Slot Pendiri",
  pulseEvents: "Aktivitas Terbaru",
};

function Konten({ ctx }: { ctx: Ctx }) {
  const d = ctx.data;
  const content = rows(d, "site_content");
  const label = (key: string) => CONTENT_LABELS[key] ?? titleCase(key);
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Konten Web ({content.length} bagian)</h2>
          <div className="card-sub">Kelola teks, harga, dan status tampil halaman publik KasirSolo.</div>
        </div>
        <div className="spacer">
          <button className="btn small" onClick={() => ctx.crud(contentSectionConfig())}>+ Tambah bagian</button>
        </div>
      </div>
      {content.length === 0 ? <Empty title="Belum ada konten web" text="Konten halaman publik yang diterbitkan akan tampil di sini." /> :
        content.map((row) => (
          <button key={s(row.key)} className="row-item" onClick={() => ctx.open({
            title: label(s(row.key)),
            sub: `Bagian konten publik · diperbarui ${fmtDateTime(row.updated_at)}`,
            icon: "konten", tone: "green", wide: true,
            body: (
              <div>
                <ContentDetail value={row.value} />
                <div className="section-actions">
                  <button className="btn" onClick={() => ctx.crud(contentSectionConfig(), row)}>Ubah bagian konten</button>
                </div>
              </div>
            ),
          })}>
            <span className="qico green"><Icon name="konten" /></span>
            <span className="row-main"><b>{label(s(row.key))}</b>
              <span>{readableValue(row.value)} · diperbarui {fmtDate(row.updated_at)}</span></span>
            <span className="chev"><Icon name="chev" size={18} /></span>
          </button>
        ))}
    </section>
  );
}


/* Tier referral Ide Bisnis: 0-10 penjualan 8%, 11-50 10%, 51+ 15%,
   cap Rp300rb/pesanan, payout min Rp100rb, kode sendiri tanpa fee. */
const ideTierPct = (sales: number) => (sales < 10 ? 8 : sales < 50 ? 10 : 15);
function ideReferralOf(d: Data, code: string) {
  const orders = rows(d, "ide_bisnis_orders").filter((o) =>
    code && s(o.referral_code).toUpperCase() === code.toUpperCase() &&
    s(o.status) === "terverifikasi" && n(o.referral_fee) > 0);
  const feeTotal = orders.reduce((a, o) => a + n(o.referral_fee), 0);
  const feeReady = orders.filter((o) => !o.referral_paid_at && s(o.referral_ready_at) <= new Date().toISOString())
    .reduce((a, o) => a + n(o.referral_fee), 0);
  return { orders, sales: orders.length, pct: ideTierPct(orders.length), feeTotal, feeReady };
}

/* ---------- Pengaturan + Otak AI Global ---------- */
function Pengaturan({ ctx }: { ctx: Ctx }) {
  const [tab, setTab] = useState<"usaha" | "ai" | "referral">("usaha");
  const d = ctx.data;
  const biz = (settingValue(d, "biz_info") ?? {}) as Row;
  const bank = (settingValue(d, "bank_info") ?? {}) as Row;
  const qris = (settingValue(d, "qris_url") ?? {}) as Row;
  const links = (settingValue(d, "app_links") ?? {}) as Row;
  const providers = arr(settingValue(d, "ai_providers")) as Row[];
  const referral = (settingValue(d, "referral_config") ?? {}) as Row;
  const config = (settingValue(d, "agent_config") ?? {}) as Row;
  const settingRow = (key: string): Row | null =>
    rows(d, "settings").find((r) => s(r.key) === key) ?? null;

  const providerConfig = (provider: Row | null, index: number | null): CrudConfig =>
    settingConfig(
      "ai_providers",
      "Layanan AI",
      "agent",
      "blue",
      [
        { key: "nama", label: "Nama layanan AI", required: true },
        { key: "baseUrl", label: "Alamat layanan", placeholder: "https://…" },
        { key: "apiKey", label: "API key", type: "password", hint: "Kosongkan bila API key tidak diganti. Key hanya ditampilkan tersamar." },
        { key: "models", label: "Model tersedia", format: "comma", placeholder: "model-a, model-b", hint: "Pisahkan dengan koma.", wide: true },
        { key: "fallbackModel", label: "Model fallback" },
        { key: "aktif", label: "Layanan AI aktif", type: "checkbox" },
      ],
      {
        nama: s(provider?.nama),
        baseUrl: s(provider?.baseUrl),
        apiKey: "",
        models: arr(provider?.models).map(s).join(", "),
        fallbackModel: s(provider?.fallbackModel),
        aktif: provider ? provider.aktif === true : true,
      },
      (values) => {
        const nextProvider: Row = {
          ...(provider ?? {}),
          id: s(provider?.id) || newCrudId("setting"),
          nama: s(values.nama),
          baseUrl: s(values.baseUrl),
          models: s(values.models).split(",").map((x) => x.trim()).filter(Boolean),
          fallbackModel: s(values.fallbackModel),
          aktif: values.aktif === true,
        };
        if (s(values.apiKey)) nextProvider.apiKey = s(values.apiKey);
        const next = [...providers];
        if (index === null) next.push(nextProvider);
        else next[index] = nextProvider;
        return next;
      },
      index !== null,
    );

  return (
    <>
      <div className="tabs" role="tablist" aria-label="Tab pengaturan">
        <button className={tab === "usaha" ? "on" : ""} onClick={() => setTab("usaha")}>Profil usaha & pembayaran</button>
        <button className={tab === "ai" ? "on" : ""} onClick={() => setTab("ai")}>Otak AI Global · {providers.length} layanan AI</button>
        <button className={tab === "referral" ? "on" : ""} onClick={() => setTab("referral")}>Referral & poin</button>
      </div>

      {tab === "usaha" && (
        <div className="grid-2">
          <section className="card">
            <div className="card-head">
              <div><h2>Profil usaha</h2><div className="card-sub">Identitas usaha yang tampil ke klien dan mitra.</div></div>
              <div className="spacer">
                <button
                  className="btn small"
                  onClick={() => ctx.crud(
                    settingConfig(
                      "biz_info",
                      "Profil Usaha",
                      "pengaturan",
                      "orange",
                      [
                        { key: "bizName", label: "Nama usaha", required: true },
                        { key: "bizTag", label: "Tagline", wide: true },
                        { key: "bizWa", label: "WhatsApp usaha" },
                        { key: "bizEmail", label: "Email usaha" },
                        { key: "bizPhone", label: "Telepon usaha" },
                        { key: "bizIg", label: "Instagram" },
                        { key: "bizAddr", label: "Alamat usaha", type: "textarea", rows: 3 },
                      ],
                      {
                        bizName: s(biz.bizName), bizTag: s(biz.bizTag), bizWa: s(biz.bizWa),
                        bizEmail: s(biz.bizEmail), bizPhone: s(biz.bizPhone), bizIg: s(biz.bizIg),
                        bizAddr: s(biz.bizAddr),
                      },
                      (values) => ({ ...biz, ...values }),
                    ),
                    settingRow("biz_info"),
                  )}
                >
                  Ubah profil
                </button>
              </div>
            </div>
            <dl className="kv">
              <dt>Nama usaha</dt><dd>{s(biz.bizName) || "—"}</dd>
              <dt>Tagline</dt><dd>{s(biz.bizTag) || "—"}</dd>
              <dt>WhatsApp</dt><dd>{s(biz.bizWa) || "—"}</dd>
              <dt>Email</dt><dd>{s(biz.bizEmail) || "—"}</dd>
              <dt>Telepon</dt><dd>{s(biz.bizPhone) || "—"}</dd>
              <dt>Instagram</dt><dd>{s(biz.bizIg) || "—"}</dd>
              <dt>Alamat</dt><dd>{s(biz.bizAddr) || "—"}</dd>
            </dl>
          </section>
          <section className="card">
            <div className="card-head"><div><h2>Pembayaran</h2><div className="card-sub">Rekening dan QRIS untuk menerima pembayaran. Nomor rekening ditampilkan tersamar.</div></div></div>
            <dl className="kv">
              <dt>Bank</dt><dd>{s(bank.bank) || "—"}</dd>
              <dt>Atas nama</dt><dd>{s(bank.account_name) || "—"}</dd>
              <dt>Nomor rekening</dt><dd className="mono">{s(bank.account_number_masked) || "Belum diatur"}</dd>
              <dt>QRIS</dt><dd>{qris.configured === true ? "Aktif" : "Belum diatur"}</dd>
            </dl>
            <div className="section-actions">
              <button
                className="btn small"
                onClick={() => ctx.crud(
                  settingConfig(
                    "bank_info",
                    "Rekening Pembayaran",
                    "wallet",
                    "green",
                    [
                      { key: "bank", label: "Nama bank", required: true },
                      { key: "account_name", label: "Atas nama", required: true },
                      { key: "account_number", label: "Nomor rekening", type: "password", hint: "Kosongkan bila nomor rekening tidak diganti. Nomor hanya ditampilkan tersamar." },
                    ],
                    { bank: s(bank.bank), account_name: s(bank.account_name), account_number: "" },
                    (values) => ({
                      bank: s(values.bank),
                      account_name: s(values.account_name),
                      ...(s(values.account_number)
                        ? { account_number: s(values.account_number) }
                        : {
                            account_number_masked: s(bank.account_number_masked),
                            configured: bank.configured === true,
                          }),
                    }),
                  ),
                  settingRow("bank_info"),
                )}
              >
                Ubah rekening
              </button>
              <button
                className="btn ghost small"
                onClick={() => ctx.crud(
                  settingConfig(
                    "qris_url",
                    "QRIS Pembayaran",
                    "wallet",
                    "green",
                    [{ key: "configured", label: "QRIS aktif", type: "checkbox" }],
                    { configured: qris.configured === true },
                    (values) => ({ configured: values.configured === true }),
                  ),
                  settingRow("qris_url"),
                )}
              >
                Atur QRIS
              </button>
            </div>
            <div className="section-actions" style={{ justifyContent: "space-between" }}>
              <h3 style={{ margin: 0 }}>Tautan aplikasi</h3>
              <button
                className="mini-btn"
                onClick={() => ctx.crud(
                  settingConfig(
                    "app_links",
                    "Tautan Aplikasi",
                    "konten",
                    "blue",
                    [{ key: "value", label: "Daftar tautan aplikasi", type: "textarea", format: "json", rows: 10, hint: "Satu nama aplikasi untuk setiap tautan." }],
                    { value: JSON.stringify(links, null, 2) },
                    (values) => {
                      try {
                        return JSON.parse(s(values.value) || "{}") as unknown;
                      } catch {
                        throw new Error("Daftar tautan aplikasi belum valid.");
                      }
                    },
                  ),
                  settingRow("app_links"),
                )}
              >
                Ubah tautan
              </button>
            </div>
            {Object.keys(links).length === 0
              ? <p style={{ color: "var(--muted)" }}>Belum ada tautan aplikasi.</p>
              : Object.entries(links).map(([app, url]) => (
                  <div key={app} className="row-item" style={{ cursor: "default" }}>
                    <span className="qico blue"><Icon name="konten" /></span>
                    <span className="row-main"><b>{titleCase(app)}</b><span>{s(url)}</span></span>
                  </div>
                ))}
          </section>
        </div>
      )}

      {tab === "ai" && (
        <>
          <div className="strip">
            <div className="strip-ico"><Icon name="agent" /></div>
            <div>
              <b>Otak AI Global.</b> {providers.length === 0
                ? "Belum ada layanan AI AI yang terhubung."
                : `${providers.filter((p) => p.aktif === true).length} dari ${providers.length} layanan AI aktif. API key ditampilkan tersamar untuk keamanan.`}
            </div>
            <button className="btn" style={{ marginLeft: "auto" }} onClick={() => ctx.crud(providerConfig(null, null))}>
              + Tambah layanan AI
            </button>
          </div>
          {providers.length === 0
            ? <section className="card"><Empty title="Otak AI Global belum aktif" text="Hubungkan layanan AI dan API key agar Agent AI dapat menghasilkan draft dan menjalankan tugas." /></section>
            : providers.map((p, i) => (
                <section className="card" key={s(p.id) || i}>
                  <div className="card-head">
                    <span className="qico blue"><Icon name="agent" /></span>
                    <div><h2>{s(p.nama) || `Layanan AI ${i + 1}`}</h2>
                      <div className="card-sub mono">{s(p.baseUrl) || "Alamat layanan bawaan layanan AI"}</div></div>
                    <div className="spacer">
                      {p.aktif === true ? <span className="chip green">Aktif</span> : <span className="chip grey">Nonaktif</span>}
                    </div>
                  </div>
                  <dl className="kv">
                    <dt>API key</dt><dd className="mono">{p.apiKeyConfigured === true ? s(p.apiKeyMasked) : "Belum terhubung"}</dd>
                    <dt>Model</dt><dd className="mono">{arr(p.models).map(s).join(", ") || "—"}</dd>
                    <dt>Model fallback</dt><dd className="mono">{s(p.fallbackModel) || "—"}</dd>
                    <dt>Prioritas</dt><dd>#{i + 1}{i === 0 ? " (utama)" : " (fallback)"}</dd>
                  </dl>
                  <div className="section-actions">
                    <button className="btn small" onClick={() => ctx.crud(providerConfig(p, i))}>Ubah layanan AI</button>
                    <QuickCrudButton
                      entity="setting"
                      row={settingRow("ai_providers") ?? { key: "ai_providers", _crud_origin: "local" }}
                      data={{
                        key: "ai_providers",
                        value: providers.map((provider, index) =>
                          index === i ? { ...provider, aktif: provider.aktif !== true } : provider),
                      }}
                      label={p.aktif === true ? "Nonaktifkan" : "Aktifkan"}
                    />
                    <QuickCrudButton
                      entity="setting"
                      row={settingRow("ai_providers") ?? { key: "ai_providers", _crud_origin: "local" }}
                      data={{
                        key: "ai_providers",
                        value: providers.filter((_, index) => index !== i),
                      }}
                      label="Hapus layanan AI"
                      tone="danger"
                    />
                  </div>
                </section>
              ))}
          <section className="card">
            <div className="card-head"><div><h2>Pemakaian Agent AI</h2><div className="card-sub">Aktivitas tugas, draft, dan penggunaan layanan AI.</div></div></div>
            <dl className="kv">
              <dt>Model agent</dt><dd className="mono">{s(config.model) || "—"}</dd>
              <dt>Tugas tercatat</dt><dd>{rows(d, "agent_tasks").length} ({rows(d, "agent_tasks").filter((t) => s(t.status) === "done").length} selesai, {rows(d, "agent_tasks").filter((t) => s(t.status) === "error").length} error)</dd>
              <dt>Draft dihasilkan</dt><dd>{rows(d, "agent_outputs").length}</dd>
              <dt>Kuota layanan AI</dt><dd>Belum ada catatan kuota layanan AI.</dd>
            </dl>
          </section>
        </>
      )}

      {tab === "referral" && (<>
        <section className="card" style={{ marginBottom: 14 }}>
          <div className="card-head"><div><h2>Tier Referral Ide Bisnis</h2><div className="card-sub">Fee penjualan terverifikasi kumulatif per pemilik kode. Naik tier berlaku pesanan berikutnya, tidak retroaktif. Cap Rp300.000 per pesanan. Fee cair sesudah verifikasi + masa refund, payout minimal Rp100.000. Beli kode sendiri tidak menghasilkan fee.</div></div></div>
          <dl className="kv">
            <dt>0–10 penjualan</dt><dd>Fee 8%</dd>
            <dt>11–50 penjualan</dt><dd>Fee 10%</dd>
            <dt>51+ penjualan</dt><dd>Fee 15%</dd>
            <dt>Fee terkumpul</dt><dd>{rp(rows(d, "ide_bisnis_orders").reduce((a, o) => a + n(o.referral_fee), 0))} · siap payout {rp(rows(d, "ide_bisnis_orders").filter((o) => !o.referral_paid_at && s(o.referral_ready_at) <= new Date().toISOString()).reduce((a, o) => a + n(o.referral_fee), 0))}</dd>
          </dl>
          {rows(d, "ide_bisnis_orders").filter((o) => n(o.referral_fee) > 0).map((o) => (
            <div key={s(o.id)} className="row-item" style={{ cursor: "default" }}>
              <span className="row-main"><b>{s(o.blueprint_slug)} · kode {s(o.referral_code)}</b>
              <span>Penjualan ke-{n(o.referral_sale_no)} · fee {n(o.referral_tier_pct)}% = {rp(o.referral_fee)} · {o.referral_paid_at ? "sudah cair" : `siap ${fmtDate(o.referral_ready_at)}`}</span></span>
            </div>))}
        </section>
        <section className="card">
          <div className="card-head">
            <div><h2>Referral & poin</h2><div className="card-sub">Aturan poin, komisi, dan pencairan mitra.</div></div>
            <div className="spacer">
              <button
                className="btn small"
                onClick={() => ctx.crud(
                  settingConfig(
                    "referral_config",
                    "Referral & Poin",
                    "wallet",
                    "orange",
                    [{ key: "value", label: "Aturan referral dan poin", type: "textarea", format: "json", rows: 12, hint: "Atur nilai poin, komisi, dan batas pencairan mitra." }],
                    { value: JSON.stringify(referral, null, 2) },
                    (values) => {
                      try {
                        return JSON.parse(s(values.value) || "{}") as unknown;
                      } catch {
                        throw new Error("Aturan referral dan poin belum valid.");
                      }
                    },
                  ),
                  settingRow("referral_config"),
                )}
              >
                Ubah aturan
              </button>
            </div>
          </div>
          {Object.keys(referral).length === 0
            ? <Empty title="Aturan referral belum ditetapkan" text="Konfigurasi referral dan poin akan tampil di sini setelah ditetapkan." />
            : <dl className="kv">
                {Object.entries(referral).map(([k, v]) => (
                  <div key={k} style={{ display: "contents" }}>
                    <dt>{titleCase(k)}</dt><dd>{s(v)}</dd>
                  </div>
                ))}
              </dl>}
        </section>
        </>)}
    </>
  );
}

/* ---------- Sinkronisasi ---------- */

const socialPostConfig = (): CrudConfig => ({
  entity: "socialPost", title: "Posting Grow Up", icon: "growup", tone: "green", idField: "id",
  defaults: { status: "draft", platform: "facebook" },
  fields: [
    { key: "platform", label: "Platform", type: "select", options: opts(["facebook","Facebook"],["instagram","Instagram"],["threads","Threads"],["tiktok","TikTok"]) },
    { key: "caption", label: "Caption", type: "textarea", rows: 6, required: true },
    { key: "status", label: "Status", type: "select", options: opts(["draft","Draf"],["scheduled","Terjadwal"],["posted","Terbit"],["failed","Gagal"]) },
  ],
  deleteLabel: "Hapus posting ini dari antrian Grow Up?",
});

function GrowUp({ ctx }: { ctx: Ctx }) {
  const posts = rows(ctx.data, "social_posts");
  const materials = rows(ctx.data, "content_materials");
  return (
    <div>
      <div className="card">
        <div className="card-head"><div><h3>Antrian posting</h3><div className="card-sub">{num(posts.length)} posting di antrian Grow Up.</div></div>
          <button className="btn" onClick={() => ctx.crud(socialPostConfig())}>Tambah posting</button></div>
        {posts.length === 0 ? <Empty title="Antrian kosong" text="Belum ada posting terjadwal. Tambahkan posting pertama." /> :
          posts.slice(0, 50).map((r) => (
            <button key={s(r.id)} className="row-item" onClick={() => ctx.crud(socialPostConfig(), r)}>
              <span className="qico green"><Icon name="growup" /></span>
              <span className="row-main"><b>{s(r.caption ?? r.title ?? r.judul) || "Posting tanpa caption"}</b>
              <span>{titleCase(s(r.platform))} · {fmtDateTime(r.scheduled_at ?? r.created_at)}</span></span>
              <span className="chip">{statusLabel(s(r.status))}</span>
            </button>))}
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-head"><div><h3>Bank materi</h3><div className="card-sub">{num(materials.length)} materi konten tersimpan.</div></div>
          <button className="btn ghost" onClick={() => ctx.crud(materialConfig())}>Tambah materi</button></div>
        {materials.length === 0 ? <Empty title="Bank materi kosong" text="Belum ada materi konten." /> :
          materials.slice(0, 50).map((r) => (
            <button key={s(r.id)} className="row-item" onClick={() => ctx.crud(materialConfig(), r)}>
              <span className="qico blue"><Icon name="konten" /></span>
              <span className="row-main"><b>{s(r.judul) || "Materi"}</b><span>{s(r.kategori)} · {s(r.platform)}</span></span>
              <span className="chip">{r.dipakai === true ? "Dipakai" : "Siap"}</span>
            </button>))}
      </div>
    </div>
  );
}

function Sinkronisasi({ ctx, onPanel }: { ctx: Ctx; onPanel: () => void }) {
  const d = ctx.data;
  const total = d.tables.reduce((a, t) => a + t.count, 0);
  return (
    <>
      <section className="card">
        <div className="card-head">
          <span className={`qico ${d.ok ? "green" : "amber"}`}><Icon name="sinkron" /></span>
          <div>
            <h2>{d.ok ? "Data terbaru" : "Data terbaru sebagian"}</h2>
            <div className="card-sub">Terakhir diperbarui {fmtDateTime(d.fetchedAt)} · {num(total)} data operasional.</div>
          </div>
          <div className="spacer" style={{ display: "flex", gap: 8 }}>
            <button className="btn ghost" onClick={onPanel}>Detail sumber data</button>
            <button className="btn" onClick={ctx.refresh}><Icon name="sinkron" size={17} /> Muat ulang</button>
          </div>
        </div>
        <p style={{ color: "var(--muted)", fontSize: 13.5, lineHeight: 1.6, margin: 0 }}>
          Control memuat data operasional terbaru setiap kali dibuka atau dimuat ulang.
          Periksa status setiap sumber data di bawah bila ada layar yang belum menampilkan informasi terbaru.
        </p>
      </section>
      <section className="card">
        <div className="card-head"><div><h2>Status sumber data</h2><div className="card-sub">Jumlah data pada pembaruan terakhir.</div></div></div>
        <div className="table-wrap"><table className="data">
          <thead><tr><th>Sumber data</th><th style={{ textAlign: "right" }}>Data</th><th>Status</th></tr></thead>
          <tbody>{d.tables.map((t) => (
            <tr key={t.name}>
              <td><b>{t.label}</b></td>
              <td style={{ textAlign: "right", fontWeight: 800 }}>{num(t.count)}</td>
              <td>{t.ok ? <span className="chip green">Terbaru</span> : <span className="chip red">Belum terhubung</span>}</td>
            </tr>))}
          </tbody></table></div>
      </section>
    </>
  );
}

/* ---------- Bantuan ---------- */
function Bantuan({ ctx }: { ctx: Ctx }) {
  return (
    <section className="card">
      <div className="card-head"><div>
        <h2>Panduan Control</h2>
        <div className="card-sub">Pilih menu untuk membuka area kerja dan melihat data yang perlu ditindaklanjuti.</div>
      </div></div>
      {MENUS.filter((m) => m.id !== "bantuan").map((m) => (
        <button key={m.id} className="row-item" onClick={() => ctx.go(m.id)}>
          <span className="qico blue"><Icon name={m.id} /></span>
          <span className="row-main"><b>{m.title}</b><span>{m.desc}</span></span>
          {ctx.badge(m.id) > 0 && <span className="chip red">{ctx.badge(m.id)}</span>}
          <span className="chev"><Icon name="chev" size={18} /></span>
        </button>
      ))}
    </section>
  );
}

/* ---------- Pencarian global ---------- */
function SearchResults({ ctx, query }: { ctx: Ctx; query: string }) {
  const d = ctx.data;
  const q = query.toLowerCase();
  const products = rows(d, "products").filter((p) => s(p.name).toLowerCase().includes(q)).slice(0, 6);
  const contacts = rows(d, "crm_contacts").filter((c) =>
    `${s(c.nama)} ${s(c.wa)} ${s(c.kota)}`.toLowerCase().includes(q)).slice(0, 8);
  const outreach = rows(d, "outreach_contacts").filter((o) =>
    `${s(o.nama)} ${s(o.nomor_wa)}`.toLowerCase().includes(q)).slice(0, 8);
  const orders = rows(d, "ide_bisnis_orders").filter((o) =>
    `${s(o.buyer_name)} ${s(o.blueprint_slug)}`.toLowerCase().includes(q)).slice(0, 6);
  const total = products.length + contacts.length + outreach.length + orders.length;

  return (
    <section className="card">
      <div className="card-head"><div>
        <h2>Hasil pencarian “{query}”</h2>
        <div className="card-sub">{total} hasil ditemukan di Kasol Control.</div>
      </div></div>
      {total === 0 && <Empty title="Tidak ada hasil" text="Tidak ada produk, klien, mitra, outreach, atau pesanan yang cocok dengan pencarian ini." />}
      {products.map((p) => (
        <button key={s(p.id)} className="row-item" onClick={() => openProduct(ctx, p)}>
          <span className="qico orange"><Icon name="katalog" /></span>
          <span className="row-main"><b>{s(p.name)}</b><span>Produk · {s(p.price_label) || "Harga belum ditetapkan"}</span></span>
          {statusChip(s(p.status))}
        </button>
      ))}
      {contacts.map((c, i) => (
        <button key={s(c.identity_key) || i} className="row-item" onClick={() => openContact(ctx, c)}>
          <span className="avatar" style={{ width: 42, height: 42 }}>{initials(s(c.nama))}</span>
          <span className="row-main"><b>{s(c.nama)}</b><span>{s(c.wa)} · {s(c.kota)}</span></span>
          <span className="chip blue">{arr(c.kinds).map((kind) => titleCase(s(kind))).join(" + ")}</span>
        </button>
      ))}
      {outreach.map((o) => (
        <button key={s(o.id)} className="row-item" onClick={() => ctx.go("klien")}>
          <span className="qico amber"><Icon name="send" /></span>
          <span className="row-main"><b>{s(o.nama)}</b><span>Outreach · {s(o.kategori)} · {s(o.nomor_wa)}</span></span>
          {statusChip(s(o.status))}
        </button>
      ))}
      {orders.map((o) => (
        <button key={s(o.id)} className="row-item" onClick={() => ctx.go("laporan")}>
          <span className="qico green"><Icon name="wallet" /></span>
          <span className="row-main"><b>{s(o.buyer_name)} · {rp(o.amount)}</b><span>Pesanan {displayName(o.blueprint_slug)}</span></span>
          {statusChip(s(o.status))}
        </button>
      ))}
    </section>
  );
}
