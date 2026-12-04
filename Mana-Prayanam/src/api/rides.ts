import type { MapCoords } from './geocode';
import { ApiError, request } from './client';

export type RideStatus = 'requested' | 'accepted' | 'in_progress' | 'completed' | 'cancelled';
export type AvailableRide = { id: string; pickup: string; destination: string; created_at: string };
export type Ride = AvailableRide & {
  status: RideStatus;
  driver_id: string | null;
  vehicle_id: string | null;
  start_otp?: string | null;
  vehicle_type?: 'bike' | 'auto' | null;
  fare_inr?: number | null;
  discount_inr?: number;
  payable_inr?: number | null;
  coupon_code?: string | null;
  payment_method?: 'cash' | 'upi' | 'card' | null;
};
export type RideEvent = { status: RideStatus; actor_id: string; created_at: string };

export type VehicleQuote = {
  vehicle: 'bike' | 'auto';
  fareInr: number;
  durationMin: number;
  distanceKm: number;
};

/** A free vehicle near the pickup; `kind` says whether it's a bike or an auto. */
export type NearbyVehicle = {
  id: string;
  lat: number;
  lng: number;
  bearing?: number;
  kind?: 'bike' | 'auto';
  /** Stretch of real road ([lng, lat] points, in driving order) the vehicle drives along on the map. */
  path?: [number, number][];
};

/** Which nearby spots are autos (the rest are bikes): 4 autos, 6 bikes out of 10. */
const AUTO_SLOTS = new Set([1, 4, 6, 9]);
export const nearbyKind = (index: number): 'bike' | 'auto' => (AUTO_SLOTS.has(index) ? 'auto' : 'bike');

/** Make sure every nearby vehicle has a kind (server lists may not say). */
export function withKinds(list: NearbyVehicle[]): NearbyVehicle[] {
  return list.map((v, i) => (v.kind ? v : { ...v, kind: nearbyKind(i) }));
}

export type RideQuote = {
  /** Server-saved quote; needed to book with a coupon. Null for on-device fallback quotes. */
  quoteId?: string | null;
  quoteExpiresAt?: string | null;
  pickup: MapCoords;
  drop: MapCoords;
  distanceKm: number;
  durationMin: number;
  geometry: { type: 'LineString'; coordinates: [number, number][] };
  nearbyVehicles: NearbyVehicle[];
  nearbyBikes?: NearbyVehicle[];
  quotes: { bike: VehicleQuote; auto: VehicleQuote };
};

const FARE = {
  bike: { base: 20, perKm: 8, minimum: 20, etaMinutesPerKm: 3.2 },
  auto: { base: 30, perKm: 12, minimum: 30, etaMinutesPerKm: 3.8 },
} as const;

