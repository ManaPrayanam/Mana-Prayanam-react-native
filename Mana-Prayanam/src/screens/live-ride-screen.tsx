import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Image,
  Linking,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError, errorMessage } from '@/api/client';
import {
  getRideDetails,
  payRide,
  rateRide,
  roadRoute,
  snapNearbyToRoads,
  type NearbyVehicle,
  updateRide,
  type RideDetails,
} from '@/api/rides';
import { useSession } from '@/auth/session';
import { RouteMap, type RouteMapHandle } from '@/components/route-map';
import { takeBookedRide } from '@/location/booked-ride';
import { openStreetView } from '@/location/street-view';
import { testDriverStart, withTestDriver } from '@/location/test-drivers';
import { color } from '@/theme/brand';

/** Mana Prayanam palette (same as the mockups). */
const T = {
  ink: '#16241B',
  muted: '#5E6B62',
  line: '#E5E2D6',
  canvas: '#F7F8F5',
  green: '#12803D',
  greenBright: color.brand,
  greenTint: color.tint,
  greenSoft: '#F4FBF7',
  goldTint: color.amberTint,
  goldInk: '#6B4600',
  plate: '#F7D23B',
  red: '#C62828',
  redText: '#9F3030',
};

/** How long the driver waits for free once they arrive (shown as a countdown). */
const FREE_WAIT_SEC = 3 * 60;
/** Like Uber: search on its own for this long, then show the vehicles around the pickup. */
const SHOW_NEARBY_AFTER_MS = 10_000;
const NO_FLEET: NearbyVehicle[] = [];
const POLL_MS = 3000;

const IMG = {
  auto: require('@/assets/images/fleet/auto-3d.png'),
  bike: require('@/assets/images/fleet/bike-3d.png'),
};

type Stage = 'loading' | 'searching' | 'assigned' | 'arrived' | 'trip' | 'pay' | 'rate' | 'done' | 'cancelled';

function stageOf(d: RideDetails | null): Stage {
  if (!d) return 'loading';
  const r = d.ride;
  if (r.status === 'cancelled') return 'cancelled';
  if (r.status === 'requested') return 'searching';
  if (r.status === 'accepted') return r.arrivedAt ? 'arrived' : 'assigned';
  if (r.status === 'in_progress') return 'trip';
  if (!r.paidAt) return 'pay';
  return d.rating ? 'done' : 'rate';
}

