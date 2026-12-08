import { NextResponse } from 'next/server';
import { getSummary, todayStr } from '../../../lib/db';
import { requireStaff } from '../../../lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    requireStaff();
    const date = new URL(request.url).searchParams.get('date') || todayStr();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json({ error: 'Invalid date' }, { status: 400 });
    }
    return NextResponse.json(await getSummary(date));
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: err.status || 500 });
  }
}
