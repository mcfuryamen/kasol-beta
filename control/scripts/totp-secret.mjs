#!/usr/bin/env node
/**
 * Buat secret TOTP admin Control (dijalankan PEMILIK secara lokal).
 * Jalankan: node scripts/totp-secret.mjs
 *
 * Keluaran hanya tampil di terminal ini: simpan secret ke env Vercel
 * CONTROL_ADMIN_TOTP_SECRET (beta & live) dan daftarkan URI-nya ke
 * aplikasi authenticator. Jangan commit secret, jangan kirim lewat chat.
 * Login tetap kata sandi saja sampai env itu terisi + redeploy manual.
 */
import { randomBytes } from 'node:crypto';
import { encodeBase32 } from '../api/_totp.js';

const secret = encodeBase32(randomBytes(20));
const label = encodeURIComponent('Kasol Control:admin');
const uri = `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent('Kasol Control')}&digits=6&period=30`;
console.log('CONTROL_ADMIN_TOTP_SECRET=' + secret);
console.log('URI authenticator: ' + uri);
console.log('Simpan keduanya sekarang; script ini tidak menyimpan apa pun.');
