import type { RideDetails } from '@/api/rides';

/**
 * TEST MODE: until real drivers are on the app, a test driver "accepts" the ride by itself.
 * If nobody has accepted TEST_ACCEPT_AFTER_MS after booking, the ride screen shows one of
 * these drivers as assigned. Works on any server — nothing to set up.
 *
 * Set TEST_DRIVERS_ON to false before real riders use the app.
 */
export const TEST_DRIVERS_ON = true;
/** 10 s of searching (nearby vehicles appear) + 4 s, then a driver accepts. */
export const TEST_ACCEPT_AFTER_MS = 14_000;

type TestDriver = {
  driver: NonNullable<RideDetails['driver']>;
  vehicle: NonNullable<RideDetails['vehicle']>;
};

const AUTO_DRIVERS: TestDriver[] = [
  { driver: { name: 'Ravi Kumar', phone: null, ratingAvg: 4.9, ratingCount: 312, completedRides: 2140 },
    vehicle: { registration: 'AP16TA4821', make: 'Bajaj', model: 'RE Auto' } },
  { driver: { name: 'Suresh Naidu', phone: null, ratingAvg: 4.8, ratingCount: 205, completedRides: 1460 },
    vehicle: { registration: 'AP16TB2093', make: 'Piaggio', model: 'Ape City' } },
  { driver: { name: 'Mahesh Babu K', phone: null, ratingAvg: 4.7, ratingCount: 98, completedRides: 640 },
    vehicle: { registration: 'AP16TC7710', make: 'Bajaj', model: 'RE Compact' } },
];

const BIKE_DRIVERS: TestDriver[] = [
  { driver: { name: 'Kiran Reddy', phone: null, ratingAvg: 4.9, ratingCount: 410, completedRides: 3020 },
    vehicle: { registration: 'AP16BK3345', make: 'Honda', model: 'Activa 6G' } },
  { driver: { name: 'Naveen Varma', phone: null, ratingAvg: 4.8, ratingCount: 176, completedRides: 1180 },
    vehicle: { registration: 'AP16BL9082', make: 'TVS', model: 'Jupiter' } },
  { driver: { name: 'Praveen Chowdary', phone: null, ratingAvg: 4.6, ratingCount: 64, completedRides: 420 },
    vehicle: { registration: 'AP16BM1267', make: 'Suzuki', model: 'Access 125' } },
];

/** Where the test driver's vehicle starts, ~1.4 km from the pickup (same spot for the same ride). */
export function testDriverStart(rideId: string, pickup: { lat: number; lng: number }) {
  let h = 7;
  for (let i = 0; i < rideId.length; i++) h = (h * 33 + rideId.charCodeAt(i)) >>> 0;
  const bearing = ((h % 360) * Math.PI) / 180;
  const km = 1.4;
  const cosLat = Math.max(Math.cos((pickup.lat * Math.PI) / 180), 0.2);
  return {
    point: {
      lat: pickup.lat + (km / 111.32) * Math.cos(bearing),
      lng: pickup.lng + (km / (111.32 * cosLat)) * Math.sin(bearing),
    },
    km,
    etaMin: 6,
  };
}

/** Same ride → same driver every time (so it doesn't change on each refresh). */
function pick(rideId: string, list: TestDriver[]) {
  let h = 0;
  for (let i = 0; i < rideId.length; i++) h = (h * 31 + rideId.charCodeAt(i)) >>> 0;
  return list[h % list.length];
}

/**
 * The ride as the screen should show it. While the server still says "requested" and the
 * test time has passed, a test driver is shown as accepted. Real server data always wins:
 * once a real driver accepts (or the ride is cancelled), this changes nothing.
 */
export function withTestDriver(
  details: RideDetails | null,
  now: number,
  /** When the test driver's vehicle reached the pickup on the map (switches to "arrived"). */
  arrivedAt?: number | null,
): RideDetails | null {
  if (!TEST_DRIVERS_ON || !details || details.ride.status !== 'requested') return details;
  const bookedAt = new Date(details.ride.createdAt).getTime();
  if (!Number.isFinite(bookedAt) || now - bookedAt < TEST_ACCEPT_AFTER_MS) return details;
  const test = pick(details.ride.id, details.ride.vehicleType === 'bike' ? BIKE_DRIVERS : AUTO_DRIVERS);
  return {
    ...details,
    ride: {
      ...details.ride,
      status: 'accepted',
      acceptedAt: new Date(bookedAt + TEST_ACCEPT_AFTER_MS).toISOString(),
      arrivedAt: arrivedAt ? new Date(arrivedAt).toISOString() : null,
    },
    driver: test.driver,
    vehicle: test.vehicle,
    simulated: true,
  };
}
