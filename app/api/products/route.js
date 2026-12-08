import { NextResponse } from 'next/server';
import { createProduct, getDb } from '../../../lib/db';
import { sanitizeOptions } from '../../../lib/menu';
import { assertSameOrigin, requireStaff } from '../../../lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  let body;
  try {
    requireStaff();
    assertSameOrigin(request);
    body = await request.json();
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Invalid JSON' }, { status: err.status || 400 });
  }

  try {
    const p = body.product || {};
    const price = parseInt(p.price_cents, 10);
    const categoryId = Number(p.category_id);
    if (!String(p.name || '').trim() || !Number.isFinite(price) || price < 0 || !Number.isInteger(categoryId)) {
      return NextResponse.json({ error: 'Name, category, and a valid price are required' }, { status: 400 });
    }
    if (!getDb().prepare('select id from categories where id = ?').get(categoryId)) {
      return NextResponse.json({ error: 'Category not found' }, { status: 400 });
    }

    const product = createProduct({
      category_id: categoryId,
      name: String(p.name).trim().slice(0, 80),
      description: String(p.description || '').slice(0, 200),
      price_cents: price,
      options: sanitizeOptions(p.options),
      available: p.available !== false,
    });
    return NextResponse.json({ product });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: err.status || 500 });
  }
}
