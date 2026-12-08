import { NextResponse } from 'next/server';
import { listMenu } from '../../../lib/db';
import { isStaff } from '../../../lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    const all = new URL(request.url).searchParams.get('all') === '1';
    if (all && !isStaff()) {
      return NextResponse.json({ error: 'Staff sign-in required' }, { status: 401 });
    }
    return NextResponse.json(await listMenu(all));
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: err.status || 500 });
  }
}
