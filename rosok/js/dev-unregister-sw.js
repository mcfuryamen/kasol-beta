// DEV ONLY: auto-unregister service worker saat develop lokal, biar gak
// nabrak cache lama. Dijaga hostname supaya TIDAK jalan di produksi —
// di produksi SW harus tetap terpasang (janji offline-first PWA).
// Port 8084 = port dev resmi rosok (registry: ../CONTEXT.md).
// Ini khusus server pengembangan; jangan masukkan ke CORE_ASSETS service worker.
// Port/paritas kaki5 (js/dev-unregister-sw.js). Audit 2026-11-08 P3-10:
// `js/app.js` selalu mendaftarkan SW; di dev lokal cache lama dapat menyajikan
// kode basi. Berkas ini dimuat di <head> sebelum modul app.js.
// AUDIT 2026-12-04: dulu papannya bolong — berkas ini mencabut SW lalu
// `js/app.js` mendaftarkannya LAGI setelah __ksrDevSwReady selesai, jadi SW
// selalu hidup di dev dan berkas basi bisa disajikan. Sekarang flag
// __ksrDevNoSw dipasang di sini dan registrasi di app.js dipagari olehnya.
// Wajib file eksternal (bukan <script> inline) dan dimuat di <head> index.html
// SEBELUM modul app.js, supaya unregister jalan lebih dulu.
(function () {
  var isLocalDev = navigator.serviceWorker && (
    location.protocol === 'http:' && (
      location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1' ||
      location.port === '8084' ||
      location.port === '5173' ||
      location.hostname.startsWith('192.168.') ||
      location.hostname.startsWith('10.') ||
      location.hostname.endsWith('.local') ||
      !location.hostname.includes('.') // custom dev domains tanpa TLD
    )
  );
  if (isLocalDev) {
    window.__ksrDevNoSw = true;
    window.__ksrDevSwReady = navigator.serviceWorker.getRegistrations().then(function (registrations) {
      return Promise.all(registrations.map(function (registration) {
        return registration.unregister();
      })).then(function () {
        if (registrations.length) console.log('[DEV] Service worker unregistered');
      });
    });
  } else {
    // Produksi: flag tetap didefinisikan (false) supaya pagar di app.js eksplisit.
    window.__ksrDevNoSw = false;
    window.__ksrDevSwReady = Promise.resolve();
  }
})();
