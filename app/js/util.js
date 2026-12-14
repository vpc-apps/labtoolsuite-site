/* Lab QC app – small shared helpers (no DOM access except the tiny $ helpers, which are only called in the browser). */

export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function uid(n = 12) {
  const a = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  const cr = (typeof crypto !== 'undefined' && crypto.getRandomValues) ? crypto.getRandomValues(new Uint8Array(n)) : null;
  for (let i = 0; i < n; i++) s += a[(cr ? cr[i] : Math.floor(Math.random() * 256)) % 36];
  return s;
}

export const pad2 = n => String(n).padStart(2, '0');

/* ---------- clock (overridable for tests) ---------- */
let _now = null;
export const clock = {
  now: () => (_now ? new Date(_now.getTime()) : new Date()),
  set: d => { _now = d ? new Date(d) : null; },
};

/** Local calendar date 'YYYY-MM-DD'. */
export function localDate(d) { d = d || clock.now(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
/** Local time 'HH:MM'. */
export function localTime(d) { d = d || clock.now(); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
export const nowStamp = () => clock.now().toISOString();
export const monthOf = d => String(d || '').slice(0, 7);

export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + n);
  return localDate(dt);
}
export function weekday(dateStr) { const [y, m, d] = dateStr.split('-').map(Number); return new Date(y, m - 1, d).getDay(); }
/** Monday of the ISO week that contains dateStr. */
export function weekStart(dateStr) { const wd = weekday(dateStr); return addDays(dateStr, -((wd + 6) % 7)); }
export function daysInMonth(month) { const [y, m] = month.split('-').map(Number); return new Date(y, m, 0).getDate(); }
export function monthDates(month) { const n = daysInMonth(month); const out = []; for (let i = 1; i <= n; i++) out.push(month + '-' + pad2(i)); return out; }
export function prevMonth(month) { const [y, m] = month.split('-').map(Number); const d = new Date(y, m - 2, 1); return d.getFullYear() + '-' + pad2(d.getMonth() + 1); }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WEEKDAYS = WD;
export const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const monthName = m => MONTHS[parseInt(m.slice(5, 7), 10) - 1] + ' ' + m.slice(0, 4);
export const monthShort = m => MONTHS[parseInt(m.slice(5, 7), 10) - 1].slice(0, 3) + ' ' + m.slice(0, 4);

/** Format a 'YYYY-MM-DD' date in the lab's format: DMY -> DD-MM-YYYY, MDY -> MM/DD/YYYY, YMD -> YYYY-MM-DD. */
export function fmtDate(d, fmt) {
  if (!d || !/^\d{4}-\d{2}-\d{2}/.test(d)) return d || '–';
  const y = d.slice(0, 4), m = d.slice(5, 7), dd = d.slice(8, 10);
  if (fmt === 'MDY') return m + '/' + dd + '/' + y;
  if (fmt === 'YMD') return y + '-' + m + '-' + dd;
  return dd + '-' + m + '-' + y;
}
export function fmtDateShort(d, fmt) {
  if (!d) return '';
  const m = d.slice(5, 7), dd = d.slice(8, 10);
  if (fmt === 'MDY') return m + '/' + dd;
  if (fmt === 'YMD') return m + '-' + dd;
  return dd + '-' + m;
}
export function fmtDateLong(d, fmt) { return WD[weekday(d)] + ' ' + fmtDate(d, fmt); }
export function datePlaceholder(fmt) { return fmt === 'MDY' ? 'MM/DD/YYYY' : fmt === 'YMD' ? 'YYYY-MM-DD' : 'DD-MM-YYYY'; }

/**
 * Parse a date typed or imported by a user. Accepts YYYY-MM-DD, D-M-YYYY, D/M/YYYY, D.M.YYYY.
 * For labs using MM/DD/YYYY, slash dates are read month-first. Returns 'YYYY-MM-DD' or ''.
 */
export function parseDate(v, fmt) {
  v = String(v == null ? '' : v).trim();
  let m;
  const ok = (y, mo, d) => {
    const yy = +y, mm = +mo, dd = +d;
    if (!(mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31 && yy > 1900 && yy < 2200)) return '';
    const dt = new Date(yy, mm - 1, dd);
    if (dt.getMonth() !== mm - 1) return '';
    return yy + '-' + pad2(mm) + '-' + pad2(dd);
  };
  if ((m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/))) return ok(m[1], m[2], m[3]);
  if ((m = v.match(/^(\d{1,2})([-\/.])(\d{1,2})\2(\d{4})$/))) {
    if (fmt === 'MDY' && m[2] === '/') return ok(m[4], m[1], m[3]);
    return ok(m[4], m[3], m[1]);
  }
  return '';
}

/** Parse a number typed by a user; accepts a decimal comma ("101,5"). Returns NaN for empty/invalid. */
export function parseNum(v) {
  if (typeof v === 'number') return isFinite(v) ? v : NaN;
  let s = String(v == null ? '' : v).trim().replace(/\s/g, '');
  if (s === '') return NaN;
  if (s.includes(',') && !s.includes('.')) s = s.replace(',', '.');
  else if (s.includes(',') && s.includes('.')) s = s.replace(/,/g, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) return NaN;
  return Number(s);
}

/** Decimal places that suit a value of this size (for limits and statistics). */
export function dpFor(ref) {
  const a = Math.abs(ref);
  if (!isFinite(a)) return 2;
  if (a >= 100) return 1;
  if (a >= 10) return 1;
  if (a >= 1) return 2;
  return 3;
}
/** Format a number with sensible decimals; trailing zeros removed ("94.0" -> "94"). */
export function fmtNum(x, ref, keepZeros) {
  if (x == null || !isFinite(x)) return '–';
  const dp = dpFor(ref == null ? x : ref);
  let s = Number(x).toFixed(dp);
  if (!keepZeros && s.includes('.')) s = s.replace(/\.?0+$/, '');
  if (s === '-0') s = '0';
  return s;
}
export const fmtSD = (z) => (z >= 0 ? '+' : '−') + Math.abs(z).toFixed(1) + ' SD';
export const plural = (n, one, many) => n + ' ' + (n === 1 ? one : (many || one + 's'));

export function initialsOf(name) {
  const p = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!p.length) return '';
  if (p.length === 1) return p[0].slice(0, 3).toUpperCase();
  return (p[0][0] + p[p.length - 1][0]).toUpperCase();
}

export function deepClone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }

/** Seeded random (Park–Miller) for sample data and tests. */
export function seeded(seed) { let s = seed % 2147483647; if (s <= 0) s += 2147483646; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
export function gaussFrom(rnd) { return () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }; }

/* ---------- tiny DOM helpers (browser only) ---------- */
export const $ = (s, el) => (el || document).querySelector(s);
export const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
