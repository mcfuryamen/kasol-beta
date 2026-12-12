// ==================== POS SYNC (ESM) — Item 5(f) ====================
// Persistensi keranjang + order ditahan (held), tanpa DOM (pola kaki5
// js/pos.sync.js). Keranjang laundry = array [{pid, qty}] (qty = kg desimal
// untuk kiloan) — BUKAN map kaki5. Cart dipegang inline (`let cart` di
// index.html) dan diakses modul ini lewat jembatan LaundryCore
// (getCart/setCart) supaya tidak ada duplikat state.
//   • keranjang aktif  → localStorage 'ksldry-cart' (pulih saat reload)
//   • order ditahan    → localStorage 'ksldry_held_orders' (daftar, multi-held)
// Held order TIDAK memakai nomor order (nomor LD… baru diterbitkan saat
// order benar-benar disimpan lewat checkout — satu deret, tanpa dobel).
import { getResumedHeldId, setResumedHeldId } from './app-state.js';

const CART_KEY = 'ksldry-cart';
const HELD_KEY = 'ksldry_held_orders';

function _core() {
  return (typeof window !== 'undefined' && window.LaundryCore) ? window.LaundryCore : null;
}
function _getCart() {
  try { const c = _core(); if (c && typeof c.getCart === 'function') return c.getCart() || []; } catch (_) {}
  return [];
}
function _setCart(lines) {
  try { const c = _core(); if (c && typeof c.setCart === 'function') { c.setCart(lines || []); return true; } } catch (_) {}
  return false;
}

export function saveCart() {
  try {
    const lines = _getCart();
    localStorage.setItem(CART_KEY, JSON.stringify(lines));
  } catch (e) {
    console.warn('[POS] gagal menyimpan keranjang:', e && e.message ? e.message : e);
  }
}

export function loadCart() {
  try {
    const raw = localStorage.getItem(CART_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const lines = parsed.filter(c => c && typeof c.pid === 'string' && Number(c.qty) > 0);
    _setCart(lines);
    return lines;
  } catch (e) {
    console.warn('[POS] keranjang tersimpan rusak — tidak bisa dipulihkan:', e && e.message ? e.message : e);
    return [];
  }
}

export function clearCartStorage() {
  try { localStorage.removeItem(CART_KEY); } catch (_) {}
}

// ---- Held orders ----
export function listHeld() {
  try {
    const raw = localStorage.getItem(HELD_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (_) { return []; }
}

function _saveHeld(list) {
  try { localStorage.setItem(HELD_KEY, JSON.stringify(list)); } catch (_) {}
}

/**
 * Tahan keranjang aktif sebagai held order baru. Keranjang dikosongkan.
 * @param {string} label label opsional (mis. nama pelanggan)
 * @returns {Object|null} held order yang dibuat
 */
export function tahanOrder(label) {
  const lines = _getCart();
  if (!lines.length) return null;
  const list = listHeld();
  const held = {
    id: 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    label: String(label || '').trim(),
    waktu: Date.now(),
    lines: lines.map(c => ({ pid: c.pid, qty: c.qty })),
  };
  list.push(held);
  _saveHeld(list);
  _setCart([]);
  setResumedHeldId(null);
  try { localStorage.removeItem(CART_KEY); } catch (_) {}
  return held;
}

/** Buka held order ke keranjang (row tetap ada sampai dibayar / ditahan ulang). */
export function bukaHeld(id) {
  const held = listHeld().find(h => h && h.id === id);
  if (!held) return null;
  _setCart((held.lines || []).map(c => ({ pid: c.pid, qty: c.qty })));
  setResumedHeldId(held.id);
  saveCart();
  return held;
}

/** Hapus satu held order (tanpa checkout). */
export function hapusHeld(id) {
  const list = listHeld().filter(h => h && h.id !== id);
  _saveHeld(list);
  if (getResumedHeldId() === id) setResumedHeldId(null);
  return list;
}

/**
 * Held order selesai dibayar (checkout dari keranjang yang dibuka dari held):
 * hapus row held-nya supaya tidak dobel. Dipanggil checkout setelah order
 * tersimpan — nomor LD… order baru diterbitkan normal (deret checkout).
 */
export function selesaikanHeld(id) {
  if (!id) return;
  hapusHeld(id);
}