const clock = (iso: string | Date) => {
  const d = new Date(iso);
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h >= 12 ? 'pm' : 'am'}`;
};
const mmss = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
const initials = (name?: string | null) => (name ?? '').trim().split(/\s+/).filter(Boolean)
  .map((p, i, all) => (i === 0 || i === all.length - 1 ? p[0] : '')).join('').toUpperCase().slice(0, 2);
const firstName = (name?: string | null) => (name ?? '').trim().split(/\s+/)[0] || 'driver';
/** "AP16TC7710" → "AP16 TC 7710", like the plate on the vehicle. */
function formatPlate(reg: string) {
  const r = reg.replace(/\s+/g, '').toUpperCase();
  const m = r.match(/^([A-Z]{2}\d{1,2})([A-Z]{1,3})(\d{1,4})$/);
  return m ? `${m[1]} ${m[2]} ${m[3]}` : reg;
}

export function LiveRideScreen({ rideId }: { rideId: string }) {
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const { authenticated } = useSession();
  const mapRef = useRef<RouteMapHandle>(null);
  // Just booked on this phone? Start from the booking response, then keep it fresh by polling.
  const [serverDetails, setDetails] = useState<RideDetails | null>(() => takeBookedRide(rideId));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [route, setRoute] = useState<{ coordinates: [number, number][]; durationMin: number | null } | null>(null);
  /** Goes up each time the map (re)loads, so the stage view is applied again. */
  const [mapReady, setMapReady] = useState(0);
  /** Vehicles placed on the roads around the pickup (fetched early, revealed after 10 s). */
  const [fleet, setFleet] = useState<NearbyVehicle[]>(NO_FLEET);
  const [fleetRevealed, setFleetRevealed] = useState(false);

  // What the screen shows: the server's ride, plus a test driver accepting it after 14 s
  // while real drivers aren't on the app yet (see location/test-drivers.ts).
  const [testArrivedAt, setTestArrivedAt] = useState<number | null>(null);
  /** Live minutes for the assigned vehicle to reach the pickup (from the map's drive). */
  const [approachMins, setApproachMins] = useState<number | null>(null);
  /** Longest ETA seen for this approach: progress along the ticket = 1 − now / longest. */
  const [approachTotal, setApproachTotal] = useState<number | null>(null);
  const approachStartedFor = useRef(0);
  const details = withTestDriver(serverDetails, now, testArrivedAt);
  const stage = stageOf(details);
  const live = stage === 'searching' || stage === 'assigned' || stage === 'arrived' || stage === 'trip' || stage === 'loading';

  const refresh = useCallback(async () => {
    try {
      const next = await authenticated((token) => getRideDetails(token, rideId));
      setDetails(next);
      setError('');
    } catch (err) {
      // An older server has no ride-details route: say so instead of a generic failure.
      setError(err instanceof ApiError && err.status === 404
        ? 'Your ride is booked, but the server needs the latest update to show live ride details. Check the Rides tab for its status.'
        : errorMessage(err));
    }
  }, [authenticated, rideId]);

  // Poll the real ride while it's moving through its stages.
  useFocusEffect(useCallback(() => {
    void refresh();
    if (!live) return undefined;
    const t = setInterval(() => { void refresh(); }, POLL_MS);
    return () => clearInterval(t);
  }, [refresh, live]));

  // Clock for timers (search time, free waiting, trip estimate).
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Road route for the map, once we know both ends.
  const pickupCoords = details?.ride.pickupCoords ?? null;
  const dropCoords = details?.ride.dropCoords ?? null;
  const routeKey = pickupCoords && dropCoords ? `${pickupCoords.lat},${pickupCoords.lng},${dropCoords.lat},${dropCoords.lng}` : '';
  useEffect(() => {
    if (!pickupCoords || !dropCoords) return;
    let alive = true;
    void roadRoute(pickupCoords, dropCoords).then((r) => { if (alive) setRoute(r); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey]);

  // While searching: place vehicles on nearby roads right away, reveal them 10 s after booking.
  const searching = stage === 'searching';
  const bookedAt = details ? new Date(details.ride.createdAt).getTime() : 0;
  useEffect(() => {
    if (!searching || !pickupCoords) return;
    let alive = true;
    void snapNearbyToRoads(pickupCoords).then((rows) => { if (alive) setFleet(rows); });
    const wait = Math.max(0, SHOW_NEARBY_AFTER_MS - (Date.now() - bookedAt));
    const t = setTimeout(() => { if (alive) setFleetRevealed(true); }, wait);
    return () => { alive = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searching, routeKey, bookedAt]);

  // Point the map at what matters for each stage.
  useEffect(() => {
    if (!mapReady) return;
    if (stage === 'searching') mapRef.current?.startSearchRadar();
    else {
      mapRef.current?.stopSearchRadar();
      if (stage === 'assigned' && details?.simulated && pickupCoords) {
        // Show the assigned vehicle driving from where it is to the pickup (once per map load).
        if (approachStartedFor.current !== mapReady) {
          approachStartedFor.current = mapReady;
          const start = testDriverStart(details.ride.id, pickupCoords);
          const kind = details.ride.vehicleType === 'bike' ? 'bike' : 'auto';
          mapRef.current?.showApproachingDriver(start.point, start.etaMin, start.km, kind);
          setTimeout(() => mapRef.current?.frameApproachingDriver(), 300);
          setTimeout(() => mapRef.current?.frameApproachingDriver(), 900);
        }
      } else if (stage === 'assigned' || stage === 'arrived') {
        mapRef.current?.goToPickup();
      }
      // Driver on the way / waiting: never show the green pickup→drop route.
      if (stage === 'assigned' || stage === 'arrived') mapRef.current?.hideTripRoute();
      if (stage === 'trip') mapRef.current?.fitRoute();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, stage]);

  const act = useCallback(async (run: (token: string) => Promise<RideDetails | unknown>) => {
    setBusy(true);
    setError('');
    try {
      await authenticated(run);
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [authenticated, refresh]);

  const cancel = useCallback((title: string) => {
    Alert.alert(title, 'Are you sure you want to cancel this ride?', [
      { text: 'Keep ride', style: 'cancel' },
      { text: 'Cancel ride', style: 'destructive', onPress: () => { void act((t) => updateRide(t, rideId, 'cancelled')); } },
    ]);
  }, [act, rideId]);

  const sos = useCallback(() => {
    Alert.alert('Emergency', 'Call the emergency helpline (112) now?', [
      { text: 'Not now', style: 'cancel' },
      { text: 'Call 112', style: 'destructive', onPress: () => { void Linking.openURL('tel:112'); } },
    ]);
  }, []);

  const shareTrip = useCallback(() => {
    if (!details) return;
    const { ride, driver, vehicle } = details;
    const lines = [
      `I'm on a Mana Prayanam ${ride.vehicleType === 'bike' ? 'bike' : 'auto'} ride.`,
      `From: ${ride.pickup}`,
      `To: ${ride.destination}`,
      driver ? `Driver: ${driver.name}${driver.phone ? ` (${driver.phone})` : ''}` : null,
      vehicle ? `Vehicle: ${vehicle.make} ${vehicle.model} · ${vehicle.registration}` : null,
      ride.startedAt ? `Started at ${clock(ride.startedAt)}` : null,
    ].filter(Boolean);
    void Share.share({ message: lines.join('\n') });
  }, [details]);

  const rideOptions = useCallback(() => {
    Alert.alert('Ride options', undefined, [
      { text: 'Share trip details', onPress: shareTrip },
      { text: 'Cancel ride', style: 'destructive', onPress: () => cancel('Cancel ride') },
      { text: 'Close', style: 'cancel' },
    ]);
  }, [shareTrip, cancel]);

  if (!details) {
    return (
      <View style={[styles.center, { paddingTop: insets.top }]}>
        {error ? (
          <>
            <Text style={styles.errorText}>{error}</Text>
            <PrimaryButton label="Try again" onPress={() => { void refresh(); }} />
            <View style={styles.errorHomeAction}>
              <SecondaryButton label="Back to home" onPress={() => router.replace('/(tabs)')} />
            </View>
          </>
        ) : (
          <ActivityIndicator size="large" color={T.green} />
        )}
      </View>
    );
  }

  const { ride, driver } = details;
  const kind: 'auto' | 'bike' = ride.vehicleType === 'bike' ? 'bike' : 'auto';
  const kindName = kind === 'bike' ? 'bike' : 'auto';
  const amount = ride.payableInr ?? ride.fareInr;

  if (stage === 'pay') return <PayStage details={details} busy={busy} error={error} onPay={(m) => act((t) => payRide(t, rideId, m))} />;
  if (stage === 'rate') {
    return (
      <RateStage
        details={details}
        busy={busy}
        error={error}
        onSubmit={async (r) => {
          await act((t) => rateRide(t, rideId, r));
        }}
      />
    );
  }
  if (stage === 'done') return <DoneStage details={details} />;
  if (stage === 'cancelled') return <CancelledStage details={details} />;

  // ---- Map stages: searching / assigned / arrived / trip ----
  const hasMap = !!(pickupCoords && dropCoords && route);
  const sheetMax = Math.round(height * 0.62);
  const waitLeft = ride.arrivedAt ? Math.max(0, FREE_WAIT_SEC - Math.floor((now - new Date(ride.arrivedAt).getTime()) / 1000)) : 0;
  const searchFor = Math.max(0, Math.floor((now - new Date(ride.createdAt).getTime()) / 1000));
  const nearbyOfKind = searching && fleetRevealed ? fleet.filter((v) => (v.kind ?? 'bike') === kind).length : 0;
  const reachBy = ride.startedAt && route?.durationMin
    ? new Date(new Date(ride.startedAt).getTime() + route.durationMin * 60_000) : null;
  const tripProgress = ride.startedAt && route?.durationMin
    ? Math.min(0.95, (now - new Date(ride.startedAt).getTime()) / (route.durationMin * 60_000)) : null;

  return (
    <View style={styles.root}>
      <View style={StyleSheet.absoluteFill}>
        {hasMap ? (
          <RouteMap
            ref={mapRef}
            pickup={pickupCoords!}
            drop={dropCoords!}
            route={route!.coordinates}
            nearby={searching && fleetRevealed ? fleet : NO_FLEET}
            vehicle={kind}
            pickupLabel={ride.pickup}
            dropLabel={ride.destination}
            bottomPadRatio={0.6}
            onReady={() => setMapReady((n) => n + 1)}
            onApproachEta={(mins) => {
              setApproachMins(mins);
              if (mins != null) setApproachTotal((t) => (t == null || mins > t ? mins : t));
              // The test driver's vehicle reached the pickup on the map: show "Your auto is here".
              if (mins === 0 && details.simulated) setTestArrivedAt((t) => t ?? Date.now());
            }}
          />
        ) : (
          <View style={styles.mapFallback} />
        )}
      </View>

      {/* Top bar */}
      <View style={[styles.topBar, { top: insets.top + 8 }]} pointerEvents="box-none">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to home"
          onPress={() => router.replace('/(tabs)')}
          style={({ pressed }) => [styles.roundBtn, pressed && styles.dim]}
        >
          <Ionicons name={stage === 'assigned' ? 'chevron-down' : 'arrow-back'} size={24} color={T.ink} />
        </Pressable>
        {stage === 'searching' ? null : stage === 'trip' ? (
          <Pressable accessibilityRole="button" accessibilityLabel="SOS emergency" onPress={sos} style={({ pressed }) => [styles.sosBtn, pressed && styles.dim]}>
            <Ionicons name="shield" size={17} color="#FFFFFF" />
            <Text style={styles.sosText}>SOS</Text>
          </Pressable>
        ) : (
          <View style={styles.topRight}>
            {(stage === 'assigned' || stage === 'arrived') && pickupCoords ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="See the pickup spot in street view"
                onPress={() => { void openStreetView(pickupCoords); }}
                style={({ pressed }) => [styles.safetyBtn, pressed && styles.dim]}
              >
                <Ionicons name="walk-outline" size={17} color={T.green} />
                {width >= 360 ? <Text style={styles.streetText}>Street view</Text> : null}
              </Pressable>
            ) : null}
            <Pressable accessibilityRole="button" accessibilityLabel="Safety" onPress={sos} style={({ pressed }) => [styles.safetyBtn, pressed && styles.dim]}>
              <Ionicons name="shield-outline" size={17} color={T.redText} />
              <Text style={styles.safetyText}>Safety</Text>
            </Pressable>
          </View>
        )}
      </View>

      {stage === 'arrived' ? (
        <View style={[styles.banner, { top: insets.top + 66 }]}>
          <View style={styles.bannerIcon}><Ionicons name="notifications" size={18} color="#FFFFFF" /></View>
          <View style={styles.flex}>
            <Text style={styles.bannerTitle}>Your {kindName} is here</Text>
            <Text style={styles.bannerSub} numberOfLines={1}>{firstName(driver?.name)} is waiting at your pickup</Text>
          </View>
        </View>
      ) : null}

      <View style={[styles.sheet, { maxHeight: sheetMax, paddingBottom: Math.max(insets.bottom, 16) }]}>
        <View style={styles.handle} />
        <ScrollView contentContainerStyle={styles.sheetBody} showsVerticalScrollIndicator={false}>
          {stage === 'searching' ? (
            <>
              <View style={styles.row}>
                <View style={[styles.vehicleTile, { backgroundColor: kind === 'auto' ? T.goldTint : T.greenTint }]}>
                  <Bobbing><Image source={IMG[kind]} style={styles.vehicleTileImg} resizeMode="contain" /></Bobbing>
                </View>
                <View style={styles.flex}>
                  <Text style={styles.h1} accessibilityRole="header">Finding your {kindName}…</Text>
                  <Text style={styles.sub}>
                    {nearbyOfKind > 0
                      ? `${nearbyOfKind} ${kindName}${nearbyOfKind === 1 ? '' : 's'} near you · waiting for one to accept`
                      : `Asking nearby drivers · ${mmss(searchFor)}`}
                  </Text>
                </View>
              </View>
              <IndeterminateBar />
              <TripCard details={details} />
              <SecondaryButton label="Cancel search" danger disabled={busy} onPress={() => cancel('Cancel search')} />
            </>
          ) : null}

          {stage === 'assigned' && driver ? (
            <>
              <RideTicket
                details={details}
                approachMins={approachMins}
                progress={approachMins != null && approachTotal ? 1 - approachMins / approachTotal : 0.08}
                compact={height < 700 || width < 360}
                onShare={shareTrip}
                onMore={() => rideOptions()}
              />
            </>
          ) : null}

          {stage === 'arrived' && driver ? (
            <RideTicket
              details={details}
              approachMins={0}
              progress={1}
              arrived
              waitLeft={waitLeft}
              compact={height < 700 || width < 360}
              onShare={shareTrip}
              onMore={() => rideOptions()}
            />
          ) : null}

          {stage === 'trip' ? (
            <>
              <View style={styles.rowBetween}>
                <View style={styles.flex}>
                  <Text style={styles.eyebrow}>On the way to drop</Text>
                  <Text style={styles.h1} accessibilityRole="header">
                    {reachBy ? `Reach by ${clock(reachBy)}` : ride.startedAt ? `Started at ${clock(ride.startedAt)}` : 'Trip started'}
                  </Text>
                </View>
                {ride.distanceKm != null ? <Text style={styles.sub}>{ride.distanceKm.toFixed(1)} km trip</Text> : null}
              </View>
              {tripProgress != null ? (
                <View style={styles.progressWrap}>
                  <View style={styles.progressTrack}>
                    <View style={[styles.progressFill, { width: `${Math.round(tripProgress * 100)}%` }]} />
                  </View>
                  <View style={styles.rowBetween}>
                    <Text style={styles.small} numberOfLines={1}>{shortPlace(ride.pickup)}</Text>
                    <Text style={styles.small} numberOfLines={1}>{shortPlace(ride.destination)}</Text>
                  </View>
                  <Text style={styles.tiny}>Estimated from the road route and start time</Text>
                </View>
              ) : null}
              <DriverCard details={details} kind={kind} compact amount={amount} />
              <View style={styles.grid2}>
                <SecondaryButton icon="share-social-outline" label="Share trip" onPress={shareTrip} />
                {driver?.phone ? (
                  <SecondaryButton icon="call-outline" label="Call driver" onPress={() => { void Linking.openURL(`tel:${driver.phone}`); }} />
                ) : (
                  <SecondaryButton icon="shield-outline" label="Safety" onPress={sos} />
                )}
              </View>
            </>
          ) : null}

          {error ? <Text style={styles.errorText}>{error}</Text> : null}
        </ScrollView>
      </View>
    </View>
  );
}

