import { MyLocationIcon } from '@/components/my-location-icon';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError, errorMessage } from '@/api/client';
import {
  fetchRideQuote,
  requestRide,
  snapNearbyToRoads,
  type NearbyVehicle,
  type PaymentMethod,
  type RideQuote,
} from '@/api/rides';
import { useSession } from '@/auth/session';
import { CouponSheet, type AppliedCoupon } from '@/components/coupon-sheet';
import { PayIcon, type PayIconKind } from '@/components/payment-icons';
import { RouteMap, type RouteMapHandle } from '@/components/route-map';
import { SwipeToBook } from '@/components/swipe-to-book';
import { rememberBookedRide } from '@/location/booked-ride';
import { getRideDraft, setRideDraft } from '@/location/ride-draft';
import { color, spacing } from '@/theme/brand';

type Vehicle = 'bike' | 'auto';
type PayMethod = PayIconKind;


const PAY_OPTIONS: PayMethod[] = ['Cash', 'UPI', 'Card'];

/** Colors sampled from the quote sheet mock */
const G = {
  primary: '#3A673D',
  primaryDark: '#2F5533',
  soft: '#4A7A4D',
  border: '#3A673D',
  muted: '#6B7280',
  text: '#1F2937',
  line: '#D1D5DB',
  yellow: '#E8B84A',
  red: '#D32F2F',
  chipBg: '#FFFFFF',
  sheet: '#FFFFFF',
};

/** Fare sheet palette (matches the Mana Prayanam mockup). */
const Q = {
  ink: '#16241B',
  muted: '#5E6B62',
  line: '#E5E2D6',
  green: '#12803D',
  greenBright: color.brand,
  greenTint: color.tint,
  selectedBg: '#F4FBF7',
  goldTint: color.amberTint,
  goldInk: '#6B4600',
};

const VEHICLES = [
  { id: 'bike', name: 'Bike Direct', seats: '1 seat', tint: color.tint, img: require('@/assets/images/fleet/bike-3d.png') },
  { id: 'auto', name: 'Auto', seats: '3 seats', tint: color.amberTint, img: require('@/assets/images/fleet/auto-3d.png') },
] as const;

/** Rough driver ETA from trip length (same rule the sheet used before). */
function etaFor(durationMin: number) {
  return Math.max(2, Math.min(8, Math.round(durationMin * 0.22) || 3));
}

