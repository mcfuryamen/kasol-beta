/* Editor konten blueprint Ide Bisnis — semua kartu blueprint
   (tayang maupun draf) memakai editor yang sama. Dokumen privat di
   ide_bisnis_cms_documents per slug; tombol Draf/Tayang menentukan
   status blueprint dan kartu. Semua blueprint membaca dokumen
   Supabase-nya apa adanya (6 tayang + draf Es Teh, Seblak, Cuci
   Sepatu, revisi Geprek); tanpa baris dokumen statusnya "belum",
   tidak ada isi/status karangan. */

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { pushToast } from "./toast";
import { SheetFooter } from "./sheet-footer";
import { CustomTextArea, CustomTextInput } from "./controls";
import { emptyCmsContent, normalizeCmsContent } from "./cms/normalize";
import { publishableContentError } from "./blueprint-sync";
import type {
  CmsContent,
  CmsDocument,
  CmsStatus,
  WsFieldType,
} from "./cms/types";

const FIELD_KEY_RE = /^[a-z0-9_]{1,60}$/;

function validate(doc: CmsDocument): string {
  if (doc.status === "belum") return "Pilih status Draf atau Tayang dulu.";
  if (doc.status === "tayang") {
    const contentError = publishableContentError(doc.content);
    if (contentError) return contentError;
  }
  const content = doc.content;
  const keys = new Set<string>();
  for (const groups of content.worksheet) {
    for (const group of groups) {
      for (const field of group.fields) {
        if (!FIELD_KEY_RE.test(field.key)) {
          return `Kode kolom "${field.key || "(kosong)"}" tidak valid — hanya huruf kecil, angka, dan garis bawah.`;
        }
        if (keys.has(field.key)) return `Kode kolom "${field.key}" dipakai dua kali.`;
        keys.add(field.key);
      }
    }
  }
  return "";
}

function counts(content: CmsContent) {
  return {
    bab: content.chapters.length,
    section: content.chapters.reduce((a, c) => a + c.sections.length, 0),
    checklist: content.chapters.reduce((a, c) => a + c.checklist.length, 0),
    field: content.worksheet.reduce(
      (a, groups) => a + groups.reduce((b, g) => b + g.fields.length, 0),
      0,
    ),
    sop: content.sop.length,
  };
}

export function BlueprintCms({
  slug,
  title,
  chapterCount = 0,
  onBack,
}: {
  slug: string;
  title: string;
  chapterCount?: number;
  onBack: () => void;
}) {
  const query = useQuery({
    queryKey: ["blueprint-cms", slug],
    queryFn: () => api.getBlueprintCms({ slug, title }),
    staleTime: Infinity,
    retry: 1,
  });

  if (query.isPending) {
    return (
      <div className="cms-loading">
        <div className="spinner" />
        <p>Memuat konten {title}…</p>
      </div>
    );
  }
  if (query.isError) {
    return (
      <div className="empty">
        <b>Konten belum bisa dimuat</b>
        <p>{query.error instanceof Error ? query.error.message : "Dokumen konten belum dapat dibaca. Coba muat ulang."}</p>
        <SheetFooter>
          <button className="btn" onClick={() => void query.refetch()}>Coba lagi</button>
          <button className="btn ghost" onClick={onBack}>Kembali</button>
        </SheetFooter>
      </div>
    );
  }

  const stored = query.data;
  const normalized = normalizeCmsContent(stored.content);
  /* Status apa adanya dari ide_bisnis_cms_documents; tanpa baris
     dokumen status "belum" dan isi kosong, bukan draf karangan. */
  const initial: CmsDocument = {
    title: stored.title || title,
    status: stored.status,
    content: normalized ?? emptyCmsContent(chapterCount),
  };
  return (
    <BlueprintCmsEditor
      key={slug}
      slug={slug}
      initial={initial}
      initiallySaved={stored.exists}
      initialSavedAt={stored.updatedAt}
      onBack={onBack}
    />
  );
}

/** Nama lama dipertahankan untuk pemanggil lama. */
export function KopiCms({ onBack }: { onBack: () => void }) {
  return (
    <BlueprintCms slug="kopi-gerobakan" title="Kopi Gerobakan" chapterCount={8} onBack={onBack} />
  );
}

type CmsTab = "materi" | "checklist" | "worksheet" | "sop" | "pratinjau";

