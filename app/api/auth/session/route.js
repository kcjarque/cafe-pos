import { NextResponse } from 'next/server';
import { getSettings, isDefaultPin } from '../../../../lib/db';
import { isStaff } from '../../../../lib/auth';

export const dynamic = 'force-dynamic';

export async function GET() {
  const settings = await getSettings();
  return NextResponse.json({
    authenticated: isStaff(),
    admin_pin_is_default: await isDefaultPin(),
    cafe_name: settings.cafe_name,
  });
}
