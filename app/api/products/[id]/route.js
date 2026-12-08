import { NextResponse } from 'next/server';
import { getDb, updateProduct } from '../../../../lib/db';
import { sanitizeOptions } from '../../../../lib/menu';
import { assertSameOrigin, requireStaff } from '../../../../lib/auth';

export const dynamic = 'force-dynamic';

export async function PUT(request, { params }) {
  const id = Number(params.id);
  if (!Number.isInteger(id)) {
    return NextResponse.json({ error: 'Invalid product id' }, { status: 400 });
  }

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
    const patch = {};
    if (p.name !== undefined) {
      const name = String(p.name).trim();
      if (!name) return NextResponse.json({ error: 'Name is required' }, { status: 400 });
      patch.name = name.slice(0, 80);
    }
    if (p.description !== undefined) patch.description = String(p.description).slice(0, 200);
    if (p.category_id !== undefined) {
      const categoryId = Number(p.category_id);
      if (!getDb().prepare('select id from categories where id = ?').get(categoryId)) {
        return NextResponse.json({ error: 'Category not found' }, { status: 400 });
      }
      patch.category_id = categoryId;
    }
    if (p.price_cents !== undefined) {
      const price = parseInt(p.price_cents, 10);
      if (!Number.isFinite(price) || price < 0) {
        return NextResponse.json({ error: 'Invalid price' }, { status: 400 });
      }
      patch.price_cents = price;
    }
    if (p.options !== undefined) patch.options = sanitizeOptions(p.options);
    if (p.available !== undefined) patch.available = Boolean(p.available);
    if (p.archived !== undefined) patch.archived = Boolean(p.archived);

    const product = updateProduct(id, patch);
    return NextResponse.json({ product });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: err.status || 500 });
  }
}
