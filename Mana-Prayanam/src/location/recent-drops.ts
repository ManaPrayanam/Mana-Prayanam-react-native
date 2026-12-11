import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { MapCoords } from '@/api/geocode';

/** A drop the rider used before, saved WITH its coordinates so picking it again is instant. */
export type RecentDrop = { title: string; address: string; coords: MapCoords };

const KEY = 'mana.recentDrops';
const MAX = 5;

/** Shown as "Popular places" until the rider has drops of their own. Coordinates included, so no lookup is needed. */
export const SAMPLE_DROPS: RecentDrop[] = [
  { title: 'Vijayawada Railway Station', address: 'Railway Station Rd, Governorpet, Vijayawada', coords: { lat: 16.5180, lng: 80.6200 } },
  { title: 'PVP Square Mall', address: 'MG Road, Labbipet, Vijayawada', coords: { lat: 16.5003, lng: 80.6455 } },
  { title: 'Pandit Nehru Bus Station', address: 'Bus Stand Rd, Krishna Lanka, Vijayawada', coords: { lat: 16.5088, lng: 80.6163 } },
  { title: 'Kanaka Durga Temple', address: 'Indrakeeladri, Vijayawada', coords: { lat: 16.5152, lng: 80.6050 } },
];

/** "Name, full address" for booking (skips the address if it is empty or repeats the name). */
export function fullDropLabel(drop: RecentDrop) {
  const title = drop.title.trim();
  const address = drop.address.trim();
  if (!address || address === title || address.startsWith(title)) return address || title;
  if (title && title.includes(address)) return title;
  return `${title}, ${address}`;
}

let cache: RecentDrop[] | null = null;
// Web has no secure store; keep recents for this session only.
const canStore = Platform.OS !== 'web';

function valid(row: unknown): row is RecentDrop {
  const r = row as RecentDrop;
  return !!r && typeof r.title === 'string' && typeof r.address === 'string'
    && Number.isFinite(r.coords?.lat) && Number.isFinite(r.coords?.lng);
}

/** The rider's recent drops, newest first (empty until they book). */
export async function loadRecentDrops(): Promise<RecentDrop[]> {
  if (cache) return cache;
  if (!canStore) return (cache = []);
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    const rows = raw ? (JSON.parse(raw) as unknown[]) : [];
    cache = Array.isArray(rows) ? rows.filter(valid).slice(0, MAX) : [];
  } catch {
    cache = [];
  }
  return cache;
}

/** Remember a drop (moves it to the top; keeps the newest 5). */
export async function saveRecentDrop(drop: RecentDrop) {
  const current = cache ?? (await loadRecentDrops());
  const key = drop.title.trim().toLowerCase();
  cache = [drop, ...current.filter((d) => d.title.trim().toLowerCase() !== key)].slice(0, MAX);
  if (!canStore) return;
  try {
    await SecureStore.setItemAsync(KEY, JSON.stringify(cache));
  } catch {
    // Not critical: recents just won't survive a restart.
  }
}
