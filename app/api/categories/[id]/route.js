import { NextResponse } from 'next/server';
import { updateCategory } from '../../../../lib/db';
import { assertSameOrigin, requireStaff } from '../../../../lib/auth';

export const dynamic = 'force-dynamic';

export async function PUT(request, { params }) {
  const id = Number(params.id);
  if (!Number.isInteger(id)) {
    return NextResponse.json({ error: 'Invalid category id' }, { status: 400 });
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
    const patch = {};
    if (body.name !== undefined) {
      const name = String(body.name).trim();
      if (!name) return NextResponse.json({ error: 'Category name is required' }, { status: 400 });
      patch.name = name.slice(0, 40);
    }
    if (body.sort_order !== undefined) patch.sort_order = parseInt(body.sort_order, 10) || 0;
    if (body.archived !== undefined) patch.archived = Boolean(body.archived);

    const category = updateCategory(id, patch);
    return NextResponse.json({ category });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return NextResponse.json({ error: 'A category with that name already exists' }, { status: 409 });
    }
    return NextResponse.json({ error: err.message }, { status: err.status || 500 });
  }
}