function clock(d: Date) {
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h % 12 || 12}:${m} ${h >= 12 ? 'pm' : 'am'}`;
}

export function RideQuoteScreen() {
  const insets = useSafeAreaInsets();
  const { authenticated } = useSession();
  const mapRef = useRef<RouteMapHandle>(null);
  const [pickupCentered, setPickupCentered] = useState(false);
  const { width } = useWindowDimensions();
  // 1.0 on a 390 pt phone; a little smaller on 320 pt phones, a little bigger on tablets.
  const scale = Math.max(0.88, Math.min((Math.min(width, 560) - 36) / 354, 1.1));
  const fs = (size: number) => Math.round(size * scale);
  const narrow = width < 360;
  const tile = narrow ? 54 : 64;
  // Clock for the "Drop 6:42 pm" estimates; refreshed every 30 s.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const draft = getRideDraft();
  const [quote, setQuote] = useState<RideQuote | null>(null);
  /** Nearby fleet: the quote's list at first, then the road-snapped one when it's ready. */
  const [fleet, setFleet] = useState<NearbyVehicle[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [vehicle, setVehicle] = useState<Vehicle>(() => getRideDraft().vehicle || 'bike');
  const [payMethod, setPayMethod] = useState<PayMethod>('Cash');
  const [coupon, setCoupon] = useState<AppliedCoupon | null>(null);
  /** Nearest free bike / auto, in minutes, as the map measured it. */
  const [fleetEta, setFleetEta] = useState<{ bike: number | null; auto: number | null }>({ bike: null, auto: null });
  const [couponOpen, setCouponOpen] = useState(false);
  const [booking, setBooking] = useState(false);


  const load = useCallback(async () => {
    const { pickup, drop } = getRideDraft();
    if (!pickup || !drop) {
      setError('Pickup or drop location is missing.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const next = await authenticated((token) => fetchRideQuote(token, pickup, drop));
      setQuote(next);
      setFleet(null);
      // Fares are on screen; now place vehicles on real roads in the background.
      void snapNearbyToRoads(pickup).then((rows) => {
        if (getRideDraft().pickup === pickup) setFleet(rows);
      });
      // A new quote has new prices; the old coupon preview no longer applies.
      setCoupon(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [authenticated]);

  useEffect(() => {
    void load();
  }, [load]);

  // After quote loads, frame the full pickup → drop trip on the map
  useEffect(() => {
    if (!quote) return;
    const t1 = setTimeout(() => mapRef.current?.fitRoute(), 200);
    const t2 = setTimeout(() => mapRef.current?.fitRoute(), 700);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [quote]);

  function chooseVehicle(next: Vehicle) {
    setVehicle(next);
    setRideDraft({ vehicle: next });
  }

  async function book() {
    if (!quote || booking) return;
    const { pickupLabel: pLabel, dropLabel: dLabel } = getRideDraft();
    setBooking(true);
    setError('');

    // Book first, so a bad coupon or expired fare stops here instead of after the search.
    const couponOk = coupon?.prices[vehicle].ok ? coupon.code : null;
    let ride;
    try {
      ride = await authenticated((token) => requestRide(
        token,
        pLabel || 'Current location',
        dLabel || 'Drop',
        vehicle,
        quote.quoteId
          ? {
            quoteId: quote.quoteId,
            couponCode: couponOk,
            paymentMethod: payMethod.toLowerCase() as PaymentMethod,
            pickupCoords: quote.pickup,
            dropCoords: quote.drop,
          }
          : undefined,
      ));
    } catch (err) {
      setBooking(false);
      setError(errorMessage(err));
      if (err instanceof ApiError && err.status === 410) void load(); // fare expired: get a fresh one
      if (err instanceof ApiError && err.status === 422) setCoupon(null); // coupon no longer valid
      return;
    }
    setRideDraft({ vehicle });
    // Hand the booked ride to the next screen so it shows instantly (no second request first).
    rememberBookedRide(ride);
    // Live ride screen: follows the real ride (searching → driver → trip → pay → rate).
    router.replace({ pathname: '/ride/[id]', params: { id: ride.id } });
  }

  function editPickup() {
    router.push({ pathname: '/pick-on-map', params: { mode: 'pickup' } });
  }

  function editDrop() {
    router.push({
      pathname: '/destination',
      params: {
        pickup: draft.pickupLabel || 'Current location',
        destination: draft.dropLabel === 'Drop' ? '' : (draft.dropLabel || ''),
      },
    });
  }

  const selected = quote?.quotes[vehicle];
  const couponPrice = coupon?.prices[vehicle];
  /** What the rider pays for the selected vehicle (after coupon). */
  const payable = couponPrice?.ok ? couponPrice.payableInr : selected?.fareInr;
  const pickupLabel = draft.pickupLabel || 'Current location';
  const dropLabel = draft.dropLabel || 'Drop';

  return (
    <View style={styles.root}>
      <View style={styles.mapLayer}>
        {quote ? (
          <RouteMap
            ref={mapRef}
            pickup={quote.pickup}
            drop={quote.drop}
            route={quote.geometry.coordinates}
            nearby={fleet ?? quote.nearbyVehicles}
            vehicle={vehicle}
            pickupLabel={pickupLabel}
            dropLabel={dropLabel}
            bottomPadRatio={0.62}
            onEditPickup={editPickup}
            onEditDrop={editDrop}
            onPickupCenteredChange={setPickupCentered}
            onFleetEta={setFleetEta}
          />
        ) : (
          <View style={styles.mapPlaceholder}>
            {loading ? <ActivityIndicator size="large" color={color.brand} /> : null}
          </View>
        )}
      </View>

      <View
        style={[styles.mapChrome, { top: insets.top + 10 }]}
        pointerEvents="box-none"
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={() => {
            if (router.canGoBack()) router.back();
            else router.replace('/(tabs)');
          }}
          style={({ pressed }) => [styles.roundBtn, pressed && styles.dim]}
        >
          <Ionicons name="arrow-back" size={18} color="#111827" />
        </Pressable>
        {(
          <View style={styles.mapActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Reset map orientation"
              onPress={() => mapRef.current?.resetNorth()}
              style={({ pressed }) => [styles.roundBtn, pressed && styles.dim]}
            >
              <Ionicons name="navigate-outline" size={16} color="#111827" />
            </Pressable>
            {!pickupCentered && <Pressable
              accessibilityRole="button"
              accessibilityLabel="Go to my location"
              onPress={() => mapRef.current?.goToPickup()}
              style={({ pressed }) => [styles.roundBtn, pressed && styles.dim]}
            >
              <MyLocationIcon />
            </Pressable>}
          </View>
        )}
      </View>

      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 14) }]}>
        {loading ? (
          <View style={styles.sheetLoading}>
            <ActivityIndicator color={G.primary} />
            <Text style={styles.sheetHint}>Finding best route & fares…</Text>
          </View>
        ) : error && !quote ? (
          <View style={styles.sheetLoading}>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable onPress={() => { void load(); }} style={styles.retryBtn}>
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          </View>
        ) : quote && selected ? (
          <>
            <View style={styles.handle} />

            <View style={styles.quoteWrap}>
              <View style={styles.quoteHead}>
                <Text style={[styles.quoteTitle, { fontSize: fs(20) }]} accessibilityRole="header">
                  Choose your ride
                </Text>
                <Text style={[styles.quoteTrip, { fontSize: fs(13) }]}>
                  {quote.distanceKm.toFixed(1)} km · {quote.durationMin} min
                </Text>
              </View>

              <View style={styles.rideList}>
                {VEHICLES.map((v) => {
                  const q = quote.quotes[v.id];
                  const on = vehicle === v.id;
                  const eta = fleetEta[v.id] ?? etaFor(q.durationMin);
                  const drop = clock(new Date(now + (eta + q.durationMin) * 60_000));
                  const cp = coupon?.prices[v.id];
                  const price = cp?.ok ? cp.payableInr : q.fareInr;
                  return (
                    <Pressable
                      key={v.id}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel={`${v.name}, ${v.seats}, ${eta} min away, ₹${price}${cp?.ok ? `, was ₹${q.fareInr}` : ''}, drop ${drop}`}
                      onPress={() => chooseVehicle(v.id)}
                      style={({ pressed }) => [styles.rideCard, on && styles.rideCardOn, pressed && styles.dim]}
                    >
                      <View style={[styles.rideTile, { width: tile, height: Math.round(tile * 0.82), backgroundColor: v.tint }]}>
                        <Image source={v.img} resizeMode="contain" style={styles.rideImg} />
                      </View>
                      <View style={styles.rideCopy}>
                        <Text style={[styles.rideName, { fontSize: fs(16) }]} numberOfLines={1}>{v.name}</Text>
                        <Text style={[styles.rideMeta, { fontSize: fs(13) }]} numberOfLines={1}>
                          {v.seats} · {eta} min{narrow ? '' : ' away'}
                        </Text>
                      </View>
                      <View style={styles.ridePriceCol}>
                        <View style={styles.priceLineRow}>
                          {cp?.ok ? (
                            <Text style={[styles.ridePriceOld, { fontSize: fs(13) }]}>₹{q.fareInr}</Text>
                          ) : null}
                          <Text style={[styles.ridePrice, { fontSize: fs(19) }, cp?.ok && styles.ridePriceDeal]}>₹{price}</Text>
                        </View>
                        <Text style={[styles.rideDrop, { fontSize: fs(12) }]} numberOfLines={1}>Drop {drop}</Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.payBlock}>
                <Text style={[styles.payLabel, { fontSize: fs(13) }]}>Payment method</Text>
                <View style={styles.payRowInline} accessibilityRole="radiogroup">
                  {PAY_OPTIONS.map((opt) => {
                    const on = payMethod === opt;
                    return (
                      <Pressable
                        key={opt}
                        accessibilityRole="radio"
                        accessibilityLabel={`Pay by ${opt}`}
                        accessibilityState={{ checked: on }}
                        onPress={() => setPayMethod(opt)}
                        style={({ pressed }) => [styles.payChip, on && styles.payChipOn, pressed && styles.dim]}
                      >
                        <PayIcon kind={opt} size={narrow ? 20 : 22} />
                        <Text style={[styles.payChipText, on && styles.payChipTextOn]}>{opt}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {coupon ? (
                <View style={styles.couponApplied}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Coupon ${coupon.code} applied. Change coupon`}
                    onPress={() => setCouponOpen(true)}
                    style={({ pressed }) => [styles.couponAppliedTap, pressed && styles.dim]}
                  >
                    <View style={styles.couponIconOn}>
                      <Ionicons name="pricetag" size={14} color="#FFFFFF" />
                    </View>
                    <View style={styles.flexCopy}>
                      <Text style={styles.couponAppliedCode} numberOfLines={1}>{coupon.code} applied</Text>
                      <Text
                        style={[styles.couponAppliedSub, !couponPrice?.ok && styles.couponAppliedWarn]}
                        numberOfLines={1}
                      >
                        {couponPrice?.ok ? `You save ₹${couponPrice.discountInr}` : couponPrice?.reason}
                      </Text>
                    </View>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove coupon ${coupon.code}`}
                    onPress={() => setCoupon(null)}
                    hitSlop={6}
                    style={({ pressed }) => [styles.couponRemove, pressed && styles.dim]}
                  >
                    <Text style={styles.couponRemoveText}>Remove</Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Apply coupon"
                  disabled={!quote.quoteId}
                  onPress={() => setCouponOpen(true)}
                  style={({ pressed }) => [styles.couponBar, !quote.quoteId && styles.disabled, pressed && styles.dim]}
                >
                  <Ionicons name="pricetag-outline" size={16} color={Q.goldInk} />
                  <Text style={styles.couponBarText}>
                    {quote.quoteId ? 'Apply coupon' : 'Coupons unavailable right now'}
                  </Text>
                  <Ionicons name="chevron-forward" size={16} color={Q.goldInk} />
                </Pressable>
              )}

              {error ? <Text style={styles.errorInline}>{error}</Text> : null}

              <SwipeToBook
                label={`book ${vehicle === 'bike' ? 'Bike' : 'Auto'} · ₹${payable}`}
                disabled={booking}
                loading={booking}
                onSwipeComplete={() => { void book(); }}
              />
            </View>
          </>
        ) : null}
      </View>

      {quote?.quoteId ? (
        <CouponSheet
          visible={couponOpen}
          quoteId={quote.quoteId}
          vehicle={vehicle}
          appliedCode={coupon?.code ?? null}
          onClose={() => setCouponOpen(false)}
          onApplied={(next) => {
            setCoupon(next);
            setCouponOpen(false);
            // Coupon only works on the other vehicle: switch to it so the saving shows.
            if (!next.prices[vehicle].ok) {
              const other: Vehicle = vehicle === 'bike' ? 'auto' : 'bike';
              if (next.prices[other].ok) chooseVehicle(other);
            }
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#E8EEE9' },
  mapLayer: { ...StyleSheet.absoluteFill },
  mapPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E8EEE9',
  },
  fakeNotif: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#111827',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 12,
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  fakeNotifIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: color.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fakeNotifTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  fakeNotifBody: {
    color: '#D1D5DB',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  mapChrome: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 9,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
  },
  mapActions: { gap: 10 },
  roundBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: G.sheet,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 8,
    elevation: 16,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -4 },
  },
  handle: {
    alignSelf: 'center',
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D1D5DB',
    marginBottom: 14,
  },
  sheetLoading: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 28,
  },
  sheetHint: { fontSize: 14, fontWeight: '600', color: G.muted },

  toggleTrack: {
    alignSelf: 'center',
    flexDirection: 'row',
    borderWidth: 1.5,
    borderColor: G.border,
    borderRadius: 26,
    padding: 3,
    marginBottom: 16,
    backgroundColor: '#FFFFFF',
  },
  toggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 20,
    paddingVertical: 9,
    borderRadius: 22,
  },
  toggleBtnOn: {
    backgroundColor: G.primary,
  },
  toggleLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: G.primary,
  },
  toggleLabelOn: {
    color: '#FFFFFF',
  },
  toggleBikeIcon: {
    width: 26,
    height: 22,
  },
  toggleAutoIcon: {
    width: 26,
    height: 22,
  },
  etaVehicleIcon: {
    width: 18,
    height: 15,
  },

  fareBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  fareSelected: {
    flex: 1,
  },
  priceLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  price: {
    fontSize: 44,
    fontWeight: '800',
    color: G.primary,
    letterSpacing: -1.2,
    lineHeight: 48,
  },
  sparkles: {
    width: 22,
    height: 28,
    marginLeft: 4,
    marginTop: 2,
  },
  spark: {
    position: 'absolute',
    height: 2,
    borderRadius: 1,
    backgroundColor: G.yellow,
    transform: [{ rotate: '-28deg' }],
  },
  spark1: { width: 12, top: 4, left: 2 },
  spark2: { width: 9, top: 10, left: 8 },
  spark3: { width: 11, top: 16, left: 0 },
  spark4: { width: 7, top: 22, left: 10 },
  fareTitle: {
    marginTop: 2,
    fontSize: 16,
    fontWeight: '700',
    color: G.text,
  },
  vDivider: {
    width: StyleSheet.hairlineWidth,
    height: 52,
    backgroundColor: G.line,
    marginHorizontal: 18,
  },
  fareOther: {
    minWidth: 78,
    justifyContent: 'center',
    gap: 4,
  },
  otherName: {
    fontSize: 15,
    fontWeight: '600',
    color: G.muted,
  },
  otherPrice: {
    fontSize: 22,
    fontWeight: '800',
    color: '#4B5563',
  },

  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  metaText: {
    fontSize: 13,
    fontWeight: '700',
    color: G.text,
  },
  metaPipe: {
    width: StyleSheet.hairlineWidth,
    height: 14,
    backgroundColor: G.line,
    marginHorizontal: 10,
  },
  etaChip: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: G.primary,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 16,
  },
  etaChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },

  pointsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    gap: 8,
  },
  pointsLeft: {
    flex: 1,
  },
  pointLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 30,
  },
  greenRing: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2.5,
    borderColor: G.soft,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 2,
  },
  greenCore: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: G.soft,
  },
  pointPress: { flex: 1 },
  pointText: {
    fontSize: 16,
    fontWeight: '700',
    color: G.text,
  },
  dashRow: {
    width: 22,
    alignItems: 'center',
    paddingVertical: 2,
  },
  dashCol: {
    alignItems: 'center',
    gap: 3,
  },
  dashSeg: {
    width: 2,
    height: 3,
    borderRadius: 1,
    backgroundColor: '#C4C8D0',
  },
  swap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },

  extrasRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: G.chipBg,
  },
  pillGrow: { flex: 1 },
  pillText: {
    fontSize: 14,
    fontWeight: '700',
    color: G.text,
  },
  pillGrowText: {
    flex: 1,
    fontWeight: '600',
    color: '#374151',
  },

  quoteWrap: { width: '100%', maxWidth: 560, alignSelf: 'center', gap: 14 },
  quoteHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  quoteTitle: { color: Q.ink, fontWeight: '800', letterSpacing: -0.2, flexShrink: 1 },
  quoteTrip: { color: Q.muted, fontWeight: '600' },
  rideList: { gap: 10 },
  rideCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingLeft: 10,
    paddingRight: 14,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: Q.line,
    backgroundColor: '#FFFFFF',
  },
  rideCardOn: {
    borderColor: Q.greenBright,
    backgroundColor: Q.selectedBg,
    shadowColor: Q.greenBright,
    shadowOpacity: 0.18,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
  },
  rideTile: { borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  rideImg: { width: '88%', height: '88%' },
  rideCopy: { flex: 1, minWidth: 0, gap: 2 },
  rideName: { color: Q.ink, fontWeight: '800' },
  rideMeta: { color: Q.muted, fontWeight: '600' },
  ridePriceCol: { alignItems: 'flex-end', gap: 2 },
  ridePrice: { color: Q.ink, fontWeight: '800' },
  rideDrop: { color: Q.muted, fontWeight: '600' },
  payBlock: { gap: 8 },
  payLabel: { color: Q.muted, fontWeight: '700' },
  payRowInline: { flexDirection: 'row', gap: 8 },
  payChip: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Q.line,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  payChipOn: { borderColor: Q.ink, backgroundColor: Q.ink },
  payChipText: { color: Q.ink, fontSize: 14, fontWeight: '700' },
  payChipTextOn: { color: '#FFFFFF' },
  couponBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: color.amber,
    backgroundColor: Q.goldTint,
  },
  couponBarText: { flex: 1, color: Q.goldInk, fontSize: 14, fontWeight: '700' },
  couponApplied: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    paddingLeft: 12,
    paddingRight: 4,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Q.greenBright,
    backgroundColor: Q.selectedBg,
  },
  couponAppliedTap: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  couponIconOn: { width: 26, height: 26, borderRadius: 8, backgroundColor: Q.green, alignItems: 'center', justifyContent: 'center' },
  flexCopy: { flex: 1, minWidth: 0 },
  couponAppliedCode: { color: Q.ink, fontSize: 14, fontWeight: '800', letterSpacing: 0.3 },
  couponAppliedSub: { color: Q.green, fontSize: 12, fontWeight: '700' },
  couponAppliedWarn: { color: Q.goldInk },
  couponRemove: { minWidth: 44, minHeight: 44, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center' },
  couponRemoveText: { color: '#9F3030', fontSize: 13, fontWeight: '800' },
  priceLineRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  ridePriceOld: { color: Q.muted, fontWeight: '600', textDecorationLine: 'line-through' },
  ridePriceDeal: { color: Q.green },

  errorText: { fontSize: 14, fontWeight: '600', color: '#B91C1C', textAlign: 'center' },
  errorInline: { fontSize: 12, fontWeight: '600', color: '#B91C1C', marginBottom: 8 },
  retryBtn: {
    marginTop: 4,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: G.primary,
  },
  retryText: { color: '#fff', fontWeight: '700' },
  payBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'flex-end',
  },
  paySheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 28,
    gap: 8,
  },
  payTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: G.text,
    marginBottom: 6,
  },
  payRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  payRowOn: {
    borderColor: G.primary,
    backgroundColor: '#F3F8F4',
  },
  payRowText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: G.text,
  },
  searchingSheet: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 22,
  },
  searchingSheetTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: G.text,
  },
  searchingSheetSub: {
    fontSize: 13,
    fontWeight: '600',
    color: G.muted,
  },
  matchedBadge: {
    alignSelf: 'flex-start',
    backgroundColor: color.tint,
    color: color.brand,
    overflow: 'hidden',
    fontSize: 12,
    fontWeight: '800',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    marginBottom: 12,
  },
  driverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 14,
  },
  driverPhoto: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#E5E7EB',
  },
  driverCopy: { flex: 1, gap: 2 },
  driverName: { fontSize: 17, fontWeight: '800', color: G.text },
  driverMeta: { fontSize: 13, fontWeight: '600', color: G.muted },
  driverVehicle: { fontSize: 13, fontWeight: '700', color: G.text, marginTop: 2 },
  etaBlock: {
    alignItems: 'center',
    backgroundColor: color.tint,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  etaBig: { fontSize: 22, fontWeight: '800', color: color.brand, lineHeight: 24 },
  etaUnit: { fontSize: 11, fontWeight: '700', color: color.brand },
  matchedVehicleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    marginBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: G.line,
  },
  matchedVehicleImg: { width: 52, height: 40 },
  matchedVehicleTitle: { fontSize: 15, fontWeight: '800', color: G.text },
  matchedVehicleSub: { fontSize: 12, fontWeight: '600', color: G.muted, marginTop: 2 },
  matchedFare: { fontSize: 18, fontWeight: '800', color: G.text },
  otpCard: {
    marginTop: 4,
    marginBottom: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: '#F0FAF3',
    borderWidth: 1,
    borderColor: '#159447',
    alignItems: 'center',
    gap: 4,
  },
  otpLabel: { fontSize: 12, fontWeight: '600', color: '#166534' },
  otpCode: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: 8,
    color: '#14532D',
    fontVariant: ['tabular-nums'],
  },
  otpHint: { fontSize: 11, fontWeight: '500', color: '#6B7280', textAlign: 'center' },
  trackBtn: {
    height: 50,
    borderRadius: 14,
    backgroundColor: G.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trackBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  disabled: { opacity: 0.6 },
  dim: { opacity: 0.85 },
});