function shortPlace(text: string) {
  return text.split(',')[0]?.trim() || text;
}

// ---------- Pieces ----------

/** Driver-assigned / arrived sheet: the whole sheet is one ride ticket. */
export function RideTicket({ details, approachMins, progress, arrived, waitLeft, compact, onShare, onMore }: {
  details: RideDetails;
  approachMins: number | null;
  /** 0 → just accepted, 1 → at the pickup. Moves the vehicle along the ticket's tear line. */
  progress: number;
  arrived?: boolean;
  /** Seconds of free waiting left once the driver has arrived. */
  waitLeft?: number;
  /** Short screens: slightly smaller type and tiles so the map stays visible. */
  compact?: boolean;
  onShare: () => void;
  onMore: () => void;
}) {
  const { ride, driver, vehicle } = details;
  const kind: 'auto' | 'bike' = ride.vehicleType === 'bike' ? 'bike' : 'auto';
  const payLabel = ride.paymentMethod === 'cash' ? 'Cash' : ride.paymentMethod === 'upi' ? 'UPI' : null;
  const amount = ride.payableInr ?? ride.fareInr;

  // The vehicle drives along the tear line toward the pickup pin at its right end.
  const [trackW, setTrackW] = useState(0);
  const [slide] = useState(() => new Animated.Value(0));
  const carW = compact ? 44 : 50;
  const pinSpace = arrived ? 0 : 26;
  const target = Math.max(0, (trackW - carW - pinSpace) * Math.min(1, Math.max(0, progress)));
  useEffect(() => {
    Animated.timing(slide, { toValue: target, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [slide, target]);
  // Once the vehicle is at the pickup the whole tear line (track + vehicle) has done its job:
  // fade it out, then take it out of the sheet.
  const [lineFade] = useState(() => new Animated.Value(arrived ? 0 : 1));
  const [lineGone, setLineGone] = useState(!!arrived);
  useEffect(() => {
    Animated.timing(lineFade, { toValue: arrived ? 0 : 1, duration: arrived ? 900 : 250, delay: arrived ? 500 : 0, useNativeDriver: true })
      .start(({ finished }) => { if (finished) setLineGone(!!arrived); });
  }, [lineFade, arrived]);

  if (!driver) return null;
  const facesRight = kind === 'auto'; // the bike picture faces left: mirror it so it drives right

  return (
    <>
      <View style={[styles.tkTop, arrived && styles.tkTopArrived]}>
        <View style={styles.flex}>
          <Text style={[styles.ticketEyebrow, arrived && styles.onGreenSoft]} numberOfLines={1}>
            {arrived ? `Meet at ${shortPlace(ride.pickup)}` : compact ? 'Arrives in' : `Your ${kind} arrives in`}
          </Text>
          <Text
            style={[styles.ticketEta, compact && { fontSize: 24 }, arrived && styles.onGreen, arrived && { fontSize: compact ? 20 : 23, lineHeight: compact ? 25 : 28 }]}
            accessibilityRole="header"
            numberOfLines={arrived ? 2 : 1}
          >
            {arrived
              ? `Your ${kind} is here`
              : approachMins != null && approachMins > 0 ? `${approachMins} min` : `${firstName(driver.name)} is coming`}
          </Text>
          {arrived ? (
            <View style={styles.tkWait}>
              <Ionicons name="timer-outline" size={14} color="#FFFFFF" />
              <Text style={styles.tkWaitText}>
                {waitLeft && waitLeft > 0 ? `Free wait ${mmss(waitLeft)}` : 'Free wait over'}
              </Text>
            </View>
          ) : (
            <Text style={styles.ticketMeet} numberOfLines={1}>Meet at {shortPlace(ride.pickup)}</Text>
          )}
        </View>
        {vehicle ? (
          <View style={styles.tkPlateCol}>
            <Text style={[styles.plateBadge, compact && { fontSize: 12 }]} accessibilityLabel={`Number plate ${vehicle.registration}`}>
              {formatPlate(vehicle.registration)}
            </Text>
            <Text style={[styles.plateModel, arrived && styles.onGreenSoft]} numberOfLines={1}>{vehicle.make} {vehicle.model}</Text>
          </View>
        ) : null}
      </View>

      {/* Tear line: the vehicle rides along it to the pickup pin. */}
      {lineGone && arrived ? null : (
      <Animated.View
        style={[styles.tkTear, { opacity: lineFade }]}
        onLayout={(e) => setTrackW(e.nativeEvent.layout.width - 40)}
        accessible
        accessibilityLabel={arrived ? `Your ${kind} has reached the pickup` : `Your ${kind} is on the way to the pickup`}
      >
        <View style={[styles.tkNotch, styles.tkNotchLeft]} />
        <View style={[styles.tkNotch, styles.tkNotchRight]} />
        <View style={styles.tkTrack}>
          <View style={styles.tkDash} />
          {/* Travelled part: a full-width bar slid in from the left (native driver can't animate width). */}
          <View style={styles.tkDoneClip}>
            <Animated.View
              style={[styles.tkDone, { width: Math.max(trackW, 1), transform: [{ translateX: Animated.add(slide, carW / 2 - Math.max(trackW, 1)) }] }]}
            />
          </View>
          {!arrived ? (
            <View style={styles.tkPin}><View style={styles.tkPinDot} /></View>
          ) : null}
          <Animated.View style={[styles.tkCar, { width: carW, transform: [{ translateX: slide }] }]}>
            <Image
              source={IMG[kind]}
              style={[{ width: carW, height: carW * 0.86 }, !facesRight && { transform: [{ scaleX: -1 }] }]}
              resizeMode="contain"
            />
          </Animated.View>
        </View>
      </Animated.View>
      )}
      {lineGone && arrived ? <View style={{ height: 14 }} /> : null}

      {ride.startOtp ? (
        <View style={styles.codeRow}>
          <View style={styles.flex}>
            <Text style={styles.codeLabel}>Ride code</Text>
            <Text style={styles.codeHint} numberOfLines={1}>
              {arrived ? 'Tell it to start the ride' : compact ? 'At pickup' : 'Say it at pickup'}
            </Text>
          </View>
          <View
            style={styles.codeTiles}
            accessible
            accessibilityLabel={`Ride code ${ride.startOtp.split('').join(' ')}. Tell it to your driver to start the ride.`}
          >
            {ride.startOtp.split('').map((d, i) => (
              <View key={i} style={[styles.codeTile, compact && { width: 34, height: 42 }]}><Text style={styles.codeDigit}>{d}</Text></View>
            ))}
          </View>
        </View>
      ) : null}

      <View style={styles.ticketDriver}>
        <View style={styles.ticketAvatar}><Text style={styles.ticketAvatarText}>{initials(driver.name)}</Text></View>
        <View style={styles.flex}>
          <Text style={styles.ticketName} numberOfLines={1}>{driver.name}</Text>
          <Text style={styles.ticketMeta} numberOfLines={1}>
            ★ {driver.ratingAvg != null ? driver.ratingAvg.toFixed(1) : 'New'}
            {driver.completedRides ? ` · ${driver.completedRides.toLocaleString('en-IN')} rides` : ''}
          </Text>
        </View>
        <Image source={IMG[kind]} style={styles.tkDriverVehicle} resizeMode="contain" />
      </View>

      <View style={styles.ticketActions}>
        <TicketAction
          icon="call"
          label="Call"
          tone="green"
          disabled={!driver.phone}
          onPress={() => { if (driver.phone) void Linking.openURL(`tel:${driver.phone}`); }}
        />
        <TicketAction
          icon="chatbubble-ellipses"
          label="Message"
          tone="green"
          disabled={!driver.phone}
          onPress={() => { if (driver.phone) void Linking.openURL(`sms:${driver.phone}`); }}
        />
        <TicketAction icon="share-social" label="Share" tone="gold" onPress={onShare} />
        <TicketAction icon="ellipsis-horizontal" label="More" tone="grey" onPress={onMore} />
      </View>

      {payLabel ? (
        <View style={styles.ticketPayRow}>
          <Ionicons name={ride.paymentMethod === 'cash' ? 'cash-outline' : 'phone-portrait-outline'} size={16} color={T.green} />
          <Text style={styles.ticketPayText}>
            Pay {payLabel === 'UPI' ? 'by UPI' : 'in cash'}{amount != null ? ` · ₹${amount}` : ''}
          </Text>
          {ride.couponCode && ride.discountInr > 0 ? (
            <Text style={styles.couponBadge}>{ride.couponCode} −₹{ride.discountInr}</Text>
          ) : null}
        </View>
      ) : null}
    </>
  );
}

const ACTION_TONES = {
  green: { bg: '#E7F5EC', fg: '#12803D' },
  gold: { bg: '#FDF3DC', fg: '#6B4600' },
  grey: { bg: '#F1F3F1', fg: '#16241B' },
} as const;

function TicketAction({ icon, label, tone, onPress, disabled }: {
  icon: keyof typeof Ionicons.glyphMap; label: string; tone: keyof typeof ACTION_TONES;
  onPress: () => void; disabled?: boolean;
}) {
  const c = ACTION_TONES[tone];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.ticketAction, { backgroundColor: c.bg }, disabled && styles.disabled, pressed && styles.dim]}
    >
      <Ionicons name={icon} size={20} color={c.fg} />
      <Text style={[styles.ticketActionText, { color: c.fg }]}>{label}</Text>
    </Pressable>
  );
}

