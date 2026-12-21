// Test harness: boots the real server on a free port with a fresh seeded database in a temp folder.
// Used by every test file (node --test). No extra dependencies: Node's built-in test runner + fetch.
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');

const ROOT = path.join(__dirname, '..');
const ADMIN = { email: 'admin@goodwin.local', password: 'goodwin2026' };

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); });
    s.on('error', reject);
  });
}

// Start a server. env overrides go on top of a quiet test environment (no background jobs, no sync).
async function startServer(env = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gw-test-'));
  const baseEnv = { ...process.env, DATA_DIR: dataDir, NODE_ENV: 'test', JOBS: '0', RG_SYNC: '0', BASE_URL: '', NOINDEX: '0', SESSION_SECRET: 'test-secret-' + Math.random() };
  delete baseEnv.BASE_URL;
  execFileSync(process.execPath, ['src/seed.js'], { cwd: ROOT, env: baseEnv, stdio: 'ignore' });
  const port = await freePort();
  const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...baseEnv, PORT: String(port), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', d => { log += d; });
  child.stderr.on('data', d => { log += d; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(base + '/healthz'); if (r.ok) break; } catch { /* not up yet */ }
    if (child.exitCode !== null) throw new Error('server exited:\n' + log);
    await new Promise(r => setTimeout(r, 100));
  }
  return {
    base, dataDir,
    log: () => log,
    async stop() { child.kill(); await new Promise(r => child.once('exit', r)); fs.rmSync(dataDir, { recursive: true, force: true }); },
  };
}

// Minimal browser-like client: keeps cookies, never follows redirects (tests check them).
class Client {
  constructor(base) { this.base = base; this.jar = new Map(); }
  cookieHeader() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '); }
  store(res) {
    for (const c of res.headers.getSetCookie ? res.headers.getSetCookie() : []) {
      const [pair] = c.split(';'); const i = pair.indexOf('=');
      this.jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
  }
  async req(method, url, { body, headers = {}, form, json } = {}) {
    const h = { ...headers };
    if (this.jar.size) h.cookie = this.cookieHeader();
    if (form) { body = new URLSearchParams(form).toString(); h['content-type'] = 'application/x-www-form-urlencoded'; }
    if (json) { body = JSON.stringify(json); h['content-type'] = 'application/json'; }
    // same-origin requests, like a real browser form post
    if (method !== 'GET' && method !== 'HEAD' && !('origin' in h)) h.origin = this.base;
    const res = await fetch(url.startsWith('http') ? url : this.base + url, { method, headers: h, body, redirect: 'manual' });
    this.store(res);
    return res;
  }
  get(url, o) { return this.req('GET', url, o); }
  post(url, o) { return this.req('POST', url, o); }
  async login(email = ADMIN.email, password = ADMIN.password) {
    await this.get('/admin/login');
    const r = await this.post('/admin/login', { form: { email, password } });
    if (r.status !== 302) throw new Error(`login failed for ${email}: ${r.status}`);
    return r;
  }
}

// href/src values from an HTML page, resolved against the page URL, same host only
function links(html, pageUrl, base) {
  const out = new Set();
  const re = /\s(?:href|src)\s*=\s*"([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) {
    const raw = m[1].replace(/&amp;/g, '&');
    if (/^(mailto:|tel:|javascript:|data:|#|https?:\/\/(?!127\.0\.0\.1))/i.test(raw) || raw.includes('<%')) continue;
    try {
      const u = new URL(raw, pageUrl);
      if (u.origin !== new URL(base).origin) continue;
      u.hash = '';
      out.add(u.pathname + u.search);
    } catch { /* ignore bad URL */ }
  }
  return [...out];
}

module.exports = { startServer, Client, links, ADMIN, ROOT };