function haversineKm(a: MapCoords, b: MapCoords) {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function fareFor(vehicle: 'bike' | 'auto', distanceKm: number): VehicleQuote {
  const rate = FARE[vehicle];
  const fareInr = Math.round(Math.max(rate.minimum, rate.base + distanceKm * rate.perKm));
  const durationMin = Math.max(2, Math.round(distanceKm * rate.etaMinutesPerKm));
  return { vehicle, fareInr, durationMin, distanceKm: Math.round(distanceKm * 10) / 10 };
}

function nearbyFallback(pickup: MapCoords): NearbyVehicle[] {
  const offsets = [
    { dLat: 0.00055, dLng: 0.00012 },
    { dLat: 0.00028, dLng: 0.0006 },
    { dLat: -0.00018, dLng: 0.0007 },
    { dLat: -0.00055, dLng: 0.00022 },
    { dLat: -0.00035, dLng: -0.0005 },
    { dLat: 0.00022, dLng: -0.00058 },
    { dLat: 0.0009, dLng: -0.0002 },
    { dLat: -0.0009, dLng: 0.0004 },
    { dLat: 0.0004, dLng: 0.0011 },
    { dLat: -0.0002, dLng: -0.0011 },
  ];
  return offsets.map((o, i) => ({
    id: `near-${i + 1}`,
    lat: pickup.lat + o.dLat,
    lng: pickup.lng + o.dLng,
    bearing: (i * 55) % 360,
    kind: nearbyKind(i),
  }));
}

/**
 * Place available fleet on real nearby roads (not buildings / not the trip line).
 * Shoots short OSRM drives in several directions so each bike sits on a driveable lane.
 */
async function nearbyOnNearbyRoads(pickup: MapCoords) {
  // 10 spots around the pickup: 6 bikes + 4 autos (see nearbyKind).
  const bearings = [10, 45, 80, 115, 150, 185, 220, 255, 290, 325];
  const cosLat = Math.cos((pickup.lat * Math.PI) / 180);
  const spots = await Promise.all(
    bearings.map(async (deg, i) => {
      const rad = (deg * Math.PI) / 180;
      const distKm = 0.12 + (i % 3) * 0.08; // ~120–280 m away
      const dest = {
        lat: pickup.lat + (distKm / 111.32) * Math.cos(rad),
        lng: pickup.lng + (distKm / (111.32 * Math.max(cosLat, 0.2))) * Math.sin(rad),
      };
      try {
        const route = await fetchOsrmRoute(pickup, dest);
        const coords = route.geometry!.coordinates;
        // Sit on that nearby road, a bit away from the pickup pin
        let idx = Math.max(
          1,
          Math.min(coords.length - 1, Math.floor(coords.length * (0.45 + (i % 3) * 0.12))),
        );
        // Never park a vehicle on top of the pickup dot: move along the road until ~60 m away.
        while (
          idx < coords.length - 1
          && haversineKm(pickup, { lat: coords[idx][1], lng: coords[idx][0] }) < 0.06
        ) idx += 1;
        const [lng, lat] = coords[idx];
        const prev = coords[Math.max(0, idx - 1)];
        // Geographic bearing clockwise from north (degrees); longitude scaled by latitude.
        let bearing = (Math.atan2((lng - prev[0]) * cosLat, lat - prev[1]) * 180) / Math.PI;
        bearing = ((bearing % 360) + 360) % 360;
        // Top-down icons look right at any angle: alternate travel direction like real traffic.
        if (i % 2 === 1) bearing = (bearing + 180) % 360;
        // The road this vehicle drives along on the map, kept ~60 m clear of the pickup dot.
        const road = coords.filter(
          ([pLng, pLat]) => haversineKm(pickup, { lat: pLat, lng: pLng }) >= 0.06,
        );
        const step = Math.max(1, Math.ceil(road.length / 30));
        let path = road.filter((_, k) => k % step === 0 || k === road.length - 1);
        // Half the fleet drives toward the pickup, half away (like real traffic).
        if (i % 2 === 1) path = [...path].reverse();
        return {
          id: `near-${i + 1}`, lat, lng, bearing, kind: nearbyKind(i),
          path: path.length >= 2 ? path : undefined,
        };
      } catch {
        return {
          id: `near-${i + 1}`,
          lat: dest.lat,
          lng: dest.lng,
          bearing: deg,
          kind: nearbyKind(i),
        };
      }
    }),
  );
  return spots;
}

async function fetchOsrmRoute(pickup: MapCoords, drop: MapCoords) {
  const url =
    `https://router.project-osrm.org/route/v1/driving/${pickup.lng},${pickup.lat};${drop.lng},${drop.lat}`
    + '?overview=full&geometries=geojson';
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) throw new Error('routing failed');
  const data = (await res.json()) as {
    routes?: Array<{
      distance: number;
      duration: number;
      geometry?: { coordinates: [number, number][] };
    }>;
  };
  const route = data.routes?.[0];
  if (!route?.distance || !route.geometry?.coordinates?.length) throw new Error('no route');
  return route;
}

