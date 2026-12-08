import { NextResponse } from 'next/server';
import { isDefaultPin, verifyPin } from '../../../../lib/db';
import {
  assertSameOrigin,
  checkLoginRateLimit,
  clearLoginFailures,
  clientIp,
  recordLoginFailure,
  sessionCookie,
} from '../../../../lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  let body;
  try {
    assertSameOrigin(request);
    body = await request.json();
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Invalid JSON' }, { status: err.status || 400 });
  }

  const ip = clientIp(request);
  try {
    checkLoginRateLimit(ip);
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: err.status || 429 });
  }

  const pin = typeof body.pin === 'string' ? body.pin : '';
  if (!/^\d{4,6}$/.test(pin) || !(await verifyPin(pin))) {
    recordLoginFailure(ip);
    return NextResponse.json({ error: 'Wrong PIN' }, { status: 403 });
  }

  clearLoginFailures(ip);
  const response = NextResponse.json({ ok: true, admin_pin_is_default: await isDefaultPin() });
  response.cookies.set(sessionCookie());
  return response;
}