function TripCard({ details }: { details: RideDetails }) {
  const { ride } = details;
  const payLabel = ride.paymentMethod === 'cash' ? 'Cash' : ride.paymentMethod === 'upi' ? 'UPI' : null;
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.timeline}>
          <View style={styles.dotGreen} />
          <View style={styles.timelineLine} />
          <View style={styles.dotSquare} />
        </View>
        <View style={[styles.flex, { gap: 10 }]}>
          {/* Full addresses (no cut-off) so the rider can check exactly where they're going. */}
          <View><Text style={styles.label}>Pickup</Text><Text style={styles.place}>{ride.pickup}</Text></View>
          <View><Text style={styles.label}>Drop</Text><Text style={styles.place}>{ride.destination}</Text></View>
        </View>
      </View>
      <View style={styles.divider} />
      <View style={styles.row}>
        <Text style={styles.strongSmall}>{ride.vehicleType === 'bike' ? 'Bike' : 'Auto'}{payLabel ? ` · ${payLabel}` : ''}</Text>
        {ride.couponCode && ride.discountInr > 0 ? (
          <Text style={styles.couponBadge}>{ride.couponCode} −₹{ride.discountInr}</Text>
        ) : null}
        <View style={styles.flex} />
        <Text style={styles.price}>{ride.payableInr != null ? `₹${ride.payableInr}` : ''}</Text>
      </View>
    </View>
  );
}

function DriverCard({ details, kind, compact, amount }: {
  details: RideDetails; kind: 'auto' | 'bike'; compact?: boolean; amount?: number | null;
}) {
  const { driver, vehicle } = details;
  if (!driver) return null;
  const rating = driver.ratingAvg != null ? `★ ${driver.ratingAvg.toFixed(1)}` : 'New';
  return (
    <View style={[styles.card, styles.row, compact && { backgroundColor: T.canvas, borderColor: T.canvas }]}>
      <View>
        <View style={[styles.avatar, compact && styles.avatarSmall]}>
          <Text style={[styles.avatarText, compact && { fontSize: 16 }]}>{initials(driver.name)}</Text>
        </View>
        {!compact ? <Text style={styles.ratingBadge}>{rating}</Text> : null}
      </View>
      <View style={[styles.flex, { gap: 3 }]}>
        <Text style={styles.driverName} numberOfLines={1}>{driver.name}{compact ? ` · ${rating}` : ''}</Text>
        <Text style={styles.small} numberOfLines={1}>
          {vehicle ? `${vehicle.make} ${vehicle.model}` : kind === 'bike' ? 'Bike' : 'Auto'}
          {!compact ? ` · ${driver.completedRides} ride${driver.completedRides === 1 ? '' : 's'}` : ''}
        </Text>
        {compact && vehicle ? <Text style={[styles.plate, { alignSelf: 'flex-start' }]}>{vehicle.registration}</Text> : null}
      </View>
      {!compact ? (
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          <Image source={IMG[kind]} style={{ width: 54, height: 40 }} resizeMode="contain" />
          {vehicle ? <Text style={styles.plate}>{vehicle.registration}</Text> : null}
        </View>
      ) : amount != null ? (
        <Text style={styles.price}>₹{amount}</Text>
      ) : null}
    </View>
  );
}