/** Build quote with real road geometry via OSRM (client fallback). */
export async function buildLocalQuote(pickup: MapCoords, drop: MapCoords): Promise<RideQuote> {
  let distanceKm = Math.max(0.3, haversineKm(pickup, drop) * 1.3);
  let durationSec = Math.round(distanceKm * 180);
  let coordinates: [number, number][] = [
    [pickup.lng, pickup.lat],
    [drop.lng, drop.lat],
  ];

  try {
    const route = await fetchOsrmRoute(pickup, drop);
    distanceKm = Math.max(0.3, route.distance / 1000);
    durationSec = Math.round(route.duration || durationSec);
    coordinates = route.geometry!.coordinates;
  } catch {
    // straight fallback only if OSRM is unreachable
  }

  // Instant placeholders; the screen swaps in road-snapped vehicles via snapNearbyToRoads().
  const nearbyVehicles = nearbyFallback(pickup);
  return {
    pickup,
    drop,
    distanceKm: Math.round(distanceKm * 10) / 10,
    durationMin: Math.max(2, Math.round(durationSec / 60)),
    geometry: { type: 'LineString', coordinates },
    nearbyVehicles,
    nearbyBikes: nearbyVehicles,
    quotes: {
      bike: fareFor('bike', distanceKm),
      auto: fareFor('auto', distanceKm),
    },
  };
}

function normalizeQuote(raw: RideQuote): RideQuote {
  const nearby = raw.nearbyVehicles?.length
    ? raw.nearbyVehicles
    : raw.nearbyBikes?.length
      ? raw.nearbyBikes
      : nearbyFallback(raw.pickup);
  return { ...raw, nearbyVehicles: withKinds(nearby) };
}

/**
 * Place the free bikes/autos on real roads around the pickup, each with a stretch of road
 * to drive along. Slow (several route lookups), so call it AFTER showing the quote.
 */
export async function snapNearbyToRoads(pickup: MapCoords): Promise<NearbyVehicle[]> {
  try {
    return await nearbyOnNearbyRoads(pickup);
  } catch {
    return nearbyFallback(pickup);
  }
}

export const listRides = (token: string) => request<Ride[]>('/rides', 'GET', undefined, token);
export const availableRides = (token: string) => request<AvailableRide[]>('/rides/available', 'GET', undefined, token);

export async function fetchRideQuote(token: string, pickup: MapCoords, drop: MapCoords) {
  try {
    const remote = await request<RideQuote>('/rides/quote', 'POST', { pickup, drop }, token);
    const normalized = normalizeQuote(remote);
    // If hosted returned a 2-point stub, upgrade geometry via OSRM on device.
    if ((normalized.geometry?.coordinates?.length ?? 0) < 3) {
      try {
        const route = await fetchOsrmRoute(pickup, drop);
        normalized.geometry = { type: 'LineString', coordinates: route.geometry!.coordinates };
        normalized.distanceKm = Math.round((route.distance / 1000) * 10) / 10;
        normalized.durationMin = Math.max(2, Math.round(route.duration / 60));
        // A saved server quote keeps its own prices (booking and coupons use them).
        if (!normalized.quoteId) {
          normalized.quotes = {
            bike: fareFor('bike', route.distance / 1000),
            auto: fareFor('auto', route.distance / 1000),
          };
        }
      } catch {
        // keep server quote
      }
    }
    // Don't wait for the fleet: show the quote now; the screen calls snapNearbyToRoads() after.
    return normalized;
  } catch (error) {
    if (
      !(error instanceof ApiError)
      || error.status === 400
      || error.status === 404
      || error.status >= 500
    ) {
      return buildLocalQuote(pickup, drop);
    }
    throw error;
  }
}

export type PaymentMethod = 'cash' | 'upi' | 'card';

export const requestRide = (
  token: string,
  pickup: string,
  destination: string,
  vehicle?: 'bike' | 'auto',
  priced?: {
    quoteId: string;
    couponCode?: string | null;
    paymentMethod?: PaymentMethod;
    pickupCoords?: MapCoords;
    dropCoords?: MapCoords;
  },
) =>
  request<Ride>('/rides', 'POST', { pickup, destination, vehicle, ...(priced ?? {}) }, token);