function BlueprintCmsEditor({
  slug,
  initial,
  initiallySaved,
  initialSavedAt,
  onBack,
}: {
  slug: string;
  initial: CmsDocument;
  initiallySaved: boolean;
  initialSavedAt: string | null;
  onBack: () => void;
}) {
  const [doc, setDoc] = useState<CmsDocument>(initial);
  const [lastSavedJson, setLastSavedJson] = useState<string>(JSON.stringify(initial));
  const [hasSaved, setHasSaved] = useState(initiallySaved);
  const queryClient = useQueryClient();
  const [savedAt, setSavedAt] = useState<string | null>(initialSavedAt);
  const [saveError, setSaveError] = useState("");
  const [tab, setTab] = useState<CmsTab>("materi");
  const [selBab, setSelBab] = useState(0);
  const [selSop, setSelSop] = useState(0);
  const attemptRef = useRef("");

  const docJson = JSON.stringify(doc);
  const dirty = docJson !== lastSavedJson;
  const validation = useMemo(() => validate(doc), [doc]);
  const total = useMemo(() => counts(doc.content), [doc.content]);

  const save = useMutation({
    mutationFn: (toSave: CmsDocument) =>
      api.saveBlueprintCms({
        slug, title: toSave.title, status: toSave.status, content: toSave.content,
      }),
    onSuccess: (data, variables) => {
      setLastSavedJson(JSON.stringify(variables));
      setSavedAt(data.updatedAt);
      setSaveError("");
      setHasSaved(true);
      // Status kartu, tab, dan hitungan draf mengikuti editor.
      void queryClient.invalidateQueries({ queryKey: ["control-bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["blueprint-cms", slug] });
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : "Gagal menyimpan.";
      setSaveError(message);
      pushToast("error", `Gagal menyimpan: ${message}`);
    },
  });

  /* Simpan otomatis seperti editor artikel, jeda sesudah berhenti
     mengetik. Satu percobaan per versi isi supaya kegagalan tidak
     berputar; tombol Simpan tetap ada untuk coba manual. */
  useEffect(() => {
    if (!dirty || validation || save.isPending) return;
    if (attemptRef.current === docJson) return;
    const timer = window.setTimeout(() => {
      attemptRef.current = docJson;
      save.mutate(doc);
    }, 1200);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docJson, dirty, validation, save.isPending]);

  const update = (mutator: (draft: CmsDocument) => void) => {
    setDoc((prev) => {
      const next = structuredClone(prev);
      mutator(next);
      return next;
    });
  };

  const setStatus = (status: CmsStatus) => update((d) => { d.status = status; });

  const babIdx = Math.min(selBab, Math.max(0, doc.content.chapters.length - 1));
  const sopIdx = Math.min(selSop, Math.max(0, doc.content.sop.length - 1));
  const [confirmLeave, setConfirmLeave] = useState(false);

  /* Kembali tidak boleh membuang editan yang belum sempat
     tersimpan otomatis: simpan dulu, baru kembali. */
  const handleBack = async () => {
    if (dirty && !validation) {
      try {
        attemptRef.current = docJson;
        await save.mutateAsync(doc);
      } catch {
        return; // pesan gagal tampil di bar simpan, tetap di editor
      }
    } else if (dirty && validation && !confirmLeave) {
      setConfirmLeave(true);
      return;
    }
    onBack();
  };

  const saveLabel = validation
    ? validation
    : saveError
      ? `Gagal menyimpan: ${saveError}`
      : save.isPending
        ? "Menyimpan…"
        : dirty
          ? "Ada perubahan — tersimpan otomatis sesaat lagi"
          : savedAt
            ? `Tersimpan · ${new Date(savedAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" })} WIB`
            : hasSaved
              ? "Belum ada perubahan"
              : "Belum ada dokumen tersimpan — edit isi atau ubah status untuk membuat";

  return (
    <div className="cms">
      <button className="cms-back" onClick={() => void handleBack()}>
        {confirmLeave
          ? "Ada perubahan yang belum bisa disimpan — ketuk lagi untuk tetap kembali"
          : "← Kembali ke Ide Bisnis"}
      </button>

      <div className="cms-head">
        <div style={{ flex: 1, minWidth: 220 }}>
          <h3 style={{ margin: 0, fontSize: 19 }}>Konten Blueprint — {doc.title}</h3>
          <p className="cms-sub">
            Kelola isi blueprint di sini. Versi Tayang adalah versi yang dibaca pembeli.
          </p>
          <div className="cms-counts">
            <span className="chip orange">{total.bab} bab</span>
            <span className="chip grey">{total.section} subbab</span>
            <span className="chip grey">Checklist {total.checklist}</span>
            <span className="chip grey">Worksheet {total.field} kolom</span>
            <span className="chip grey">{total.sop} dokumen SOP</span>
          </div>
        </div>
        <div style={{ flexBasis: "100%" }}>
          <Labeled label="Nama blueprint">
            <CustomTextInput
              className="cms-input cms-title-input"
              aria-label="Nama blueprint"
              value={doc.title}
              onChange={(e) => update((d) => { d.title = e.target.value; })}
            />
          </Labeled>
        </div>
        <div className="cms-status-box">
          <div className="cms-status-label">Status blueprint</div>
          <div className="seg cms-status-seg" role="group" aria-label="Status Draf atau Tayang">
            <button
              className={doc.status === "draf" ? "on" : ""}
              aria-pressed={doc.status === "draf"}
              onClick={() => setStatus("draf")}
            >
              Draf
            </button>
            <button
              className={doc.status === "tayang" ? "on tayang" : ""}
              aria-pressed={doc.status === "tayang"}
              onClick={() => setStatus("tayang")}
            >
              Tayang
            </button>
          </div>
          <p className="cms-status-note">
            {doc.status === "belum"
              ? "Belum ada dokumen blueprint ini. Pilih Draf atau Tayang untuk membuatnya."
              : doc.status === "draf"
                ? "Draf: hanya terlihat di Control, pembeli belum melihat versi ini."
                : "Tayang: versi inilah yang dibaca pembeli."}
          </p>
        </div>
      </div>

      {/* Bar simpan tinggal di footer modal, bukan di dalam konten. */}
      <SheetFooter>
        <span className={validation || saveError ? "cms-save-error" : "cms-save-note"} role="status">
          {saveLabel}
        </span>
        <ResetButton
          onReset={() => {
            const seed = structuredClone(initial);
            seed.status = doc.status;
            setDoc(seed);
            setTab("materi");
            setSelBab(0);
            setSelSop(0);
          }}
        />
        <button
          className="btn"
          disabled={!dirty || save.isPending || Boolean(validation)}
          onClick={() => {
            attemptRef.current = docJson;
            save.mutate(doc);
          }}
        >
          Simpan
        </button>
      </SheetFooter>
      <p className="cms-scope">
        Perubahan tersimpan otomatis. Harga paket ada di detail blueprint, bukan di kartu utama Ide Bisnis.
      </p>

      <div className="tabs cms-tabs" role="tablist" aria-label={`Bagian konten ${doc.title}`}>
        <button className={tab === "materi" ? "on" : ""} onClick={(e) => { setTab("materi"); e.currentTarget.closest(".sheet-body")?.scrollTo({ top: 0 }); }}>
          Bab &amp; Materi · {total.bab}
        </button>
        <button className={tab === "checklist" ? "on" : ""} onClick={(e) => { setTab("checklist"); e.currentTarget.closest(".sheet-body")?.scrollTo({ top: 0 }); }}>
          Checklist · {total.checklist}
        </button>
        <button className={tab === "worksheet" ? "on" : ""} onClick={(e) => { setTab("worksheet"); e.currentTarget.closest(".sheet-body")?.scrollTo({ top: 0 }); }}>
          Worksheet · {total.field} kolom
        </button>
        <button className={tab === "sop" ? "on" : ""} onClick={(e) => { setTab("sop"); e.currentTarget.closest(".sheet-body")?.scrollTo({ top: 0 }); }}>
          Dokumen SOP · {total.sop}
        </button>
        <button className={tab === "pratinjau" ? "on" : ""} onClick={(e) => { setTab("pratinjau"); e.currentTarget.closest(".sheet-body")?.scrollTo({ top: 0 }); }}>
          Pratinjau Pembeli
        </button>
      </div>

      {tab === "materi" && (
        <MateriTab doc={doc} update={update} babIdx={babIdx} setSelBab={setSelBab} />
      )}
      {tab === "checklist" && (
        <ChecklistTab doc={doc} update={update} babIdx={babIdx} setSelBab={setSelBab} />
      )}
      {tab === "worksheet" && (
        <WorksheetTab doc={doc} update={update} babIdx={babIdx} setSelBab={setSelBab} />
      )}
      {tab === "sop" && (
        <SopTab doc={doc} update={update} sopIdx={sopIdx} setSelSop={setSelSop} />
      )}
      {tab === "pratinjau" && <PreviewTab doc={doc} />}
    </div>
  );
}

type Update = (mutator: (draft: CmsDocument) => void) => void;

function ResetButton({ onReset }: { onReset: () => void }) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button className="btn ghost" onClick={() => setConfirming(true)}>
        Kembalikan isi awal
      </button>
    );
  }
  return (
    <span className="cms-confirm">
      Buang semua editan?
      <button
        className="btn ghost cms-danger-btn"
        onClick={() => {
          setConfirming(false);
          onReset();
        }}
      >
        Ya, kembalikan
      </button>
      <button className="btn ghost" onClick={() => setConfirming(false)}>Batal</button>
    </span>
  );
}

