import { NextResponse } from 'next/server';
import { createOrder, getSettings, todayStr } from '../../../../lib/db';
import { resolveOrderItems } from '../../../../lib/menu';
import { assertSameOrigin, clientIp } from '../../../../lib/auth';

export const dynamic = 'force-dynamic';

const PICKUP_OPTIONS = ['ASAP (~10 min)', '15 minutes', '20 minutes', '30 minutes'];
const ORDER_WINDOW_MS = 10 * 60 * 1000;
const MAX_ORDERS = 20;
const recentOrders = new Map();

function checkOrderRateLimit(ip) {
  const now = Date.now();
  const stamps = (recentOrders.get(ip) || []).filter((t) => now - t < ORDER_WINDOW_MS);
  recentOrders.set(ip, stamps);
  if (stamps.length >= MAX_ORDERS) return false;
  stamps.push(now);
  return true;
}

export async function POST(request) {
  let body;
  try {
    assertSameOrigin(request);
    body = await request.json();
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Invalid JSON' }, { status: err.status || 400 });
  }

  const settings = await getSettings();
  if (settings.store_open === false) {
    return NextResponse.json({ error: 'Online ordering is paused right now' }, { status: 409 });
  }

  if (!checkOrderRateLimit(clientIp(request))) {
    return NextResponse.json({ error: 'Too many orders from this device. Try again in a few minutes.' }, { status: 429 });
  }

  const customerName = String(body.customer_name || '').trim().slice(0, 60);
  if (!customerName) {
    return NextResponse.json({ error: 'Please enter a name for the order' }, { status: 400 });
  }

  const pickupTime = PICKUP_OPTIONS.includes(body.pickup_time) ? body.pickup_time : PICKUP_OPTIONS[0];
  const clientId =
    typeof body.client_id === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(body.client_id) ? body.client_id : null;

  try {
    const items = await resolveOrderItems(body.items);
    const order = await createOrder({
      items,
      businessDate: todayStr(),
      channel: 'online',
      customerName,
      pickupTime,
      note: body.note ? String(body.note).slice(0, 300) : null,
      status: 'open',
      clientId,
    });
    return NextResponse.json({ order, token: order.public_token });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: err.status || 500 });
  }
}
