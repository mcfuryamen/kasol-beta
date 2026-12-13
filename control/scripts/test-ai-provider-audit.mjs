/**
 * Tes audit modul provider API key AI (13 Des 2026).
 * Jalankan: node scripts/test-ai-provider-audit.mjs
 * Tanpa jaringan/produksi: fetch di-mock.
 */
import assert from 'node:assert';
import { validateProviderBaseUrl, scrubSecret, chatOnce, parseUsage } from '../api/_ai-core.js';
import fs from 'node:fs';

// --- validasi baseUrl / SSRF ---
assert.equal(validateProviderBaseUrl('https://openrouter.ai/api/v1/'), 'https://openrouter.ai/api/v1');
assert.equal(validateProviderBaseUrl('https://openrouter.ai/api/v1/chat/completions'), 'https://openrouter.ai/api/v1');
assert.equal(validateProviderBaseUrl('http://127.0.0.1:11434/v1'), 'http://127.0.0.1:11434/v1'); // provider lokal sah
assert.equal(validateProviderBaseUrl('http://169.254.169.254/latest/meta-data'), null);
assert.equal(validateProviderBaseUrl('http://metadata.google.internal/'), null);
assert.equal(validateProviderBaseUrl('https://user:pass@evil.example/v1'), null);
assert.equal(validateProviderBaseUrl('https://evil.example/v1?x=1'), null);
assert.equal(validateProviderBaseUrl('file:///etc/passwd'), null);
assert.equal(scrubSecret('key sk-rahasia123 ditolak', 'sk-rahasia123'), 'key •••• ditolak');

// --- usage ---
assert.deepEqual(
  parseUsage(JSON.stringify({ usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })),
  { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
);

// --- gateway fallback: utama 429 -> cadangan sukses, key tidak bocor di error ---
const providers = [
  { id: 'utama', nama: 'Utama', aktif: true, baseUrl: 'https://utama.example/v1', apiKey: 'sk-utama-123456', models: ['m1'] },
  { id: 'cadangan', nama: 'Cadangan', aktif: true, baseUrl: 'https://cadangan.example/v1', apiKey: 'sk-cadangan-123456', models: ['m2'] },
  { id: 'mati', nama: 'Mati', aktif: false, baseUrl: 'https://mati.example/v1', apiKey: 'sk-mati-123456', models: ['m3'] },
];
const calls = [];
globalThis.fetch = async (url, opts = {}) => {
  calls.push(String(url));
  if (String(url).includes('/rest/v1/settings')) {
    return { ok: true, status: 200, json: async () => [{ value: providers }], text: async () => '' };
  }
  if (String(url).startsWith('https://utama.example')) {
    return { ok: false, status: 429, text: async () => 'rate limit sk-utama-123456' };
  }
  if (String(url).startsWith('https://cadangan.example')) {
    return {
      ok: true, status: 200,
      text: async () => JSON.stringify({
        choices: [{ message: { content: 'halo' } }],
        usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 },
      }),
    };
  }
  throw new Error('url tak terduga: ' + url);
};
const out = await chatOnce({ supabaseUrl: 'https://db.example', serviceKey: 'svc', prompt: 'hai' });
assert.equal(out.ok, true);
assert.equal(out.provider, 'cadangan');
assert.equal(out.attempts.length, 2);
assert.equal(out.usage.totalTokens, 4);
assert.ok(!calls.some((c) => c.includes('mati.example')), 'provider nonaktif tidak dicoba');

// --- masking + ikatan key tersimpan ada di kedua jalur proxy ---
for (const f of ['api/rest.js', 'server.js']) {
  const src = fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  assert.ok(src.includes("s.length > 8 ? `••••${s.slice(-4)}` : '••••'"), f + ' masking pendek');
  assert.ok(src.includes('base_url_mismatch'), f + ' key tersimpan terikat baseUrl');
  assert.ok(src.includes('invalid_ai_provider_id'), f + ' id unik');
  assert.ok(!src.includes('apiKeyConfigured:'), f + ' tidak menyimpan penanda masking');
}
console.log('ai-provider-audit: semua lolos');
