/* Tema tersimpan diterapkan sebelum paint pertama (tanpa kedip). */
try {
  if (localStorage.getItem("idebisnis-theme") === "dark") {
    document.documentElement.dataset.theme = "dark";
  }
} catch (e) {
  /* penyimpanan tema best-effort */
}
