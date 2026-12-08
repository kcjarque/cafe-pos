import { NextResponse } from 'next/server';
import { getSettings, isDefaultPin, publicSettings, saveSetting, sha256 } from '../../../lib/db';
import { assertSameOrigin, requireStaff, sessionCookie } from '../../../lib/auth';

export const dynamic = 'force-dynamic';

const TEXT_LIMITS = {
  cafe_name: 60,
  receipt_header: 200,
  receipt_footer: 200,
};

export async function GET() {
  try {
    return NextResponse.json({ settings: publicSettings(await getSettings()) });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: err.status || 500 });
  }
}

export async function PUT(request) {
  let body;
  try {
    requireStaff();
    assertSameOrigin(request);
    body = await request.json();
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Invalid JSON' }, { status: err.status || 400 });
  }

  try {
    const input = body.settings || {};

    if ('cafe_name' in input) {
      const name = String(input.cafe_name || '').trim();
      if (!name) return NextResponse.json({ error: 'Cafe name is required' }, { status: 400 });
      await saveSetting('cafe_name', name.slice(0, TEXT_LIMITS.cafe_name));
    }
    for (const key of ['receipt_header', 'receipt_footer']) {
      if (key in input) await saveSetting(key, String(input[key] || '').slice(0, TEXT_LIMITS[key]));
    }
    if ('currency_symbol' in input) {
      const symbol = String(input.currency_symbol || '').trim();
      if (!symbol || symbol.length > 3) {
        return NextResponse.json({ error: 'Currency symbol must be 1–3 characters' }, { status: 400 });
      }
      await saveSetting('currency_symbol', symbol);
    }
    if ('currency_code' in input) {
      const code = String(input.currency_code || '').trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(code)) {
        return NextResponse.json({ error: 'Currency code must be a 3-letter code like PHP' }, { status: 400 });
      }
      await saveSetting('currency_code', code);
    }
    if ('tax_rate' in input) {
      const rate = Number(input.tax_rate);
      if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
        return NextResponse.json({ error: 'Tax rate must be between 0 and 100' }, { status: 400 });
      }
      await saveSetting('tax_rate', rate);
    }
    if ('prices_include_tax' in input) await saveSetting('prices_include_tax', Boolean(input.prices_include_tax));
    if ('store_open' in input) await saveSetting('store_open', Boolean(input.store_open));

    if (body.new_pin) {
      const pin = String(body.new_pin);
      if (!/^\d{4,6}$/.test(pin)) {
        return NextResponse.json({ error: 'PIN must be 4–6 digits' }, { status: 400 });
      }
      await saveSetting('admin_pin_hash', sha256(pin));
    }

    const settings = publicSettings(await getSettings());
    const response = NextResponse.json({
      ok: true,
      settings,
      admin_pin_is_default: await isDefaultPin(),
    });
    if (body.new_pin) response.cookies.set(sessionCookie());
    return response;
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: err.status || 500 });
  }
}
