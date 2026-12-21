// Renders help/guide texts: {placeholders} → real values for this site, [[copy:value]] → value with a Copy button.
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function vars(baseUrl) {
  const b = String(baseUrl || '').replace(/\/$/, '');
  return {
    site: b + '/', sitemap: b + '/sitemap.xml', mcp: b + '/mcp',
    redirect: b + '/admin/seo/gsc/callback', googleLogin: b + '/admin/auth/google/callback',
  };
}
function render(text, v) {
  const fill = s => s.replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));
  return String(text || '')
    .replace(/\[\[copy:(.+?)\]\]/g, (m, val) => {
      const x = fill(val);
      return `<span class="copy"><code>${esc(x)}</code><button type="button" class="btn sec sm" data-copy="${esc(x)}">Copy</button></span>`;
    })
    .replace(/\{(site|sitemap|mcp|redirect|googleLogin)\}/g, (m, k) => esc(v[k]));
}
module.exports = { vars, render };