function PrimaryButton({ label, onPress, disabled, icon }: {
  label: string; onPress: () => void; disabled?: boolean; icon?: keyof typeof Ionicons.glyphMap;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.primary, disabled && styles.disabled, pressed && styles.dim]}
    >
      {icon ? <Ionicons name={icon} size={20} color="#FFFFFF" /> : null}
      <Text style={styles.primaryText}>{label}</Text>
    </Pressable>
  );
}

function SecondaryButton({ label, onPress, disabled, danger, icon }: {
  label: string; onPress: () => void; disabled?: boolean; danger?: boolean; icon?: keyof typeof Ionicons.glyphMap;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.secondary, disabled && styles.disabled, pressed && styles.dim]}
    >
      {icon ? <Ionicons name={icon} size={18} color={T.green} /> : null}
      <Text style={[styles.secondaryText, danger && { color: T.redText }]}>{label}</Text>
    </Pressable>
  );
}

function Bobbing({ children }: { children: ReactNode }) {
  const y = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(y, { toValue: -3, duration: 600, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.timing(y, { toValue: 0, duration: 600, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [y]);
  return <Animated.View style={{ transform: [{ translateY: y }] }}>{children}</Animated.View>;
}

function IndeterminateBar() {
  const x = useState(() => new Animated.Value(0))[0];
  const [w, setW] = useState(0);
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(x, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.ease), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [x]);
  return (
    <View style={styles.barTrack} onLayout={(e) => setW(e.nativeEvent.layout.width)} accessibilityElementsHidden>
      <Animated.View
        style={[styles.barFill, { width: w * 0.4, transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [-w * 0.4, w] }) }] }]}
      />
    </View>
  );
}

// ---------- Full-screen stages ----------

function FullScreen({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: T.canvas }}
      contentContainerStyle={[styles.full, { paddingTop: insets.top + 24, paddingBottom: Math.max(insets.bottom, 20) + 8 }]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.fullInner}>{children}</View>
    </ScrollView>
  );
}

function PayStage({ details, busy, error, onPay }: {
  details: RideDetails; busy: boolean; error: string; onPay: (m: 'cash' | 'upi') => void;
}) {
  const { ride, driver, vehicle } = details;
  const [method, setMethod] = useState<'cash' | 'upi'>(ride.paymentMethod === 'cash' ? 'cash' : 'upi');
  const kind: 'auto' | 'bike' = ride.vehicleType === 'bike' ? 'bike' : 'auto';
  const total = ride.payableInr ?? ride.fareInr;
  const tripMin = ride.startedAt && ride.completedAt
    ? Math.max(1, Math.round((new Date(ride.completedAt).getTime() - new Date(ride.startedAt).getTime()) / 60_000)) : null;
  const meta = [
    ride.distanceKm != null ? `${ride.distanceKm.toFixed(1)} km` : null,
    tripMin != null ? `${tripMin} min` : null,
    vehicle?.registration ?? null,
  ].filter(Boolean).join(' · ');
  return (
    <FullScreen>
      <View style={styles.centerCol}>
        <PopTick />
        <Text style={styles.h1Big} accessibilityRole="header">You&apos;ve arrived</Text>
        <Text style={styles.sub}>{shortPlace(ride.destination)}{ride.completedAt ? ` · ${clock(ride.completedAt)}` : ''}</Text>
      </View>

      <View style={styles.paperCard}>
        <View style={styles.row}>
          <View style={[styles.vehicleTileSm, { backgroundColor: kind === 'auto' ? T.goldTint : T.greenTint }]}>
            <Image source={IMG[kind]} style={{ width: 44, height: 38 }} resizeMode="contain" />
          </View>
          <View style={styles.flex}>
            <Text style={styles.driverName}>{kind === 'bike' ? 'Bike' : 'Auto'}{driver ? ` with ${driver.name}` : ''}</Text>
            {meta ? <Text style={styles.small}>{meta}</Text> : null}
          </View>
        </View>
        <View style={styles.divider} />
        {ride.fareInr != null ? (
          <>
            <View style={styles.rowBetween}><Text style={styles.fareLabel}>Ride fare</Text><Text style={styles.fareValue}>₹{ride.fareInr}</Text></View>
            {ride.discountInr > 0 ? (
              <View style={styles.rowBetween}>
                <Text style={styles.fareLabel}>Coupon{ride.couponCode ? ` ${ride.couponCode}` : ''}</Text>
                <Text style={styles.fareDiscount}>−₹{ride.discountInr}</Text>
              </View>
            ) : null}
            <View style={styles.divider} />
            <View style={styles.rowBetween}><Text style={styles.totalLabel}>Total to pay</Text><Text style={styles.totalValue}>₹{total}</Text></View>
          </>
        ) : (
          <Text style={styles.sub}>This ride was booked before fares were saved. Pay the driver the agreed fare.</Text>
        )}
      </View>

      <Text style={styles.sectionLabel}>Pay with</Text>
      <View style={{ gap: 10 }}>
        <PayOption on={method === 'upi'} mark="UPI" tint="#FFF1E3" title="UPI" sub="Pay the driver from any UPI app" onPress={() => setMethod('upi')} />
        <PayOption on={method === 'cash'} mark="₹" tint={T.greenTint} title="Cash" sub={total != null ? `Pay ₹${total} to the driver` : 'Pay the driver in cash'} onPress={() => setMethod('cash')} />
      </View>

      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      <View style={{ height: 8 }} />
      <PrimaryButton
        label={busy ? 'Saving…' : method === 'upi' ? `I paid ${total != null ? `₹${total} ` : ''}by UPI` : `I paid ${total != null ? `₹${total} ` : ''}in cash`}
        disabled={busy}
        onPress={() => onPay(method)}
      />
      <Pressable accessibilityRole="button" onPress={() => router.push('/support')} style={styles.helpLink}>
        <Text style={styles.small}>Problem with the fare? <Text style={styles.linkText}>Get help</Text></Text>
      </Pressable>
    </FullScreen>
  );
}

function PayOption({ on, mark, tint, title, sub, onPress }: {
  on: boolean; mark: string; tint: string; title: string; sub: string; onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      accessibilityLabel={`${title}. ${sub}`}
      onPress={onPress}
      style={({ pressed }) => [styles.payOption, on && styles.payOptionOn, pressed && styles.dim]}
    >
      <View style={[styles.payMark, { backgroundColor: tint }]}><Text style={styles.payMarkText}>{mark}</Text></View>
      <View style={styles.flex}>
        <Text style={styles.driverName}>{title}</Text>
        <Text style={styles.small}>{sub}</Text>
      </View>
      <View style={[styles.radio, on && styles.radioOn]}>{on ? <View style={styles.radioDot} /> : null}</View>
    </Pressable>
  );
}

