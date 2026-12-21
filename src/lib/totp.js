// Time-based one-time passwords (RFC 6238) for Google Authenticator, Microsoft Authenticator, 1Password, Authy…
// SHA-1, 6 digits, 30-second steps: the defaults every authenticator app supports.
const crypto = require('crypto');

const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP = 30;

function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const b of buf) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += ALPHA[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALPHA[(value << (5 - bits)) & 31];
  return out;
}
function base32Decode(str) {
  const s = String(str).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0; const out = [];
  for (const ch of s) {
    value = (value << 5) | ALPHA.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

const newSecret = () => base32Encode(crypto.randomBytes(20)); // 160-bit, as RFC 4226 recommends

function codeAt(secret, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
const currentStep = (now = Date.now()) => Math.floor(now / 1000 / STEP);

// Returns the matched time step (to block reuse of the same code), or null.
// Accepts one step of clock drift either way; steps <= lastStep are rejected.
function verify(secret, code, lastStep = 0, now = Date.now()) {
  const c = String(code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(c) || !secret) return null;
  const cur = currentStep(now);
  for (const step of [cur, cur - 1, cur + 1]) {
    if (step <= (lastStep || 0)) continue;
    const a = Buffer.from(codeAt(secret, step)), b = Buffer.from(c);
    if (crypto.timingSafeEqual(a, b)) return step;
  }
  return null;
}

// otpauth:// link that authenticator apps read from the QR code
function uri(secret, account, issuer) {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP}`;
}

// One-time backup codes: shown once, stored as SHA-256 hashes
const hashBackup = c => crypto.createHash('sha256').update(String(c).toLowerCase().replace(/[^a-z0-9]/g, '')).digest('hex');
function newBackupCodes(n = 8) {
  const codes = [];
  for (let i = 0; i < n; i++) { const r = crypto.randomBytes(5).toString('hex'); codes.push(r.slice(0, 5) + '-' + r.slice(5)); }
  return { codes, hashes: codes.map(hashBackup) };
}

module.exports = { newSecret, verify, uri, codeAt, currentStep, newBackupCodes, hashBackup, base32Encode, base32Decode };
