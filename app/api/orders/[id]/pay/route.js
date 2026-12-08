import { NextResponse } from 'next/server';
import { payOrder } from '../../../../../lib/db';
import { assertSameOrigin, requireStaff } from '../../../../../lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(request, { params }) {
  const id = Number(params.id);
  if (!Number.isInteger(id)) {
    return NextResponse.json({ error: 'Invalid order id' }, { status: 400 });
  }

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
    body = {};
  }

  try {
    const order = await payOrder(id, {
      method: body.payment_method,
      cashTendered: body.cash_tendered_cents,
    });
    return NextResponse.json({ order });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: err.status || 500 });
  }
}
