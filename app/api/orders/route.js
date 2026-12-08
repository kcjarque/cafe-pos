import { NextResponse } from 'next/server';
import { createOrder, listOrders, todayStr } from '../../../lib/db';
import { resolveOrderItems } from '../../../lib/menu';
import { assertSameOrigin, requireStaff } from '../../../lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    requireStaff();
    const date = new URL(request.url).searchParams.get('date') || todayStr();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json({ error: 'Invalid date' }, { status: 400 });
    }
    return NextResponse.json({ orders: await listOrders(date) });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: err.status || 500 });
  }
}

export async function POST(request) {
  try {
    requireStaff();
    assertSameOrigin(request);
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: err.status || 401 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  try {
    const items = await resolveOrderItems(body.items);
    const order = await createOrder({
      items,
      method: body.payment_method,
      cashTendered: body.cash_tendered_cents,
      businessDate: todayStr(),
      channel: 'pos',
      note: body.note ? String(body.note).slice(0, 300) : null,
      status: 'paid',
    });
    return NextResponse.json({ order });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: err.status || 500 });
  }
}
