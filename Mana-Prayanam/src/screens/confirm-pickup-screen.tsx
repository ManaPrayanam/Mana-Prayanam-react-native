import { Ionicons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError, errorMessage } from '@/api/client';
import { reverseGeocode, searchPlaces, type MapCoords, type PlaceHit } from '@/api/geocode';
import { requestRide } from '@/api/rides';
import { useSession } from '@/auth/session';
import { LocationMap, type LocationMapHandle } from '@/components/location-map';
import { rememberBookedRide } from '@/location/booked-ride';
import { openStreetView } from '@/location/street-view';
import { clearPendingBooking, getPendingBooking } from '@/location/pending-booking';
import { setRideDraft } from '@/location/ride-draft';
import { LiveRideScreen } from '@/screens/live-ride-screen';
import { color } from '@/theme/brand';

/** The fare was quoted for the original pickup, so the pin may move only this far. */
const MAX_MOVE_M = 400;
/** Where the pin's dot sits (fraction of map height from the top); the map reports this point. */
const PIN_Y = 0.38;
/** Label (≈40) + stem (30) + half the dot (13): offset from the pin's top to the dot's centre. */
const PIN_DOT_OFFSET = 83;

const T = {
  ink: '#16241B',
  muted: '#5E6B62',
  line: '#E5E2D6',
  green: '#12803D',
  greenBright: color.brand,
  greenTint: color.tint,
  warn: '#6B4600',
  warnTint: color.amberTint,
};

/** Labels that aren't a real address: "Current location", raw "16.51234, 80.62001", or empty. */
function isPlaceholderLabel(label: string | undefined | null) {
  const t = (label ?? '').trim();
  return !t || /^current location$/i.test(t) || /^pickup$/i.test(t) || /^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(t);
}