/* ---------- kontrol kecil custom (tanpa objek bawaan browser) ---------- */

function Labeled({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="cms-field">
      <span className="cms-field-label">{label}</span>
      {children}
      {hint && <span className="cms-field-hint">{hint}</span>}
    </label>
  );
}

function areaRows(text: string): number {
  return Math.min(9, Math.max(2, Math.ceil(text.length / 92)));
}

function TextArea({
  value,
  onChange,
  ariaLabel,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  ariaLabel: string;
  placeholder?: string;
}) {
  return (
    <CustomTextArea
      className="cms-input cms-textarea"
      aria-label={ariaLabel}
      value={value}
      placeholder={placeholder}
      rows={areaRows(value)}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

function RowTools({
  label,
  onUp,
  onDown,
  onDelete,
  deleteText = "Hapus",
}: {
  label: string;
  onUp?: () => void;
  onDown?: () => void;
  onDelete: () => void;
  deleteText?: string;
}) {
  const [confirming, setConfirming] = useState(false);
  if (confirming) {
    return (
      <span className="cms-confirm">
        {deleteText} {label}?
        <button
          className="cms-mini-btn danger"
          aria-label={`Ya, ${deleteText.toLowerCase()} ${label}`}
          onClick={() => {
            setConfirming(false);
            onDelete();
          }}
        >
          Ya
        </button>
        <button className="cms-mini-btn" onClick={() => setConfirming(false)}>Batal</button>
      </span>
    );
  }
  return (
    <span className="cms-tools">
      {onUp && (
        <button className="cms-mini-btn" aria-label={`Naikkan ${label}`} onClick={onUp}>↑</button>
      )}
      {onDown && (
        <button className="cms-mini-btn" aria-label={`Turunkan ${label}`} onClick={onDown}>↓</button>
      )}
      <button
        className="cms-mini-btn danger"
        aria-label={`${deleteText} ${label}`}
        onClick={() => setConfirming(true)}
      >
        {deleteText}
      </button>
    </span>
  );
}

function move<T>(arr: T[], index: number, dir: -1 | 1): void {
  const target = index + dir;
  if (target < 0 || target >= arr.length) return;
  const [item] = arr.splice(index, 1);
  if (item !== undefined) arr.splice(target, 0, item);
}

function BabChips({
  doc,
  babIdx,
  setSelBab,
}: {
  doc: CmsDocument;
  babIdx: number;
  setSelBab: (i: number) => void;
}) {
  return (
    <div className="cms-bab-chips" role="group" aria-label="Pilih bab">
      {doc.content.chapters.map((c, i) => (
        <button
          key={i}
          className={i === babIdx ? "on" : ""}
          aria-pressed={i === babIdx}
          onClick={() => setSelBab(i)}
        >
          Bab {i + 1} · {c.title || "Tanpa judul"}
        </button>
      ))}
    </div>
  );
}

/* ---------- Bab & Materi ---------- */

function MateriTab({
  doc,
  update,
  babIdx,
  setSelBab,
}: {
  doc: CmsDocument;
  update: Update;
  babIdx: number;
  setSelBab: (i: number) => void;
}) {
  const chapter = doc.content.chapters[babIdx];
  if (!chapter) return <div className="empty"><b>Belum ada bab</b><p>Tambah bab pertama.</p></div>;

  const editChapter = (mutator: (c: CmsDocument["content"]["chapters"][number]) => void) =>
    update((d) => {
      const c = d.content.chapters[babIdx];
      if (c) mutator(c);
    });

  return (
    <div className="cms-layout">
      <aside className="cms-list" aria-label="Daftar bab">
        {doc.content.chapters.map((c, i) => (
          <button
            key={i}
            className={`cms-list-item${i === babIdx ? " on" : ""}`}
            aria-pressed={i === babIdx}
            onClick={() => setSelBab(i)}
          >
            <span className="cms-list-num">{i + 1}</span>
            <span className="cms-list-main">
              <b>{c.title || "Tanpa judul"}</b>
              <span>{c.sections.length} subbab · checklist {c.checklist.length}</span>
            </span>
          </button>
        ))}
        <button
          className="btn ghost cms-add"
          onClick={() => {
            update((d) => {
              d.content.chapters.push({
                title: "Bab baru",
                subtitle: "",
                summary: "",
                sections: [{ heading: "Subbab baru", paragraphs: [""] }],
                documents: [],
                checklist: [],
              });
              d.content.worksheet.push([]);
            });
            setSelBab(doc.content.chapters.length);
          }}
        >
          + Tambah bab
        </button>
      </aside>

      <div className="cms-editor">
        <div className="cms-editor-head">
          <h4>Bab {babIdx + 1} dari {doc.content.chapters.length}</h4>
          <RowTools
            label={`bab ${babIdx + 1}`}
            deleteText="Hapus bab"
            onUp={babIdx > 0 ? () => {
              update((d) => {
                move(d.content.chapters, babIdx, -1);
                move(d.content.worksheet, babIdx, -1);
              });
              setSelBab(babIdx - 1);
            } : undefined}
            onDown={babIdx < doc.content.chapters.length - 1 ? () => {
              update((d) => {
                move(d.content.chapters, babIdx, 1);
                move(d.content.worksheet, babIdx, 1);
              });
              setSelBab(babIdx + 1);
            } : undefined}
            onDelete={() => {
              if (doc.content.chapters.length <= 1) return;
              update((d) => {
                d.content.chapters.splice(babIdx, 1);
                d.content.worksheet.splice(babIdx, 1);
              });
              setSelBab(Math.max(0, babIdx - 1));
            }}
          />
        </div>

        <Labeled label="Judul bab">
          <CustomTextInput
            className="cms-input cms-title-input"
            aria-label="Judul bab"
            value={chapter.title}
            onChange={(e) => editChapter((c) => { c.title = e.target.value; })}
          />
        </Labeled>
        <Labeled label="Subjudul">
          <CustomTextInput
            className="cms-input"
            aria-label="Subjudul bab"
            value={chapter.subtitle}
            onChange={(e) => editChapter((c) => { c.subtitle = e.target.value; })}
          />
        </Labeled>
        <Labeled label="Ringkasan bab" hint="Tampil di awal bab pada tampilan pembeli.">
          <TextArea
            ariaLabel="Ringkasan bab"
            value={chapter.summary}
            onChange={(v) => editChapter((c) => { c.summary = v; })}
          />
        </Labeled>

        <div className="cms-field">
          <span className="cms-field-label">Dokumen SOP terkait bab ini</span>
          <div className="cms-chip-picker">
            {doc.content.sop.map((sopDoc) => {
              const active = chapter.documents.includes(sopDoc.id);
              return (
                <button
                  key={sopDoc.id}
                  className={active ? "on" : ""}
                  aria-pressed={active}
                  onClick={() =>
                    editChapter((c) => {
                      c.documents = active
                        ? c.documents.filter((id) => id !== sopDoc.id)
                        : [...c.documents, sopDoc.id];
                    })
                  }
                >
                  {active ? "✓ " : ""}{sopDoc.title}
                </button>
              );
            })}
          </div>
        </div>

        <h4 className="cms-section-title">Materi subbab ({chapter.sections.length})</h4>
        {chapter.sections.map((section, si) => (
          <section key={si} className="cms-block">
            <div className="cms-block-head">
              <b>Subbab {si + 1}</b>
              <RowTools
                label={`subbab ${si + 1}`}
                onUp={si > 0 ? () => editChapter((c) => move(c.sections, si, -1)) : undefined}
                onDown={si < chapter.sections.length - 1
                  ? () => editChapter((c) => move(c.sections, si, 1))
                  : undefined}
                onDelete={() => editChapter((c) => { c.sections.splice(si, 1); })}
              />
            </div>
            <Labeled label="Judul subbab">
              <CustomTextInput
                className="cms-input"
                aria-label={`Judul subbab ${si + 1}`}
                value={section.heading}
                onChange={(e) =>
                  editChapter((c) => {
                    const s = c.sections[si];
                    if (s) s.heading = e.target.value;
                  })
                }
              />
            </Labeled>

            <span className="cms-field-label">Paragraf</span>
            {(section.paragraphs ?? []).map((paragraph, pi) => (
              <div key={pi} className="cms-row">
                <TextArea
                  ariaLabel={`Paragraf ${pi + 1} subbab ${si + 1}`}
                  value={paragraph}
                  onChange={(v) =>
                    editChapter((c) => {
                      const s = c.sections[si];
                      if (s?.paragraphs) s.paragraphs[pi] = v;
                    })
                  }
                />
                <RowTools
                  label={`paragraf ${pi + 1}`}
                  onUp={pi > 0 ? () => editChapter((c) => {
                    const s = c.sections[si];
                    if (s?.paragraphs) move(s.paragraphs, pi, -1);
                  }) : undefined}
                  onDown={pi < (section.paragraphs?.length ?? 0) - 1 ? () => editChapter((c) => {
                    const s = c.sections[si];
                    if (s?.paragraphs) move(s.paragraphs, pi, 1);
                  }) : undefined}
                  onDelete={() => editChapter((c) => {
                    c.sections[si]?.paragraphs?.splice(pi, 1);
                  })}
                />
              </div>
            ))}
            <button
              className="cms-mini-btn cms-add-inline"
              onClick={() => editChapter((c) => {
                const s = c.sections[si];
                if (s) s.paragraphs = [...(s.paragraphs ?? []), ""];
              })}
            >
              + Tambah paragraf
            </button>

            <span className="cms-field-label">Poin-poin</span>
            {(section.bullets ?? []).map((bullet, bi) => (
              <div key={bi} className="cms-row">
                <TextArea
                  ariaLabel={`Poin ${bi + 1} subbab ${si + 1}`}
                  value={bullet}
                  onChange={(v) =>
                    editChapter((c) => {
                      const s = c.sections[si];
                      if (s?.bullets) s.bullets[bi] = v;
                    })
                  }
                />
                <RowTools
                  label={`poin ${bi + 1}`}
                  onUp={bi > 0 ? () => editChapter((c) => {
                    const s = c.sections[si];
                    if (s?.bullets) move(s.bullets, bi, -1);
                  }) : undefined}
                  onDown={bi < (section.bullets?.length ?? 0) - 1 ? () => editChapter((c) => {
                    const s = c.sections[si];
                    if (s?.bullets) move(s.bullets, bi, 1);
                  }) : undefined}
                  onDelete={() => editChapter((c) => {
                    c.sections[si]?.bullets?.splice(bi, 1);
                  })}
                />
              </div>
            ))}
            <button
              className="cms-mini-btn cms-add-inline"
              onClick={() => editChapter((c) => {
                const s = c.sections[si];
                if (s) s.bullets = [...(s.bullets ?? []), ""];
              })}
            >
              + Tambah poin
            </button>

            <Labeled label="Catatan penekanan (boleh kosong)">
              <TextArea
                ariaLabel={`Catatan subbab ${si + 1}`}
                value={section.note ?? ""}
                placeholder="Catatan penting yang ditonjolkan ke pembeli…"
                onChange={(v) =>
                  editChapter((c) => {
                    const s = c.sections[si];
                    if (s) s.note = v;
                  })
                }
              />
            </Labeled>
          </section>
        ))}
        <button
          className="btn ghost cms-add"
          onClick={() => editChapter((c) => {
            c.sections.push({ heading: "Subbab baru", paragraphs: [""] });
          })}
        >
          + Tambah subbab
        </button>
      </div>
    </div>
  );
}

/* ---------- Checklist ---------- */

function ChecklistTab({
  doc,
  update,
  babIdx,
  setSelBab,
}: {
  doc: CmsDocument;
  update: Update;
  babIdx: number;
  setSelBab: (i: number) => void;
}) {
  const chapter = doc.content.chapters[babIdx];
  if (!chapter) return null;

  const editChecklist = (mutator: (d: CmsDocument) => void) => update(mutator);

  return (
    <div>
      <BabChips doc={doc} babIdx={babIdx} setSelBab={setSelBab} />
      <p className="cms-sub">
        Checklist Bab {babIdx + 1} — {chapter.title}. Setiap butir terhubung ke
        kelompok worksheet-nya; menghapus butir ikut menghapus kelompok worksheet butir itu.
      </p>
      {chapter.checklist.map((item, i) => (
        <div key={i} className="cms-row cms-check-row">
          <span className="cms-list-num">{i + 1}</span>
          <CustomTextInput
            className="cms-input"
            aria-label={`Checklist ${i + 1} bab ${babIdx + 1}`}
            value={item}
            onChange={(e) =>
              editChecklist((d) => {
                const c = d.content.chapters[babIdx];
                if (c) c.checklist[i] = e.target.value;
              })
            }
          />
          <RowTools
            label={`checklist ${i + 1}`}
            onUp={i > 0 ? () => editChecklist((d) => {
              const c = d.content.chapters[babIdx];
              if (c) move(c.checklist, i, -1);
              for (const g of d.content.worksheet[babIdx] ?? []) {
                if (g.checklistIndex === i) g.checklistIndex = i - 1;
                else if (g.checklistIndex === i - 1) g.checklistIndex = i;
              }
            }) : undefined}
            onDown={i < chapter.checklist.length - 1 ? () => editChecklist((d) => {
              const c = d.content.chapters[babIdx];
              if (c) move(c.checklist, i, 1);
              for (const g of d.content.worksheet[babIdx] ?? []) {
                if (g.checklistIndex === i) g.checklistIndex = i + 1;
                else if (g.checklistIndex === i + 1) g.checklistIndex = i;
              }
            }) : undefined}
            onDelete={() => editChecklist((d) => {
              d.content.chapters[babIdx]?.checklist.splice(i, 1);
              const groups = d.content.worksheet[babIdx];
              if (groups) {
                d.content.worksheet[babIdx] = groups
                  .filter((g) => g.checklistIndex !== i)
                  .map((g) => ({
                    ...g,
                    checklistIndex: g.checklistIndex > i ? g.checklistIndex - 1 : g.checklistIndex,
                  }));
              }
            })}
          />
        </div>
      ))}
      <button
        className="btn ghost cms-add"
        onClick={() =>
          editChecklist((d) => {
            d.content.chapters[babIdx]?.checklist.push("Butir checklist baru");
          })
        }
      >
        + Tambah butir checklist
      </button>
    </div>
  );
}

/* ---------- Worksheet ---------- */

const FIELD_TYPES: { id: WsFieldType; label: string }[] = [
  { id: "text", label: "Teks" },
  { id: "number", label: "Angka" },
  { id: "textarea", label: "Paragraf" },
];

function WorksheetTab({
  doc,
  update,
  babIdx,
  setSelBab,
}: {
  doc: CmsDocument;
  update: Update;
  babIdx: number;
  setSelBab: (i: number) => void;
}) {
  const chapter = doc.content.chapters[babIdx];
  if (!chapter) return null;
  const groups = doc.content.worksheet[babIdx] ?? [];

  const groupFor = (checklistIndex: number) =>
    groups.find((g) => g.checklistIndex === checklistIndex);

  const editGroup = (
    checklistIndex: number,
    mutator: (g: NonNullable<ReturnType<typeof groupFor>>) => void,
  ) =>
    update((d) => {
      const babGroups = (d.content.worksheet[babIdx] ??= []);
      let group = babGroups.find((g) => g.checklistIndex === checklistIndex);
      if (!group) {
        group = { checklistIndex, hint: "", fields: [] };
        babGroups.push(group);
      }
      mutator(group);
    });

  const newFieldKey = (): string => {
    const used = new Set<string>();
    for (const babGroups of doc.content.worksheet) {
      for (const g of babGroups) for (const f of g.fields) used.add(f.key);
    }
    let i = used.size + 1;
    while (used.has(`field_baru_${i}`)) i++;
    return `field_baru_${i}`;
  };

  return (
    <div>
      <BabChips doc={doc} babIdx={babIdx} setSelBab={setSelBab} />
      <p className="cms-sub">
        Worksheet Bab {babIdx + 1} — {chapter.title}. Kolom dikelompokkan per butir
        checklist. Kode kolom menandai jawaban pembeli, jadi jangan diganti
        sesudah tayang.
      </p>
      {chapter.checklist.map((item, ci) => {
        const group = groupFor(ci);
        return (
          <section key={ci} className="cms-block">
            <div className="cms-block-head">
              <b>{ci + 1}. {item || "Butir checklist"}</b>
              <span className="chip grey">{group?.fields.length ?? 0} kolom</span>
            </div>
            <Labeled label="Petunjuk pengisian">
              <TextArea
                ariaLabel={`Petunjuk worksheet checklist ${ci + 1}`}
                value={group?.hint ?? ""}
                placeholder="Petunjuk singkat untuk pembeli…"
                onChange={(v) => editGroup(ci, (g) => { g.hint = v; })}
              />
            </Labeled>
            {(group?.fields ?? []).map((field, fi) => (
              <div key={fi} className="cms-field-card">
                <div className="cms-field-grid">
                  <Labeled label="Nama kolom">
                    <CustomTextInput
                      className="cms-input"
                      aria-label={`Nama kolom ${fi + 1} checklist ${ci + 1}`}
                      value={field.label}
                      onChange={(e) => editGroup(ci, (g) => {
                        const f = g.fields[fi];
                        if (f) f.label = e.target.value;
                      })}
                    />
                  </Labeled>
                  <Labeled label="Kode kolom">
                    <CustomTextInput
                      className="cms-input mono"
                      aria-label={`Kode kolom ${fi + 1} checklist ${ci + 1}`}
                      value={field.key}
                      onChange={(e) => editGroup(ci, (g) => {
                        const f = g.fields[fi];
                        if (f) f.key = e.target.value;
                      })}
                    />
                  </Labeled>
                  <Labeled label="Contoh isian">
                    <CustomTextInput
                      className="cms-input"
                      aria-label={`Contoh isian kolom ${fi + 1} checklist ${ci + 1}`}
                      value={field.placeholder}
                      onChange={(e) => editGroup(ci, (g) => {
                        const f = g.fields[fi];
                        if (f) f.placeholder = e.target.value;
                      })}
                    />
                  </Labeled>
                  <Labeled label="Satuan (boleh kosong)">
                    <CustomTextInput
                      className="cms-input"
                      aria-label={`Satuan kolom ${fi + 1} checklist ${ci + 1}`}
                      value={field.unit ?? ""}
                      placeholder="mis. Rp/cup"
                      onChange={(e) => editGroup(ci, (g) => {
                        const f = g.fields[fi];
                        if (f) f.unit = e.target.value;
                      })}
                    />
                  </Labeled>
                </div>
                {!FIELD_KEY_RE.test(field.key) && (
                  <p className="cms-save-error">
                    Kode kolom tidak valid — hanya huruf kecil, angka, dan garis bawah.
                  </p>
                )}
                <div className="cms-field-foot">
                  <div className="seg" role="group" aria-label={`Jenis kolom ${fi + 1}`}>
                    {FIELD_TYPES.map((t) => (
                      <button
                        key={t.id}
                        className={field.type === t.id ? "on" : ""}
                        aria-pressed={field.type === t.id}
                        onClick={() => editGroup(ci, (g) => {
                          const f = g.fields[fi];
                          if (f) f.type = t.id;
                        })}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  <button
                    className={`cms-toggle${field.required ? " on" : ""}`}
                    aria-pressed={Boolean(field.required)}
                    aria-label={`Kolom inti ${field.label || fi + 1}`}
                    onClick={() => editGroup(ci, (g) => {
                      const f = g.fields[fi];
                      if (f) f.required = !f.required;
                    })}
                  >
                    {field.required ? "✓ " : ""}Kolom inti
                  </button>
                  <RowTools
                    label={`kolom ${field.label || fi + 1}`}
                    onUp={fi > 0 ? () => editGroup(ci, (g) => move(g.fields, fi, -1)) : undefined}
                    onDown={fi < (group?.fields.length ?? 0) - 1
                      ? () => editGroup(ci, (g) => move(g.fields, fi, 1))
                      : undefined}
                    onDelete={() => editGroup(ci, (g) => { g.fields.splice(fi, 1); })}
                  />
                </div>
              </div>
            ))}
            <button
              className="cms-mini-btn cms-add-inline"
              onClick={() =>
                editGroup(ci, (g) => {
                  g.fields.push({
                    key: newFieldKey(),
                    label: "Kolom baru",
                    type: "text",
                    placeholder: "",
                  });
                })
              }
            >
              + Tambah kolom
            </button>
          </section>
        );
      })}
      {chapter.checklist.length === 0 && (
        <div className="empty">
          <b>Bab ini belum punya checklist</b>
          <p>Worksheet mengikuti butir checklist. Tambah butir di tab Checklist dulu.</p>
        </div>
      )}
    </div>
  );
}

/* ---------- Dokumen SOP ---------- */

function SopTab({
  doc,
  update,
  sopIdx,
  setSelSop,
}: {
  doc: CmsDocument;
  update: Update;
  sopIdx: number;
  setSelSop: (i: number) => void;
}) {
  const sopDoc = doc.content.sop[sopIdx];

  const editSop = (mutator: (s: CmsDocument["content"]["sop"][number]) => void) =>
    update((d) => {
      const s = d.content.sop[sopIdx];
      if (s) mutator(s);
    });

  return (
    <div className="cms-layout">
      <aside className="cms-list" aria-label="Daftar dokumen SOP">
        {doc.content.sop.map((s, i) => (
          <button
            key={s.id}
            className={`cms-list-item${i === sopIdx ? " on" : ""}`}
            aria-pressed={i === sopIdx}
            onClick={() => setSelSop(i)}
          >
            <span className="cms-list-num">{i + 1}</span>
            <span className="cms-list-main">
              <b>{s.title || "Tanpa judul"}</b>
              <span>{s.category} · {s.sections.length} bagian</span>
            </span>
          </button>
        ))}
        <button
          className="btn ghost cms-add"
          onClick={() => {
            const used = new Set(doc.content.sop.map((s) => s.id));
            let i = doc.content.sop.length + 1;
            while (used.has(`dokumen-baru-${i}`)) i++;
            update((d) => {
              d.content.sop.push({
                id: `dokumen-baru-${i}`,
                category: "SOP",
                title: "Dokumen baru",
                purpose: "",
                useWhen: "",
                sections: [{ heading: "Bagian baru", items: [""] }],
              });
            });
            setSelSop(doc.content.sop.length);
          }}
        >
          + Tambah dokumen SOP
        </button>
      </aside>

      <div className="cms-editor">
        {!sopDoc ? (
          <div className="empty"><b>Belum ada dokumen SOP</b><p>Tambah dokumen pertama.</p></div>
        ) : (
          <>
            <div className="cms-editor-head">
              <h4>Dokumen {sopIdx + 1} dari {doc.content.sop.length}</h4>
              <RowTools
                label={`dokumen ${sopDoc.title}`}
                deleteText="Hapus dokumen"
                onUp={sopIdx > 0 ? () => {
                  update((d) => move(d.content.sop, sopIdx, -1));
                  setSelSop(sopIdx - 1);
                } : undefined}
                onDown={sopIdx < doc.content.sop.length - 1 ? () => {
                  update((d) => move(d.content.sop, sopIdx, 1));
                  setSelSop(sopIdx + 1);
                } : undefined}
                onDelete={() => {
                  update((d) => {
                    const [removed] = d.content.sop.splice(sopIdx, 1);
                    if (removed) {
                      for (const c of d.content.chapters) {
                        c.documents = c.documents.filter((id) => id !== removed.id);
                      }
                    }
                  });
                  setSelSop(Math.max(0, sopIdx - 1));
                }}
              />
            </div>
            <p className="cms-sub mono">Kode dokumen: {sopDoc.id} · dirujuk{" "}
              {doc.content.chapters.filter((c) => c.documents.includes(sopDoc.id)).length} bab
            </p>
            <Labeled label="Judul dokumen">
              <CustomTextInput
                className="cms-input cms-title-input"
                aria-label="Judul dokumen SOP"
                value={sopDoc.title}
                onChange={(e) => editSop((s) => { s.title = e.target.value; })}
              />
            </Labeled>
            <Labeled label="Kategori">
              <CustomTextInput
                className="cms-input"
                aria-label="Kategori dokumen SOP"
                value={sopDoc.category}
                onChange={(e) => editSop((s) => { s.category = e.target.value; })}
              />
            </Labeled>
            <Labeled label="Tujuan dokumen">
              <TextArea
                ariaLabel="Tujuan dokumen SOP"
                value={sopDoc.purpose}
                onChange={(v) => editSop((s) => { s.purpose = v; })}
              />
            </Labeled>
            <Labeled label="Kapan dipakai">
              <TextArea
                ariaLabel="Kapan dokumen SOP dipakai"
                value={sopDoc.useWhen}
                onChange={(v) => editSop((s) => { s.useWhen = v; })}
              />
            </Labeled>

            <h4 className="cms-section-title">Isi dokumen ({sopDoc.sections.length} bagian)</h4>
            {sopDoc.sections.map((section, si) => (
              <section key={si} className="cms-block">
                <div className="cms-block-head">
                  <b>Bagian {si + 1}</b>
                  <RowTools
                    label={`bagian ${si + 1}`}
                    onUp={si > 0 ? () => editSop((s) => move(s.sections, si, -1)) : undefined}
                    onDown={si < sopDoc.sections.length - 1
                      ? () => editSop((s) => move(s.sections, si, 1))
                      : undefined}
                    onDelete={() => editSop((s) => { s.sections.splice(si, 1); })}
                  />
                </div>
                <Labeled label="Judul bagian">
                  <CustomTextInput
                    className="cms-input"
                    aria-label={`Judul bagian SOP ${si + 1}`}
                    value={section.heading}
                    onChange={(e) => editSop((s) => {
                      const sec = s.sections[si];
                      if (sec) sec.heading = e.target.value;
                    })}
                  />
                </Labeled>
                <span className="cms-field-label">Butir instruksi</span>
                {section.items.map((item, ii) => (
                  <div key={ii} className="cms-row">
                    <TextArea
                      ariaLabel={`Butir ${ii + 1} bagian SOP ${si + 1}`}
                      value={item}
                      onChange={(v) => editSop((s) => {
                        const sec = s.sections[si];
                        if (sec) sec.items[ii] = v;
                      })}
                    />
                    <RowTools
                      label={`butir ${ii + 1}`}
                      onUp={ii > 0 ? () => editSop((s) => {
                        const sec = s.sections[si];
                        if (sec) move(sec.items, ii, -1);
                      }) : undefined}
                      onDown={ii < section.items.length - 1 ? () => editSop((s) => {
                        const sec = s.sections[si];
                        if (sec) move(sec.items, ii, 1);
                      }) : undefined}
                      onDelete={() => editSop((s) => {
                        s.sections[si]?.items.splice(ii, 1);
                      })}
                    />
                  </div>
                ))}
                <button
                  className="cms-mini-btn cms-add-inline"
                  onClick={() => editSop((s) => {
                    s.sections[si]?.items.push("");
                  })}
                >
                  + Tambah butir
                </button>
              </section>
            ))}
            <button
              className="btn ghost cms-add"
              onClick={() => editSop((s) => {
                s.sections.push({ heading: "Bagian baru", items: [""] });
              })}
            >
              + Tambah bagian
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/* ---------- Pratinjau pembeli ---------- */

function PreviewTab({ doc }: { doc: CmsDocument }) {
  const [openBab, setOpenBab] = useState(0);
  const [openSop, setOpenSop] = useState(-1);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const total = counts(doc.content);
  const tayang = doc.status === "tayang";

  const toggleChecked = (key: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <div>
      <div className={`cms-preview-banner${tayang ? " tayang" : ""}`} role="status">
        <b>{doc.status === "belum" ? "Status: belum ada dokumen" : tayang ? "Status: Tayang" : "Status: Draf"}</b>
        <span>
          {tayang
            ? "Versi di bawah inilah yang dibaca pembeli."
            : "Pembeli belum melihat versi ini. Di bawah adalah tampilan yang akan tampil begitu statusnya diubah jadi Tayang."}
          {" "}Pratinjau mengikuti isi editor saat ini, termasuk yang belum tersimpan.
        </span>
      </div>

      <div className="cms-preview">
        <div className="cms-preview-hero">
          <span className="chip orange">Blueprint Ide Bisnis</span>
          <h4>{doc.title}</h4>
          <p>
            {total.bab} bab · {total.section} subbab · checklist {total.checklist} ·{" "}
            worksheet {total.field} kolom · {total.sop} dokumen SOP
          </p>
        </div>

        {doc.content.chapters.map((chapter, bi) => {
          const open = openBab === bi;
          const groups = doc.content.worksheet[bi] ?? [];
          return (
            <section key={bi} className="cms-preview-bab">
              <button
                className="cms-preview-bab-head"
                aria-expanded={open}
                onClick={() => setOpenBab(open ? -1 : bi)}
              >
                <span className="cms-list-num">{bi + 1}</span>
                <span className="cms-list-main">
                  <b>{chapter.title}</b>
                  <span>{chapter.subtitle}</span>
                </span>
                <span className="chev">{open ? "▾" : "▸"}</span>
              </button>
              {open && (
                <div className="cms-preview-body">
                  {chapter.summary && <p className="cms-preview-summary">{chapter.summary}</p>}
                  {chapter.sections.map((section, si) => (
                    <div key={si} className="cms-preview-section">
                      <h5>{section.heading}</h5>
                      {(section.paragraphs ?? []).filter(Boolean).map((p, pi) => (
                        <p key={pi}>{p}</p>
                      ))}
                      {(section.bullets ?? []).filter(Boolean).length > 0 && (
                        <ul>
                          {(section.bullets ?? []).filter(Boolean).map((b, i) => (
                            <li key={i}>{b}</li>
                          ))}
                        </ul>
                      )}
                      {section.note?.trim() && (
                        <p className="cms-preview-note">{section.note}</p>
                      )}
                    </div>
                  ))}

                  {chapter.checklist.length > 0 && (
                    <div className="cms-preview-section">
                      <h5>Checklist bab ini</h5>
                      {chapter.checklist.map((item, ci) => {
                        const key = `${bi}-${ci}`;
                        const group = groups.find((g) => g.checklistIndex === ci);
                        return (
                          <div key={ci} className="cms-preview-check">
                            <button
                              className={`cms-check${checked.has(key) ? " on" : ""}`}
                              aria-pressed={checked.has(key)}
                              aria-label={`Tandai checklist: ${item}`}
                              onClick={() => toggleChecked(key)}
                            >
                              <span className="cms-check-box">{checked.has(key) ? "✓" : ""}</span>
                              <span>{item}</span>
                            </button>
                            {group && group.fields.length > 0 && (
                              <div className="cms-preview-fields">
                                {group.hint && <p className="cms-field-hint">{group.hint}</p>}
                                {group.fields.map((field) => (
                                  <div key={field.key} className="cms-field">
                                    <span className="cms-field-label">
                                      {field.label}
                                      {field.unit ? ` (${field.unit})` : ""}
                                      {field.required ? " · kolom inti" : ""}
                                    </span>
                                    <div
                                      className={`cms-fake-input${field.type === "textarea" ? " tall" : ""}`}
                                    >
                                      {field.placeholder || "Isian pembeli…"}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {chapter.documents.length > 0 && (
                    <div className="cms-preview-section">
                      <h5>Dokumen SOP bab ini</h5>
                      <div className="cms-counts">
                        {chapter.documents.map((id) => {
                          const sopDoc = doc.content.sop.find((s) => s.id === id);
                          return sopDoc ? (
                            <span key={id} className="chip blue">{sopDoc.title}</span>
                          ) : null;
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          );
        })}

        <div className="cms-preview-hero" style={{ marginTop: 22 }}>
          <span className="chip blue">Template SOP</span>
          <h4>{total.sop} dokumen siap pakai</h4>
          <p>Dokumen SOP yang menyertai blueprint ini.</p>
        </div>
        {doc.content.sop.map((sopDoc, i) => {
          const open = openSop === i;
          return (
            <section key={sopDoc.id} className="cms-preview-bab">
              <button
                className="cms-preview-bab-head"
                aria-expanded={open}
                onClick={() => setOpenSop(open ? -1 : i)}
              >
                <span className="cms-list-num">{i + 1}</span>
                <span className="cms-list-main">
                  <b>{sopDoc.title}</b>
                  <span>{sopDoc.category}</span>
                </span>
                <span className="chev">{open ? "▾" : "▸"}</span>
              </button>
              {open && (
                <div className="cms-preview-body">
                  {sopDoc.purpose && (
                    <p><b>Tujuan.</b> {sopDoc.purpose}</p>
                  )}
                  {sopDoc.useWhen && (
                    <p><b>Kapan dipakai.</b> {sopDoc.useWhen}</p>
                  )}
                  {sopDoc.sections.map((section, si) => (
                    <div key={si} className="cms-preview-section">
                      <h5>{section.heading}</h5>
                      <ul>
                        {section.items.filter(Boolean).map((item, ii) => (
                          <li key={ii}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