/** Coupon price for one vehicle on a quote. */
export type CouponPrice =
  | { ok: true; fareInr: number; discountInr: number; payableInr: number }
  | { ok: false; fareInr: number; reason: string };

export type Coupon = {
  code: string;
  title: string;
  description: string;
  vehicle: 'bike' | 'auto' | null;
  minFareInr: number;
  endsAt: string | null;
  prices?: { bike: CouponPrice; auto: CouponPrice };
};

export const listCoupons = (token: string, quoteId: string) =>
  request<Coupon[]>(`/coupons?quoteId=${encodeURIComponent(quoteId)}`, 'GET', undefined, token);

export const applyCoupon = (token: string, code: string, quoteId: string, vehicle: 'bike' | 'auto') =>
  request<Coupon & { prices: { bike: CouponPrice; auto: CouponPrice } }>(
    '/coupons/apply', 'POST', { code, quoteId, vehicle }, token,
  );
export const acceptRide = (token: string, id: string, vehicleId: string) =>
  request<Ride>(`/rides/${id}/accept`, 'POST', { vehicleId }, token);
export const updateRide = (
  token: string,
  id: string,
  status: 'in_progress' | 'completed' | 'cancelled',
  otp?: string,
) => request<Ride>(`/rides/${id}/status`, 'PATCH', { status, ...(otp ? { otp } : {}) }, token);

/** Everything the live ride screen shows — all from the server, nothing made up. */
export type RideDetails = {
  ride: {
    id: string;
    status: RideStatus;
    pickup: string;
    destination: string;
    pickupCoords: MapCoords | null;
    dropCoords: MapCoords | null;
    vehicleType: 'bike' | 'auto' | null;
    distanceKm: number | null;
    fareInr: number | null;
    discountInr: number;
    payableInr: number | null;
    couponCode: string | null;
    paymentMethod: PaymentMethod | null;
    /** Only for the rider; the driver must hear it from them. */
    startOtp: string | null;
    createdAt: string;
    acceptedAt: string | null;
    arrivedAt: string | null;
    startedAt: string | null;
    completedAt: string | null;
    cancelledAt: string | null;
    paidAt: string | null;
  };
  driver: {
    name: string;
    phone: string | null;
    ratingAvg: number | null;
    ratingCount: number;
    completedRides: number;
  } | null;
  vehicle: { registration: string; make: string; model: string } | null;
  rating: { stars: number; tipInr: number } | null;
  /** True when a test driver (not a real one) is shown — see location/test-drivers.ts. */
  simulated?: boolean;
};

export const getRideDetails = (token: string, id: string) =>
  request<RideDetails>(`/rides/${id}/details`, 'GET', undefined, token);
export const markArrived = (token: string, id: string) =>
  request<RideDetails>(`/rides/${id}/arrived`, 'POST', {}, token);
export const payRide = (token: string, id: string, method: 'cash' | 'upi') =>
  request<RideDetails>(`/rides/${id}/pay`, 'POST', { method }, token);
export const rateRide = (
  token: string,
  id: string,
  rating: { stars: number; tags: string[]; tipInr: number; comment: string },
) => request<RideDetails>(`/rides/${id}/rating`, 'POST', rating, token);

/** Road route between two points (for drawing the trip on the live ride map). */
export async function roadRoute(from: MapCoords, to: MapCoords) {
  try {
    const route = await fetchOsrmRoute(from, to);
    return {
      coordinates: route.geometry!.coordinates,
      durationMin: Math.max(1, Math.round(route.duration / 60)),
    };
  } catch {
    return { coordinates: [[from.lng, from.lat], [to.lng, to.lat]] as [number, number][], durationMin: null };
  }
}
export const rideHistory = (token: string, id: string) =>
  request<RideEvent[]>(`/rides/${id}/history`, 'GET', undefined, token);