function metresBetween(a: MapCoords, b: MapCoords) {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

export function ConfirmPickupScreen() {
  const insets = useSafeAreaInsets();
  const { authenticated } = useSession();
  const [booking] = useState(() => getPendingBooking());
  const mapRef = useRef<LocationMapHandle>(null);
  const geocodeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const geocodeReq = useRef(0);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [center, setCenter] = useState<MapCoords | null>(booking?.pickup ?? null);
  const needsAddress = !!booking && isPlaceholderLabel(booking.pickupLabel);
  const [address, setAddress] = useState(needsAddress ? '' : (booking?.pickupLabel ?? ''));
  // Home may not have finished looking up the GPS address (e.g. right after an app reload),
  // so the pickup arrives as "Current location" / raw numbers: look the real address up here.
  const [geocoding, setGeocoding] = useState(needsAddress);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<PlaceHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** Once booked, this same screen becomes the live ride (searching → driver → trip …). */
  const [bookedId, setBookedId] = useState<string | null>(null);

  // After booking, Back leaves the ride screen for Home (not back to the fare screen).
  useEffect(() => {
    if (!bookedId) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      router.replace('/(tabs)');
      return true;
    });
    return () => sub.remove();
  }, [bookedId]);

  useEffect(() => {
    if (!needsAddress || !booking) return;
    const req = ++geocodeReq.current;
    const fallback = booking.pickupLabel?.trim() || 'Current location';
    const attempt = (n: number): Promise<string> =>
      reverseGeocode(booking.pickup).catch((err) => {
        if (n > 0) return new Promise<string>((r) => setTimeout(r, 1200)).then(() => attempt(n - 1));
        throw err;
      });
    void attempt(1)
      .then((label) => { if (req === geocodeReq.current) setAddress(label); })
      .catch(() => { if (req === geocodeReq.current) setAddress(fallback); })
      .finally(() => { if (req === geocodeReq.current) setGeocoding(false); });
    // Once, for the pickup this screen opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => {
    if (geocodeTimer.current) clearTimeout(geocodeTimer.current);
    if (searchTimer.current) clearTimeout(searchTimer.current);
  }, []);

  const lookupAddress = useCallback((coords: MapCoords) => {
    if (geocodeTimer.current) clearTimeout(geocodeTimer.current);
    geocodeTimer.current = setTimeout(() => {
      const req = ++geocodeReq.current;
      setGeocoding(true);
      void reverseGeocode(coords)
        .then((label) => { if (req === geocodeReq.current) setAddress(label); })
        .catch(() => { if (req === geocodeReq.current) setAddress(`${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`); })
        .finally(() => { if (req === geocodeReq.current) setGeocoding(false); });
    }, 450);
  }, []);

  // The map reports only the rider's own drags (never our goTo jumps), so EVERY report is a
  // new spot: capture it and look up its address. (Skipping the first one lost the first drag.)
  const onCenterChange = useCallback((coords: MapCoords) => {
    setCenter(coords);
    setError('');
    setGeocoding(true);
    lookupAddress(coords);
  }, [lookupAddress]);

  // While the map is being dragged the old address is stale: don't let Confirm use it.
  const onMoveStart = useCallback(() => {
    geocodeReq.current += 1;
    if (geocodeTimer.current) clearTimeout(geocodeTimer.current);
    setGeocoding(true);
  }, []);

  const onSearchChange = useCallback((text: string) => {
    setQuery(text);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    if (text.trim().length < 2) {
      setHits([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    searchTimer.current = setTimeout(() => {
      void searchPlaces(text, center ?? booking?.pickup ?? undefined)
        .then(setHits)
        .catch(() => setHits([]))
        .finally(() => setSearching(false));
    }, 400);
  }, [center, booking]);

  function pickHit(hit: PlaceHit) {
    Keyboard.dismiss();
    setSearchOpen(false);
    setQuery('');
    setHits([]);
    setAddress(hit.label);
    setCenter(hit.coords);
    geocodeReq.current += 1; // drop any lookup still running for the old spot
    if (geocodeTimer.current) clearTimeout(geocodeTimer.current);
    setGeocoding(false);
    mapRef.current?.goTo(hit.coords, 18);
  }

  const movedM = booking && center ? metresBetween(booking.pickup, center) : 0;
  const tooFar = movedM > MAX_MOVE_M;

  async function confirm() {
    if (!booking || !center || busy || geocoding || tooFar) return;
    setBusy(true);
    setError('');
    const pickupLabel = address.trim() || booking.pickupLabel || 'Current location';
    try {
      const ride = await authenticated((token) => requestRide(
        token,
        pickupLabel,
        booking.dropLabel || 'Drop',
        booking.vehicle,
        booking.quoteId
          ? {
            quoteId: booking.quoteId,
            couponCode: booking.couponCode,
            paymentMethod: booking.paymentMethod,
            pickupCoords: center,
            dropCoords: booking.drop,
          }
          : undefined,
      ));
      setRideDraft({ pickupLabel, pickup: center, vehicle: booking.vehicle });
      clearPendingBooking();
      rememberBookedRide(ride);
      Keyboard.dismiss();
      // Stay on this screen: it turns into "Finding your …" and follows the ride from here.
      setBookedId(ride.id);
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError && err.status === 410) setError('This fare has expired. Go back to get a fresh fare.');
      else if (err instanceof ApiError && err.status === 422) setError(`${errorMessage(err)} Go back to remove the coupon.`);
      else setError(errorMessage(err));
    }
  }

  function goBack() {
    Keyboard.dismiss();
    if (router.canGoBack()) router.back();
    else router.replace('/ride-quote');
  }

  if (bookedId) {
    return (
      <>
        <Stack.Screen options={{ gestureEnabled: false }} />
        <LiveRideScreen rideId={bookedId} />
      </>
    );
  }

  if (!booking) {
    return (
      <View style={[styles.empty, { paddingTop: insets.top + 24 }]}>
        <Text style={styles.sub}>Nothing to confirm. Choose your ride first.</Text>
        <Pressable accessibilityRole="button" onPress={() => router.replace('/(tabs)')} style={styles.primary}>
          <Text style={styles.primaryText}>Back to home</Text>
        </Pressable>
      </View>
    );
  }


  return (
    <View style={styles.root}>
      <View style={StyleSheet.absoluteFill}>
        <LocationMap
          ref={mapRef}
          initial={booking.pickup}
          onCenterChange={onCenterChange}
          onMoveStart={onMoveStart}
          onReady={() => {
            // Report the point under the pin's dot, and centre the pickup there.
            mapRef.current?.setSheetCover(1 - 2 * PIN_Y, PIN_Y);
            mapRef.current?.goTo(booking.pickup, 18);
          }}
        />
        {/* Fixed pin in the middle of the map; the map moves under it. */}
        <View pointerEvents="none" style={styles.pinWrap}>
          <View style={styles.pinLabel}>
            <Text style={styles.pinLabelText}>{tooFar ? 'Too far from your pickup' : 'Pickup here'}</Text>
          </View>
          <View style={styles.pinStem} />
          <View style={[styles.pinDot, tooFar && { backgroundColor: T.warn }]}>
            <View style={styles.pinDotInner} />
          </View>
        </View>
      </View>

      <View style={[styles.topBar, { top: insets.top + 8 }]} pointerEvents="box-none">
        <Pressable accessibilityRole="button" accessibilityLabel="Back to fares" onPress={goBack} style={({ pressed }) => [styles.roundBtn, pressed && styles.dim]}>
          <Ionicons name="arrow-back" size={22} color={T.ink} />
        </Pressable>
        {searchOpen ? (
          <View style={styles.searchBox}>
            <Ionicons name="search" size={18} color={T.muted} />
            <TextInput
              autoFocus
              value={query}
              onChangeText={onSearchChange}
              placeholder="Search pickup spot"
              placeholderTextColor="#8A938C"
              style={styles.searchInput}
              returnKeyType="search"
              accessibilityLabel="Search pickup spot"
            />
            {searching ? <ActivityIndicator size="small" color={T.green} /> : null}
          </View>
        ) : (
          <>
            <View style={styles.flex} />
            {center ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="See this pickup spot in street view"
                onPress={() => { void openStreetView(center); }}
                style={({ pressed }) => [styles.streetBtn, pressed && styles.dim]}
              >
                <Ionicons name="walk-outline" size={18} color={T.green} />
                <Text style={styles.streetText}>Street view</Text>
              </Pressable>
            ) : null}
          </>
        )}
      </View>

      {searchOpen && hits.length > 0 ? (
        <View style={[styles.hitsPanel, { top: insets.top + 66 }]}>
          <FlatList
            keyboardShouldPersistTaps="handled"
            data={hits}
            keyExtractor={(item) => `${item.coords.lat},${item.coords.lng},${item.label}`}
            renderItem={({ item }) => (
              <Pressable accessibilityRole="button" onPress={() => pickHit(item)} style={({ pressed }) => [styles.hitRow, pressed && styles.dim]}>
                <Ionicons name="location-outline" size={18} color={T.green} />
                <Text style={styles.hitText} numberOfLines={2}>{item.label}</Text>
              </Pressable>
            )}
          />
        </View>
      ) : null}

      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 6 }]}>
        <View style={styles.inner}>
          <Text style={styles.title} accessibilityRole="header">Confirm the pickup spot</Text>
          <View style={styles.titleRule} />
          <View style={styles.addressRow}>
            <View style={styles.addrDot} />
            <View style={styles.flex}>
              <Text style={styles.address} numberOfLines={2}>{geocoding ? 'Finding address…' : address}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Search for a pickup spot"
              onPress={() => setSearchOpen((v) => !v)}
              style={({ pressed }) => [styles.searchBtn, pressed && styles.dim]}
            >
              <Text style={styles.searchBtnText}>{searchOpen ? 'Close' : 'Search'}</Text>
            </Pressable>
          </View>
          {tooFar ? (
            <Text style={styles.warn}>
              That&apos;s {Math.round(movedM)} m from the pickup your fare was for. Move the pin closer, or go back and change the pickup.
            </Text>
          ) : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: busy || geocoding || tooFar }}
            disabled={busy || geocoding || tooFar}
            onPress={() => { void confirm(); }}
            style={({ pressed }) => [styles.primary, (busy || geocoding || tooFar) && styles.disabled, pressed && styles.dim]}
          >
            {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryText}>Confirm pickup</Text>}
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const shadow = {
  shadowColor: T.ink,
  shadowOpacity: 0.14,
  shadowRadius: 14,
  shadowOffset: { width: 0, height: 6 },
  elevation: 6,
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#E8EEE9' },
  empty: { flex: 1, alignItems: 'center', gap: 16, padding: 24, backgroundColor: '#F7F8F5' },
  flex: { flex: 1, minWidth: 0 },
  dim: { opacity: 0.8 },
  disabled: { opacity: 0.45 },

  // Pin sits a bit above the middle so it stays clear of the bottom sheet.
  // top = PIN_Y as a percentage (keep the two in step).
  pinWrap: { position: 'absolute', left: 0, right: 0, top: '38%', marginTop: -PIN_DOT_OFFSET, alignItems: 'center' },
  pinLabel: { backgroundColor: T.green, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 22, ...shadow, shadowColor: T.green },
  pinLabelText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  pinStem: { width: 3, height: 30, backgroundColor: T.green },
  pinDot: { width: 26, height: 26, borderRadius: 13, backgroundColor: T.green, borderWidth: 4, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', ...shadow },
  pinDotInner: { width: 7, height: 7, borderRadius: 2, backgroundColor: '#FFFFFF' },

  topBar: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  streetBtn: { height: 48, paddingHorizontal: 16, borderRadius: 24, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', gap: 8, ...shadow },
  streetText: { color: T.green, fontSize: 14, fontWeight: '800' },
  roundBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', ...shadow },
  searchBox: { flex: 1, minHeight: 48, borderRadius: 24, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, ...shadow },
  searchInput: { flex: 1, minWidth: 0, fontSize: 15, fontWeight: '600', color: T.ink, paddingVertical: 10 },
  hitsPanel: { position: 'absolute', left: 16, right: 16, maxHeight: 280, backgroundColor: '#FFFFFF', borderRadius: 16, overflow: 'hidden', ...shadow },
  hitRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: T.line },
  hitText: { flex: 1, color: T.ink, fontSize: 14, fontWeight: '600' },

  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#FFFFFF', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 18, ...shadow, shadowOffset: { width: 0, height: -6 } },
  inner: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20, gap: 14 },
  title: { color: T.ink, fontSize: 21, fontWeight: '800', textAlign: 'center', letterSpacing: -0.2 },
  titleRule: { alignSelf: 'center', width: '60%', height: 2, borderRadius: 1, backgroundColor: T.greenBright, opacity: 0.6 },
  addressRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  addrDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: T.greenBright, borderWidth: 3, borderColor: T.greenTint },
  address: { color: T.ink, fontSize: 16, fontWeight: '700' },
  sub: { color: T.muted, fontSize: 13, fontWeight: '600', marginTop: 2 },
  searchBtn: { minHeight: 44, paddingHorizontal: 18, borderRadius: 22, backgroundColor: '#F1F3F1', alignItems: 'center', justifyContent: 'center' },
  searchBtnText: { color: T.ink, fontSize: 15, fontWeight: '700' },
  hint: { color: T.muted, fontSize: 12, fontWeight: '600' },
  warn: { color: T.warn, backgroundColor: T.warnTint, fontSize: 13, fontWeight: '600', padding: 10, borderRadius: 10, overflow: 'hidden' },
  error: { color: '#9F3030', fontSize: 13, fontWeight: '600' },
  primary: { minHeight: 56, borderRadius: 16, backgroundColor: T.green, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, ...shadow, shadowColor: T.green },
  primaryText: { color: '#FFFFFF', fontSize: 17, fontWeight: '800' },
});
