import { NextResponse } from 'next/server';
import metroStations from '@/data/metro_stations.json';

export async function GET() {
  return NextResponse.json({
    stations: metroStations,
    fare_rules: [
      { min_stops:  1, max_stops:  9, fare_egp: 10 },
      { min_stops: 10, max_stops: 16, fare_egp: 12 },
      { min_stops: 17, max_stops: 23, fare_egp: 15 },
      { min_stops: 24, max_stops: 39, fare_egp: 20 },
    ],
    lines: {
      1: { name: 'Metro Line 1', color: '#f97316', endpoints: ['Helwan', 'New El-Marg'] },
      2: { name: 'Metro Line 2', color: '#a855f7', endpoints: ['Shubra El-Kheima', 'El-Mounib'] },
      3: { name: 'Metro Line 3', color: '#3b82f6', endpoints: ['Adly Mansour', 'Kit Kat / Imbaba'] },
    },
  });
}
