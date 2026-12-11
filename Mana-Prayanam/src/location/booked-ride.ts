import type { Ride, RideDetails } from '@/api/rides';

/**
 * Hand-off between the fare screen and the live ride screen: the ride the server just
 * created, so "Finding your auto…" shows instantly instead of waiting for another request.
 * Built only from the server's own booking response.
 */
const booked = new Map<string, RideDetails>();

const num = (v: unknown) => (v == null || v === '' ? null : Number(v));

export function rememberBookedRide(ride: Ride & Record<string, unknown>) {
  const coords = (lat: unknown, lng: unknown) => {
    const a = num(lat);
    const b = num(lng);
    return a == null || b == null ? null : { lat: a, lng: b };
  };
  booked.set(ride.id, {
    ride: {
      id: ride.id,
      status: ride.status,
      pickup: ride.pickup,
      destination: ride.destination,
      pickupCoords: coords(ride.pickup_lat, ride.pickup_lng),
      dropCoords: coords(ride.drop_lat, ride.drop_lng),
      vehicleType: ride.vehicle_type ?? null,
      distanceKm: num(ride.distance_km),
      fareInr: ride.fare_inr ?? null,
      discountInr: ride.discount_inr ?? 0,
      payableInr: ride.payable_inr ?? null,
      couponCode: ride.coupon_code ?? null,
      paymentMethod: ride.payment_method ?? null,
      startOtp: ride.start_otp ?? null,
      createdAt: ride.created_at,
      acceptedAt: null,
      arrivedAt: null,
      startedAt: null,
      completedAt: null,
      cancelledAt: null,
      paidAt: null,
    },
    driver: null,
    vehicle: null,
    rating: null,
  });
}

/** The booking response for this ride, if it was just booked on this phone (used once). */
export function takeBookedRide(id: string): RideDetails | null {
  const hit = booked.get(id) ?? null;
  booked.delete(id);
  return hit;
}
