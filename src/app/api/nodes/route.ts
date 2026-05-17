import { NextResponse } from 'next/server';
import { getAllNodes } from '@/lib/routing';

export async function GET() {
  try {
    const nodes = getAllNodes().map(n => ({
      id: n.id,
      name: n.name,
      type: n.type,
      lat: n.lat,
      lng: n.lng
    }));
    return NextResponse.json(nodes);
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
