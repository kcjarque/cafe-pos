import { NextResponse } from 'next/server';
import { createCategory } from '../../../lib/db';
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
    const name = String(body.name || '').trim();
    if (!name) {
      return NextResponse.json({ error: 'Category name is required' }, { status: 400 });
    }

    const category = createCategory({ name: name.slice(0, 40), sort_order: parseInt(body.sort_order, 10) || 0 });
    return NextResponse.json({ category });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return NextResponse.json({ error: 'A category with that name already exists' }, { status: 409 });
    }
    return NextResponse.json({ error: err.message }, { status: err.status || 500 });
  }
}