function PopTick() {
  const s = useState(() => new Animated.Value(0.6))[0];
  useEffect(() => {
    Animated.spring(s, { toValue: 1, friction: 4, useNativeDriver: true }).start();
  }, [s]);
  return (
    <Animated.View style={[styles.tick, { transform: [{ scale: s }] }]}>
      <Ionicons name="checkmark" size={40} color="#FFFFFF" />
    </Animated.View>
  );
}

const MOODS = ['', 'Bad', 'Not great', 'Okay', 'Good', 'Excellent!'];

function RateStage({ details, busy, error, onSubmit }: {
  details: RideDetails; busy: boolean; error: string;
  onSubmit: (r: { stars: number; tags: string[]; tipInr: number; comment: string }) => Promise<void>;
}) {
  const { ride, driver } = details;
  const kind: 'auto' | 'bike' = ride.vehicleType === 'bike' ? 'bike' : 'auto';
  const tagOptions = useMemo(
    () => ['Polite driver', 'Safe driving', kind === 'bike' ? 'Clean bike' : 'Clean auto', 'On time', 'Knew the route'],
    [kind],
  );
  const [stars, setStars] = useState(5);
  const [tags, setTags] = useState<string[]>([]);
  const [tip, setTip] = useState(0);
  const [comment, setComment] = useState('');
  const toggle = (t: string) => setTags((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]));
  return (
    <FullScreen>
      <View style={{ alignItems: 'flex-end' }}>
        <Pressable accessibilityRole="button" onPress={() => router.replace('/(tabs)')} hitSlop={10} style={styles.linkBtn}>
          <Text style={styles.skip}>Skip</Text>
        </Pressable>
      </View>
      <View style={styles.centerCol}>
        <View>
          <View style={styles.avatarBig}><Text style={styles.avatarBigText}>{initials(driver?.name)}</Text></View>
          <Image source={IMG[kind]} style={styles.avatarVehicle} resizeMode="contain" />
        </View>
        <Text style={[styles.h1Big, { textAlign: 'center' }]} accessibilityRole="header">
          How was your ride with {firstName(driver?.name)}?
        </Text>
        <Text style={styles.sub}>
          {shortPlace(ride.pickup)} → {shortPlace(ride.destination)}{ride.payableInr != null ? ` · ₹${ride.payableInr}` : ''}
        </Text>
      </View>

      <View style={styles.starsRow} accessibilityRole="radiogroup" accessibilityLabel="Rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable key={n} accessibilityRole="radio" accessibilityState={{ checked: n === stars }} accessibilityLabel={`${n} star${n > 1 ? 's' : ''}`} onPress={() => setStars(n)} hitSlop={4} style={styles.starBtn}>
            <Ionicons name={n <= stars ? 'star' : 'star-outline'} size={40} color={n <= stars ? '#F5B400' : '#C9CEC9'} />
          </Pressable>
        ))}
      </View>
      <Text style={[styles.mood, { color: stars >= 4 ? T.green : stars === 3 ? T.goldInk : T.redText }]}>{MOODS[stars]}</Text>

      <Text style={styles.sectionLabel}>What went well?</Text>
      <View style={styles.tagWrap}>
        {tagOptions.map((t) => {
          const on = tags.includes(t);
          return (
            <Pressable key={t} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => toggle(t)} style={({ pressed }) => [styles.tag, on && styles.tagOn, pressed && styles.dim]}>
              <Text style={[styles.tagText, on && styles.tagTextOn]}>{t}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.sectionLabel}>Add a tip for {firstName(driver?.name)} <Text style={styles.small}>(pay it to them directly)</Text></Text>
      <View style={styles.grid4}>
        {[0, 10, 20, 30].map((amt) => {
          const on = amt === tip;
          return (
            <Pressable key={amt} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setTip(amt)} style={({ pressed }) => [styles.tipBtn, on && styles.tipBtnOn, pressed && styles.dim]}>
              <Text style={[styles.tipText, on && { color: '#FFFFFF' }]}>{amt === 0 ? 'No tip' : `₹${amt}`}</Text>
            </Pressable>
          );
        })}
      </View>

      <TextInput
        value={comment}
        onChangeText={setComment}
        placeholder="Anything else? (optional)"
        placeholderTextColor="#8A938C"
        multiline
        maxLength={500}
        style={styles.comment}
        accessibilityLabel="Anything else"
      />

      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      <PrimaryButton
        label={busy ? 'Sending…' : tip ? `Submit & tip ₹${tip}` : 'Submit rating'}
        disabled={busy}
        onPress={() => { void onSubmit({ stars, tags, tipInr: tip, comment }); }}
      />
    </FullScreen>
  );
}

function DoneStage({ details }: { details: RideDetails }) {
  const { driver, rating } = details;
  return (
    <FullScreen>
      <View style={[styles.centerCol, { marginTop: 60 }]}>
        <PopTick />
        <Text style={styles.h1Big} accessibilityRole="header">Thanks for riding!</Text>
        {rating ? (
          <Text style={styles.sub}>
            You rated {firstName(driver?.name)} {rating.stars}★{rating.tipInr ? ` and added a ₹${rating.tipInr} tip` : ''}.
          </Text>
        ) : null}
      </View>
      <View style={{ height: 24 }} />
      <PrimaryButton label="Back to home" onPress={() => router.replace('/(tabs)')} />
    </FullScreen>
  );
}

function CancelledStage({ details }: { details: RideDetails }) {
  return (
    <FullScreen>
      <View style={[styles.centerCol, { marginTop: 60 }]}>
        <View style={[styles.tick, { backgroundColor: T.redText, shadowColor: T.redText }]}>
          <Ionicons name="close" size={40} color="#FFFFFF" />
        </View>
        <Text style={styles.h1Big} accessibilityRole="header">Ride cancelled</Text>
        <Text style={styles.sub}>
          {details.ride.cancelledAt ? `Cancelled at ${clock(details.ride.cancelledAt)}. ` : ''}No money was charged.
        </Text>
      </View>
      <View style={{ height: 24 }} />
      <PrimaryButton label="Book another ride" onPress={() => router.replace('/(tabs)')} />
    </FullScreen>
  );
}

