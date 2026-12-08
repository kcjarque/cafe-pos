export const FALLBACK_SETTINGS = {
  cafe_name: 'BossLabs Café',
  receipt_header: '',
  receipt_footer: 'Thank you!',
  currency_symbol: '₱',
  currency_code: 'PHP',
  tax_rate: 0,
  prices_include_tax: false,
  store_open: true,
};

export const METHOD_LABEL = { cash: 'CASH', card: 'CARD', other: 'OTHER' };

export async function api(url, options) {
  const res = await fetch(url, options);
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok) {
    if (res.status === 401 && typeof window !== 'undefined') {
      window.dispatchEvent(new Event('cafe-unauthorized'));
    }
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

export const getJson = (url) => api(url);
export const postJson = (url, body) =>
  api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
export const putJson = (url, body) =>
  api(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });

export function money(cents, settings) {
  const symbol = (settings && settings.currency_symbol) || '₱';
  const value = (cents || 0) / 100;
  const text = Number.isInteger(value) ? value.toLocaleString('en-PH') : value.toFixed(2);
  return `${symbol}${text}`;
}

export function localDateStr(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(d);
}

export function timeStr(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function orderNo(n) {
  return `#${String(n).padStart(4, '0')}`;
}

export function computeTotals(lines, settings) {
  const subtotal = lines.reduce((a, l) => a + l.unit_price_cents * l.quantity, 0);
  const rate = Number(settings.tax_rate) || 0;
  if (settings.prices_include_tax) {
    const tax = rate > 0 ? Math.round((subtotal * rate) / (100 + rate)) : 0;
    return { subtotal: subtotal - tax, tax, total: subtotal };
  }
  const tax = Math.round((subtotal * rate) / 100);
  return { subtotal, tax, total: subtotal + tax };
}

export function lineTotal(line) {
  return line.unit_price_cents * line.quantity;
}
