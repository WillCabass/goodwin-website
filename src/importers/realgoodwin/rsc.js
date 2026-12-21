// Minimal parser for Next.js App Router "flight" payloads (self.__next_f.push(...)).
// realgoodwin.com (Nestopa) renders all listing data into this payload, so no private API is needed.

function payload(html) {
  const re = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)<\/script>/g;
  let out = '', m;
  while ((m = re.exec(html))) out += JSON.parse('"' + m[1] + '"');
  return out;
}

// Rows look like `<hex id>:<json>\n` or `<hex id>:T<hex byte length>,<text>` (no newline after text).
function rows(full) {
  const b = Buffer.from(full, 'utf8');
  const out = {};
  let i = 0;
  while (i < b.length) {
    if (b[i] === 0x0a) { i++; continue; }
    const c = b.indexOf(0x3a, i); // ':'
    if (c < 0) break;
    const key = b.subarray(i, c).toString();
    i = c + 1;
    if (b[i] === 0x54) { // 'T'
      const comma = b.indexOf(0x2c, i);
      const len = parseInt(b.subarray(i + 1, comma).toString(), 16);
      out[key] = b.subarray(comma + 1, comma + 1 + len).toString('utf8');
      i = comma + 1 + len;
      continue;
    }
    let nl = b.indexOf(0x0a, i);
    if (nl < 0) nl = b.length;
    const v = b.subarray(i, nl).toString('utf8');
    i = nl + 1;
    try { out[key] = JSON.parse(v); } catch { out[key] = v; }
  }
  return out;
}

// Resolve "$<hex>" references (text rows / shared objects) and "$D<date>" values inside a data object.
function resolve(v, rws, depth = 0) {
  if (depth > 50) return v;
  if (typeof v === 'string') {
    if (/^\$[0-9a-f]+$/.test(v)) {
      const r = rws[v.slice(1)];
      return r === undefined ? null : resolve(r, rws, depth + 1);
    }
    if (v.startsWith('$D')) return v.slice(2);
    if (v === '$undefined') return null;
    return v;
  }
  if (Array.isArray(v)) return v.map(x => resolve(x, rws, depth + 1));
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = resolve(x, rws, depth + 1);
    return o;
  }
  return v;
}

// Find every object in the tree that has `key`.
function* findWithKey(node, key, depth = 0) {
  if (depth > 200 || !node || typeof node !== 'object') return;
  if (!Array.isArray(node) && Object.prototype.hasOwnProperty.call(node, key)) yield node;
  for (const v of Array.isArray(node) ? node : Object.values(node)) yield* findWithKey(v, key, depth + 1);
}

function parse(html) {
  return rows(payload(html));
}

module.exports = { payload, rows, resolve, findWithKey, parse };