const shadow = {
  shadowColor: T.ink,
  shadowOpacity: 0.12,
  shadowRadius: 14,
  shadowOffset: { width: 0, height: 6 },
  elevation: 6,
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#EEF0EE' },
  errorHomeAction: { width: '100%', maxWidth: 360, height: 52 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24, backgroundColor: T.canvas },
  mapFallback: { flex: 1, backgroundColor: '#EEF0EE' },
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  dim: { opacity: 0.8 },
  disabled: { opacity: 0.45 },

  topBar: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', zIndex: 5 },
  roundBtn: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', ...shadow },
  safetyBtn: { height: 46, paddingHorizontal: 16, borderRadius: 23, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', gap: 8, ...shadow },
  safetyText: { color: T.redText, fontSize: 14, fontWeight: '800' },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  streetText: { color: T.green, fontSize: 14, fontWeight: '800' },
  sosBtn: { height: 46, paddingHorizontal: 18, borderRadius: 23, backgroundColor: T.red, flexDirection: 'row', alignItems: 'center', gap: 8, ...shadow, shadowColor: T.red },
  sosText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  banner: { position: 'absolute', left: 16, right: 16, zIndex: 5, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, backgroundColor: T.green, ...shadow, shadowColor: T.green },
  bannerIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  bannerTitle: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  bannerSub: { color: '#DDF2E5', fontSize: 12, fontWeight: '500' },

  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#FFFFFF', borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 10, ...shadow, shadowOffset: { width: 0, height: -8 } },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: T.line, marginBottom: 8 },
  sheetBody: { paddingHorizontal: 20, paddingBottom: 6, gap: 14, width: '100%', maxWidth: 560, alignSelf: 'center' },

  eyebrow: { color: T.green, fontSize: 13, fontWeight: '700' },
  h1: { color: T.ink, fontSize: 21, fontWeight: '800', letterSpacing: -0.2 },
  h1Big: { color: T.ink, fontSize: 24, fontWeight: '800', letterSpacing: -0.3, marginTop: 6 },
  sub: { color: T.muted, fontSize: 13, fontWeight: '600' },
  small: { color: T.muted, fontSize: 12, fontWeight: '600' },
  tiny: { color: '#8A938C', fontSize: 11, fontWeight: '600' },
  strong: { color: T.ink, fontWeight: '800' },
  strongSmall: { color: T.ink, fontSize: 13, fontWeight: '700' },
  chip: { color: T.muted, fontSize: 12, fontWeight: '700', backgroundColor: T.canvas, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, overflow: 'hidden' },
  label: { color: T.muted, fontSize: 12, fontWeight: '700' },
  place: { color: T.ink, fontSize: 14, fontWeight: '700' },
  price: { color: T.ink, fontSize: 18, fontWeight: '800' },
  couponBadge: { color: T.green, backgroundColor: T.greenTint, fontSize: 12, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, overflow: 'hidden' },

  vehicleTile: { width: 60, height: 54, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  vehicleTileImg: { width: 50, height: 44 },
  vehicleTileSm: { width: 52, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  barTrack: { height: 6, borderRadius: 3, backgroundColor: T.greenTint, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3, backgroundColor: T.greenBright },

  card: { borderWidth: 1, borderColor: T.line, borderRadius: 18, padding: 14, gap: 12, backgroundColor: '#FFFFFF' },
  timeline: { alignItems: 'center', alignSelf: 'stretch', paddingVertical: 5 },
  dotGreen: { width: 10, height: 10, borderRadius: 5, backgroundColor: T.greenBright },
  timelineLine: { width: 2, flex: 1, backgroundColor: T.line, marginVertical: 4 },
  dotSquare: { width: 10, height: 10, borderRadius: 3, backgroundColor: T.ink },
  divider: { height: 1, backgroundColor: T.line },

  avatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: T.greenTint, alignItems: 'center', justifyContent: 'center' },
  avatarSmall: { width: 46, height: 46, borderRadius: 23 },
  avatarText: { color: T.green, fontSize: 19, fontWeight: '800' },
  ratingBadge: { marginTop: -10, alignSelf: 'center', backgroundColor: T.ink, color: '#FFFFFF', fontSize: 11, fontWeight: '800', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8, overflow: 'hidden' },
  driverName: { color: T.ink, fontSize: 15, fontWeight: '800' },
  plate: { backgroundColor: T.plate, borderWidth: 1.5, borderColor: T.ink, color: T.ink, fontSize: 12, fontWeight: '800', letterSpacing: 0.8, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, overflow: 'hidden' },

  tkTop: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 18 },
  tkTopArrived: { backgroundColor: T.greenBright },
  onGreen: { color: '#FFFFFF' },
  onGreenSoft: { color: '#DDF2E5' },
  tkWait: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.18)' },
  tkWaitText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  tkPlateCol: { alignItems: 'flex-end', gap: 4 },
  tkTear: { marginHorizontal: -20, marginVertical: -4, paddingHorizontal: 20, height: 46, justifyContent: 'center' },
  tkNotch: { position: 'absolute', top: 14, width: 18, height: 18, borderRadius: 9, backgroundColor: '#E3E8E4' },
  tkNotchLeft: { left: -9 },
  tkNotchRight: { right: -9 },
  tkTrack: { height: 46, justifyContent: 'center' },
  tkDash: { position: 'absolute', left: 0, right: 0, top: 22, borderTopWidth: 2, borderStyle: 'dashed', borderColor: '#CFDDD3' },
  tkDoneClip: { position: 'absolute', left: 0, right: 0, top: 22, height: 3, overflow: 'hidden', borderRadius: 2 },
  tkDone: { height: 3, borderRadius: 2, backgroundColor: T.greenBright },
  tkPin: { position: 'absolute', right: 0, top: 12, width: 22, height: 22, borderRadius: 11, backgroundColor: T.greenBright, borderWidth: 3, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', ...shadow },
  tkPinDot: { width: 6, height: 6, borderRadius: 2, backgroundColor: '#FFFFFF' },
  tkCar: { position: 'absolute', left: 0, bottom: 20 },
  tkDriverVehicle: { width: 44, height: 38 },
  ticket: { borderRadius: 20, backgroundColor: T.greenSoft, borderWidth: 1, borderColor: '#DCEFE3', overflow: 'hidden' },
  ticketTop: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12 },
  ticketEyebrow: { color: T.muted, fontSize: 13, fontWeight: '600' },
  ticketEta: { color: T.ink, fontSize: 28, fontWeight: '800', letterSpacing: -0.5, marginTop: 1 },
  ticketMeet: { color: T.green, fontSize: 13, fontWeight: '700', marginTop: 2 },
  ticketVehicleCol: { alignItems: 'center' },
  ticketVehicle: { width: 72, height: 58, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  ticketVehicleImg: { width: 54, height: 46 },
  tear: { height: 18, justifyContent: 'center' },
  tearLine: { marginHorizontal: 16, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: '#C9DCCF' },
  notch: { position: 'absolute', top: 0, width: 18, height: 18, borderRadius: 9, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DCEFE3' },
  notchLeft: { left: -9 },
  notchRight: { right: -9 },
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 },
  codeLabel: { color: T.ink, fontSize: 15, fontWeight: '800' },
  codeHint: { color: T.muted, fontSize: 12, fontWeight: '600', marginTop: 1 },
  codeTiles: { flexDirection: 'row', gap: 6 },
  codeTile: { width: 38, height: 46, borderRadius: 11, backgroundColor: T.ink, alignItems: 'center', justifyContent: 'center' },
  codeDigit: { color: '#F4BC2C', fontSize: 24, fontWeight: '800', fontVariant: ['tabular-nums'] },
  ticketDriver: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 16, backgroundColor: '#F4F7F5' },
  ticketAvatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: T.greenBright, alignItems: 'center', justifyContent: 'center' },
  ticketAvatarText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  ticketName: { color: T.ink, fontSize: 15, fontWeight: '800' },
  ticketMeta: { color: T.muted, fontSize: 12, fontWeight: '600', marginTop: 1 },
  plateBadge: { marginTop: -8, backgroundColor: '#F4BC2C', color: T.ink, borderWidth: 1.5, borderColor: T.ink, borderRadius: 6, overflow: 'hidden', paddingHorizontal: 7, paddingVertical: 2, fontSize: 13, fontWeight: '800', letterSpacing: 0.8, fontVariant: ['tabular-nums'] },
  plateModel: { color: T.muted, fontSize: 12, fontWeight: '600', marginTop: 1 },
  ticketActions: { flexDirection: 'row', gap: 8 },
  ticketAction: { flex: 1, minHeight: 56, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 3 },
  ticketActionText: { fontSize: 12, fontWeight: '700' },
  ticketPayRow: { flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center' },
  ticketPayText: { color: T.ink, fontSize: 13, fontWeight: '700' },
  pickupTitle: { color: T.ink, fontSize: 21, fontWeight: '800', textAlign: 'center', letterSpacing: -0.2 },
  pinBar: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 64, paddingHorizontal: 18, borderRadius: 14, backgroundColor: T.green },
  pinBarLabel: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
  pinBarCode: { color: '#FFFFFF', fontSize: 34, fontWeight: '800', letterSpacing: 4, fontVariant: ['tabular-nums'] },
  detailsCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: T.line, backgroundColor: '#FFFFFF' },
  detailsLabel: { color: T.ink, fontSize: 14, fontWeight: '500' },
  detailsTitle: { color: T.ink, fontSize: 19, fontWeight: '800', lineHeight: 25, marginTop: 4, letterSpacing: -0.2 },
  payChip: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 10, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: T.greenTint },
  payChipText: { color: T.green, fontSize: 13, fontWeight: '700' },
  moreBtn: { width: 48, height: 48, borderRadius: 12, backgroundColor: '#F1F3F1', alignItems: 'center', justifyContent: 'center' },
  driverBox: { padding: 16, borderRadius: 18, borderWidth: 1, borderColor: T.line, backgroundColor: '#FFFFFF', gap: 14 },
  driverTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  avatarRow: { flexDirection: 'row', alignItems: 'flex-end' },
  avatarLg: { width: 68, height: 68, borderRadius: 34, backgroundColor: T.greenTint, borderWidth: 3, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  avatarLgText: { color: T.green, fontSize: 22, fontWeight: '800' },
  avatarVehicleImg: { width: 78, height: 62, marginLeft: -16 },
  ratingPill: { alignSelf: 'flex-start', marginLeft: 8, marginTop: -12, zIndex: 2, backgroundColor: '#FFFFFF', color: T.ink, fontSize: 12, fontWeight: '700', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8, overflow: 'hidden', borderWidth: 1, borderColor: T.line },
  driverUpper: { color: T.ink, fontSize: 16, fontWeight: '600', marginTop: 6, maxWidth: 150 },
  vehicleCol: { flex: 1, minWidth: 0, alignItems: 'flex-end', gap: 4 },
  plateBig: { color: T.ink, fontSize: 22, fontWeight: '800', letterSpacing: 0.3 },
  vehicleName: { color: T.muted, fontSize: 14, fontWeight: '500' },
  topRated: { color: T.muted, fontSize: 12, fontWeight: '600', marginTop: 18 },
  driverActions: { flexDirection: 'row', gap: 10 },
  msgBtn: { flex: 1, minHeight: 52, borderRadius: 12, backgroundColor: '#F1F3F1', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  msgText: { color: T.ink, fontSize: 16, fontWeight: '600' },
  iconSq: { width: 56, minHeight: 52, borderRadius: 12, backgroundColor: '#F1F3F1', alignItems: 'center', justifyContent: 'center' },
  otpStrip: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 18, backgroundColor: T.green },
  otpStripTitle: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  otpStripSub: { color: '#DDF2E5', fontSize: 12, fontWeight: '500', marginTop: 2 },
  otpDigitsRow: { flexDirection: 'row', gap: 6 },
  otpDigit: { width: 32, height: 42, lineHeight: 42, textAlign: 'center', borderRadius: 10, overflow: 'hidden', backgroundColor: '#FFFFFF', color: T.ink, fontSize: 21, fontWeight: '800' },
  otpBig: { alignItems: 'center', gap: 10, paddingVertical: 18, paddingHorizontal: 16, borderRadius: 20, borderWidth: 2, borderStyle: 'dashed', borderColor: T.greenBright, backgroundColor: T.greenSoft },
  otpBigTitle: { color: T.ink, fontSize: 14, fontWeight: '800' },
  otpBigDigit: { width: 54, height: 64, lineHeight: 64, textAlign: 'center', borderRadius: 14, overflow: 'hidden', backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: '#CFE7D8', color: T.ink, fontSize: 32, fontWeight: '800', marginHorizontal: 2 },
  otpHint: { color: T.muted, fontSize: 12, fontWeight: '600', textAlign: 'center' },
  waitChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 12, backgroundColor: T.goldTint },
  waitText: { color: T.goldInk, fontSize: 13, fontWeight: '800' },

  grid2: { flexDirection: 'row', gap: 10 },
  grid3: { flexDirection: 'row', gap: 10 },
  grid4: { flexDirection: 'row', gap: 8 },
  actionTile: { flex: 1, height: 62, borderRadius: 16, borderWidth: 1, borderColor: T.line, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', gap: 5 },
  actionText: { color: T.ink, fontSize: 13, fontWeight: '700' },
  linkBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  cancelLink: { color: T.redText, fontSize: 13, fontWeight: '800' },

  progressWrap: { gap: 8 },
  progressTrack: { height: 8, borderRadius: 4, backgroundColor: '#EEF0EE', overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: 4, backgroundColor: T.greenBright },

  primary: { minHeight: 54, borderRadius: 16, backgroundColor: T.green, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 16, ...shadow, shadowColor: T.green },
  primaryText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  secondary: { flex: 1, minHeight: 50, borderRadius: 14, borderWidth: 1.5, borderColor: T.line, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12 },
  secondaryText: { color: T.ink, fontSize: 15, fontWeight: '700' },
  errorText: { color: T.redText, fontSize: 13, fontWeight: '600', textAlign: 'center' },

  full: { flexGrow: 1, paddingHorizontal: 20 },
  fullInner: { width: '100%', maxWidth: 560, alignSelf: 'center', gap: 16, flexGrow: 1 },
  centerCol: { alignItems: 'center', gap: 8 },
  tick: { width: 76, height: 76, borderRadius: 38, backgroundColor: T.green, alignItems: 'center', justifyContent: 'center', borderWidth: 10, borderColor: T.greenTint },
  paperCard: { backgroundColor: '#FFFFFF', borderRadius: 20, padding: 16, gap: 12, ...shadow, shadowOpacity: 0.06 },
  fareLabel: { color: T.muted, fontSize: 14, fontWeight: '600' },
  fareValue: { color: T.ink, fontSize: 14, fontWeight: '700' },
  fareDiscount: { color: T.green, fontSize: 14, fontWeight: '800' },
  totalLabel: { color: T.ink, fontSize: 16, fontWeight: '800' },
  totalValue: { color: T.ink, fontSize: 26, fontWeight: '800' },
  sectionLabel: { color: T.muted, fontSize: 13, fontWeight: '700' },
  payOption: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 2, borderColor: T.line, backgroundColor: '#FFFFFF' },
  payOptionOn: { borderColor: T.greenBright, backgroundColor: T.greenSoft },
  payMark: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  payMarkText: { color: T.ink, fontSize: 12, fontWeight: '900' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: '#C9CEC9', alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: T.greenBright },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: T.greenBright },
  helpLink: { alignItems: 'center', minHeight: 44, justifyContent: 'center' },
  linkText: { color: T.green, fontWeight: '800' },

  skip: { color: T.muted, fontSize: 14, fontWeight: '800' },
  avatarBig: { width: 84, height: 84, borderRadius: 42, backgroundColor: T.greenTint, alignItems: 'center', justifyContent: 'center', borderWidth: 6, borderColor: '#FFFFFF' },
  avatarBigText: { color: T.green, fontSize: 28, fontWeight: '800' },
  avatarVehicle: { position: 'absolute', right: -28, bottom: -6, width: 48, height: 42 },
  starsRow: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  starBtn: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  mood: { textAlign: 'center', fontSize: 15, fontWeight: '800', marginTop: -8 },
  tagWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tag: { minHeight: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1.5, borderColor: T.line, backgroundColor: '#FFFFFF', justifyContent: 'center' },
  tagOn: { borderColor: T.greenBright, backgroundColor: T.greenTint },
  tagText: { color: T.ink, fontSize: 13, fontWeight: '700' },
  tagTextOn: { color: '#0E6A32' },
  tipBtn: { flex: 1, height: 46, borderRadius: 12, borderWidth: 1.5, borderColor: T.line, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  tipBtnOn: { borderColor: T.ink, backgroundColor: T.ink },
  tipText: { color: T.ink, fontSize: 14, fontWeight: '800' },
  comment: { minHeight: 70, borderWidth: 1.5, borderColor: T.line, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, color: T.ink, backgroundColor: T.canvas, textAlignVertical: 'top' },
});
