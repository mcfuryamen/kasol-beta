/**
 * Tes sinkron blueprint katalog/CMS/terbitan web.
 * Jalankan: bun scripts/test-blueprint-sync.mjs
 * Tanpa jaringan/produksi.
 */
import assert from "node:assert";
import {
  blueprintCategory,
  blueprintChapterCount,
  blueprintImageUrl,
  blueprintSyncIssues,
  publishableContentError,
  revisionBaseSlug,
  syncCatalogEntries,
  withBlueprintCategory,
  withBlueprintImage,
} from "../design-src/blueprint-sync.ts";

assert.equal(revisionBaseSlug("es-teh-jumbo-optimasi-1"), "es-teh-jumbo");
assert.equal(revisionBaseSlug("es-teh-jumbo"), null);

const full = {
  chapters: [{
    title: "Bab 1",
    subtitle: "Mulai",
    summary: "Ringkasan",
    sections: [{ heading: "Materi", paragraphs: ["Isi materi."], bullets: [] }],
    documents: [],
    checklist: ["Lakukan langkah pertama"],
  }],
};
assert.equal(publishableContentError(full), "");
assert.match(publishableContentError({ chapters: [] }), /masih kosong/);
assert.match(
  publishableContentError({ chapters: [{ ...full.chapters[0], summary: "" }] }),
  /belum punya ringkasan/,
);
assert.match(
  publishableContentError({
    chapters: [{ ...full.chapters[0], sections: [{ heading: "Materi", paragraphs: [""], bullets: [] }] }],
  }),
  /materinya masih kosong/,
);

assert.deepEqual(
  blueprintSyncIssues({
    status: "tayang",
    inCatalog: false,
    catalogStatus: "",
    catalogVisible: false,
    catalogDuplicates: 0,
    publicStatus: "tayang",
    publicChapters: 9,
    publishedRevisions: 0,
  }),
  ["published_tanpa_katalog"],
);
assert.deepEqual(
  blueprintSyncIssues({
    status: "tayang",
    inCatalog: true,
    catalogStatus: "tampil",
    catalogVisible: true,
    catalogDuplicates: 1,
    publicStatus: "",
    publicChapters: 0,
    publishedRevisions: 1,
  }),
  ["published_tanpa_terbitan", "katalog_dobel", "revisi_published_dobel"],
);

// Dobel slug/key: satu utama tampil, dobel disembunyikan, tidak dihapus.
const deduped = syncCatalogEntries({
  catalog: [
    { key: "IB-ES-TEH-JUMBO", slug: "es-teh-jumbo", status: "tampil", visible: true, packages: { blueprint: { price: 15000 } } },
    { key: "IB-ES-TEH-JUMBO", slug: "es-teh-jumbo", status: "tampil", visible: true, packages: { blueprint: { price: 79000 } } },
    { key: "IB-LAIN", slug: "lain", status: "tampil", visible: true },
  ],
  slug: "es-teh-jumbo",
  key: "IB-ES-TEH-JUMBO",
  tayang: true,
  now: "2026-12-13T00:00:00.000Z",
  patchPrimary: (entry) => ({ ...entry, name: "Es Teh Jumbo Gerobakan" }),
});
assert.equal(deduped.catalog.length, 3);
assert.equal(deduped.catalog.filter((e) => e.slug === "es-teh-jumbo" && e.visible).length, 1);
assert.equal(deduped.catalog[1].duplicateOf, "es-teh-jumbo");
assert.equal(deduped.catalog[1].visible, false);
assert.equal(deduped.catalog[2].visible, true);

// Published tanpa katalog: entri dibuat tampil.
const created = syncCatalogEntries({
  catalog: [],
  slug: "mie-ayam-gerobakan",
  key: "IB-MIE-AYAM-GEROBAKAN",
  tayang: true,
  now: "2026-12-13T00:00:00.000Z",
  patchPrimary: (entry) => entry,
  createPrimary: () => ({ key: "IB-MIE-AYAM-GEROBAKAN", name: "Mie Ayam Gerobakan" }),
});
assert.equal(created.catalog.length, 1);
assert.equal(created.catalog[0].status, "tampil");
assert.equal(created.catalog[0].visible, true);

// Draft konten tidak membuat katalog; simpan harga draft boleh.
const draftContent = syncCatalogEntries({
  catalog: [],
  slug: "draft-baru",
  tayang: false,
  now: "2026-12-13T00:00:00.000Z",
  patchPrimary: (entry) => entry,
  createPrimary: () => ({ key: "IB-DRAFT-BARU" }),
});
assert.equal(draftContent.catalog.length, 0);
const draftPrice = syncCatalogEntries({
  catalog: [],
  slug: "draft-baru",
  tayang: false,
  createWhenDraft: true,
  now: "2026-12-13T00:00:00.000Z",
  patchPrimary: (entry) => entry,
  createPrimary: () => ({ key: "IB-DRAFT-BARU" }),
});
assert.equal(draftPrice.catalog[0].status, "draft");
assert.equal(draftPrice.catalog[0].visible, false);

// Gambar: meta.image_url kanonis, katalog jadi fallback, kosong jujur.
assert.equal(
  blueprintImageUrl({ image_url: " https://cdn/meta.webp " }, { image_url: "https://cdn/katalog.webp" }),
  "https://cdn/meta.webp",
);
assert.equal(blueprintImageUrl({}, { imageUrl: "https://cdn/katalog.webp" }), "https://cdn/katalog.webp");
assert.equal(blueprintImageUrl({}, {}), "");
assert.deepEqual(
  withBlueprintImage({ slug: "x" }, "https://cdn/x.webp"),
  { slug: "x", image_url: "https://cdn/x.webp", imageUrl: "https://cdn/x.webp" },
);
assert.deepEqual(
  withBlueprintImage({ slug: "x", image_url: "a", imageUrl: "a" }, ""),
  { slug: "x" },
);

// Jumlah bab: meta.counts.chapters kanonis, 0/kosong tidak menutupi fallback.
assert.equal(blueprintChapterCount({ counts: { chapters: 9 } }, { chapterCount: 0 }), 9);
assert.equal(blueprintChapterCount({}, { chapterCount: 0 }, { content: full }), 1);
assert.equal(blueprintChapterCount({ chapterCount: "10" }), 10);
assert.equal(blueprintChapterCount({}, { chapterCount: 0 }, null), 0);

console.log("blueprint-sync: semua lolos");

// Kategori: katalog Supabase menang, meta fallback, kosong jujur.
assert.equal(blueprintCategory({ category: "Kuliner" }, { category: "Jasa" }), "Kuliner");
assert.equal(blueprintCategory({}, { kategori: "Retail" }), "Retail");
assert.equal(blueprintCategory({}, {}), "");
assert.deepEqual(withBlueprintCategory({ slug: "x" }, " Kuliner "),
  { slug: "x", category: "Kuliner", kategori: "Kuliner" });
assert.deepEqual(withBlueprintCategory({ slug: "x", category: "Kuliner", kategori: "Kuliner" }, ""),
  { slug: "x" });
