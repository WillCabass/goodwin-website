// Dates in the CMS, shown in the time zone and format chosen in Admin → Settings → General.
// Database timestamps are SQLite datetime('now') strings in UTC ("YYYY-MM-DD HH:MM:SS").
const FORMATS = { 'DD.MM.YYYY': 'd.m.Y', 'DD/MM/YYYY': 'd/m/Y', 'MM/DD/YYYY': 'm/d/Y', 'YYYY-MM-DD': 'Y-m-d', 'D MMM YYYY': 'j M Y' };
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

function parse(ts) {
  if (!ts) return null;
  if (ts instanceof Date) return ts;
  const s = String(ts).trim();
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s.replace(' ', 'T') + 'Z');
  return isNaN(d) ? null : d;
}

function parts(d, tz) {
  let p;
  try { p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d); }
  catch { p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d); }
  const o = {}; for (const x of p) o[x.type] = x.value; return o;
}

// mode: 'datetime' (default) | 'date' | 'time' | 'short' (no year, for lists)
function fmtDate(ts, mode = 'datetime', settings = {}) {
  const d = parse(ts); if (!d) return '';
  const o = parts(d, settings.timezone || 'Asia/Bangkok');
  const pat = FORMATS[settings.date_format] || FORMATS['DD.MM.YYYY'];
  let date = pat.replace('Y', o.year).replace('m', o.month).replace('d', o.day).replace('j', String(+o.day)).replace('M', MON[+o.month - 1]);
  if (mode === 'short') date = date.replace(new RegExp('[./\\- ]?' + o.year + '[./\\- ]?'), m => (m.startsWith(o.year) ? '' : m.replace(o.year, '').replace(/[./\- ]$/, '')) ).replace(/^[./\- ]|[./\- ]$/g, '');
  let h = +o.hour, time = `${o.hour}:${o.minute}`;
  if (settings.time_format === '12h') time = `${h % 12 || 12}:${o.minute} ${h < 12 ? 'AM' : 'PM'}`;
  return mode === 'date' ? date : mode === 'time' ? time : `${date} ${time}`;
}

const TIMEZONES = ['Asia/Bangkok', 'Asia/Ho_Chi_Minh', 'Asia/Singapore', 'Asia/Kuala_Lumpur', 'Asia/Jakarta', 'Asia/Makassar', 'Asia/Manila', 'Asia/Hong_Kong', 'Asia/Shanghai', 'Asia/Tokyo', 'Asia/Seoul', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Almaty', 'Europe/Moscow', 'Europe/Istanbul', 'Europe/Kyiv', 'Europe/Berlin', 'Europe/Paris', 'Europe/London', 'UTC', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney'];

module.exports = { fmtDate, FORMATS, TIMEZONES };
