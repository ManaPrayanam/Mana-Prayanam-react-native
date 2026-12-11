import type { MapCoords } from '@/api/geocode';
import type { PaymentMethod } from '@/api/rides';

/**
 * Hand-off from the fare screen to "Confirm the pickup spot": everything needed to book,
 * so the confirm screen can create the ride once the rider confirms the exact pickup.
 */
export type PendingBooking = {
  vehicle: 'bike' | 'auto';
  quoteId: string | null;
  couponCode: string | null;
  paymentMethod: PaymentMethod;
  pickup: MapCoords;
  pickupLabel: string;
  drop: MapCoords;
  dropLabel: string;
  /** For the summary line, e.g. "Bike · Cash · ₹90". */
  payableInr: number | null;
};

let pending: PendingBooking | null = null;

export function setPendingBooking(next: PendingBooking) {
  pending = next;
}

export function getPendingBooking(): PendingBooking | null {
  return pending;
}

export function clearPendingBooking() {
  pending = null;
}
