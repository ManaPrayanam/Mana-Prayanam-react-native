import { MyLocationIcon } from '@/components/my-location-icon';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { reverseGeocode, type MapCoords } from '@/api/geocode';
import { useSession } from '@/auth/session';
import {
  clearRideDraft,
  getRideDestination,
  getRideDraft,
  setRideDestination,
  setRideDraft,
  subscribeRideDestination,
  type RideVehicle,
} from '@/location/ride-draft';
import { fullDropLabel, loadRecentDrops, SAMPLE_DROPS, saveRecentDrop, type RecentDrop } from '@/location/recent-drops';
import { peekLocation, warmLocation } from '@/location/warm-location';
import { color } from '@/theme/brand';
import { log } from '@/utils/log';

const MOVE_THRESHOLD_M = 25;
/** Content never gets wider than this — keeps tablets / foldables readable. */
const MAX_CONTENT_W = 560;
const PROMO_AUTO_MS = 4000;

/** Home palette (matches the Mana Prayanam mockup). */
const ui = {
  ink: '#16241B',
  muted: '#5E6B62',
  line: '#E5E2D6',
  canvas: '#F7F8F5',
  surface: '#FFFFFF',
  green: '#12803D', // CTA / text green — passes contrast with white
  greenBright: color.brand, // #159447 dots and accents
  greenTint: color.tint, // #E8F6EE
  gold: color.amber, // #D99A16
  goldTint: color.amberTint, // #FFF6E0
  goldInk: '#6B4600',
};

const PROMOS = [
  { id: 'bike', tag: 'BIKE DEAL', title: 'Short trips, flat fare', body: 'Ride now and skip the traffic.', vehicle: 'bike' },
  { id: 'auto', tag: 'EVENING AUTO', title: 'Extra room for family', body: 'Book an auto for the evening trip.', vehicle: 'auto' },
  { id: 'weekend', tag: 'WEEKEND', title: 'Rain or shine', body: 'Weekend rides, booked in seconds.', vehicle: 'bike' },
] as const;

function distanceMeters(a: MapCoords, b: MapCoords) {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function greeting(now = new Date()) {
  const h = now.getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

function initials(name?: string | null) {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/**
 * Layout numbers derived from the real window size, so the screen fits
 * small phones (320 pt), regular phones, big phones and tablets alike.
 */
function useHomeLayout() {
  const { width, fontScale } = useWindowDimensions();
  return useMemo(() => {
    const gutter = width < 360 ? 14 : 20;
    const contentW = Math.min(width, MAX_CONTENT_W) - gutter * 2;
    // 1.0 at a 390 pt wide phone, clamped so text never gets tiny or huge.
    const scale = Math.max(0.86, Math.min(contentW / 350, 1.12));
    const fs = (size: number) => Math.round(size * scale);
    const serviceGap = 12;
    const serviceW = (contentW - serviceGap) / 2;
    // Tall enough that the vehicle image sits below the name + meta text.
    const serviceH = Math.round(Math.max(132, Math.min(serviceW * 0.86, 172)) * Math.max(1, Math.min(fontScale, 1.3)));
    // Leave the banner taller when the user has large accessibility text.
    const promoH = Math.round(Math.max(108, Math.min(contentW * 0.33, 150)) * Math.max(1, Math.min(fontScale, 1.3)));
    return { width, gutter, contentW, fs, serviceGap, serviceH, promoH };
  }, [width, fontScale]);
}

export function RequestScreen() {
  const insets = useSafeAreaInsets();
  const layout = useHomeLayout();
  const { session } = useSession();
  const geocodeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const addressRequest = useRef(0);
  const lastGps = useRef<MapCoords | null>(null);

  const [locating, setLocating] = useState(true);
  const [pickup, setPickup] = useState('');
  const [destination, setDestination] = useState(() => getRideDestination());
  /** Pickup the rider picked on the map; empty = follow GPS. */
  const [pinnedPickup, setPinnedPickup] = useState(() => {
    const d = getRideDraft();
    return d.pickupPinned ? d.pickupLabel : '';
  });
  const [service, setService] = useState<RideVehicle | null>(null);
  const [geocoding, setGeocoding] = useState(false);
  const [locationHint, setLocationHint] = useState('');
  const [promoIndex, setPromoIndex] = useState(0);
  const promoScrollRef = useRef<{ scrollTo: (o: { x: number; animated?: boolean }) => void } | null>(null);
  const promoIndexRef = useRef(0);
  const promoStep = layout.contentW + 12;

  const syncFromDraft = useCallback(() => {
    const d = getRideDraft();
    setDestination(d.dropLabel);
    setPinnedPickup(d.pickupPinned ? d.pickupLabel : '');
  }, []);

  useEffect(() => subscribeRideDestination(syncFromDraft), [syncFromDraft]);

  /** Rider's own recent drops (saved with coordinates); popular places until they have some. */
  const [recents, setRecents] = useState<RecentDrop[]>([]);
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void loadRecentDrops().then((rows) => { if (alive) setRecents([...rows]); });
      return () => { alive = false; };
    }, []),
  );
  const hasOwnRecents = recents.length > 0;
  const recentList = (hasOwnRecents ? recents : SAMPLE_DROPS).slice(0, 3);

  useFocusEffect(
    useCallback(() => {
      syncFromDraft();
      // Never pre-select Auto/Bike — user picks each time.
      setService(null);
    }, [syncFromDraft]),
  );

  useEffect(() => {
    const tick = setInterval(() => {
      const next = (promoIndexRef.current + 1) % PROMOS.length;
      promoIndexRef.current = next;
      setPromoIndex(next);
      promoScrollRef.current?.scrollTo({ x: next * promoStep, animated: true });
    }, PROMO_AUTO_MS);
    return () => clearInterval(tick);
  }, [promoStep]);

  // Screen size changed (rotation, foldable, split view): re-align the banner.
  useEffect(() => {
    promoScrollRef.current?.scrollTo({ x: promoIndexRef.current * promoStep, animated: false });
  }, [promoStep]);

  const onPromoScrollEnd = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(e.nativeEvent.contentOffset.x / promoStep);
    const clamped = Math.max(0, Math.min(PROMOS.length - 1, next));
    promoIndexRef.current = clamped;
    setPromoIndex(clamped);
  }, [promoStep]);

  const lookupAddress = useCallback((next: MapCoords) => {
    if (geocodeTimer.current) clearTimeout(geocodeTimer.current);
    const request = ++addressRequest.current;
    setGeocoding(true);
    geocodeTimer.current = setTimeout(async () => {
      try {
        const address = await reverseGeocode(next);
        if (request !== addressRequest.current) return;
        setPickup(address);
        setLocationHint('');
      } catch {
        if (request !== addressRequest.current) return;
        setPickup(`${next.lat.toFixed(5)}, ${next.lng.toFixed(5)}`);
        setLocationHint('Address lookup failed — you can still request with coordinates.');
      } finally {
        if (request === addressRequest.current) setGeocoding(false);
      }
    }, 500);
  }, []);

  const applyGps = useCallback((next: MapCoords) => {
    lastGps.current = next;
    setLocating(false);
    setLocationHint('');
    lookupAddress(next);
  }, [lookupAddress]);

  const editPickup = useCallback(() => {
    router.push({ pathname: '/pick-on-map', params: { mode: 'pickup', from: 'home' } });
  }, []);

  const refreshLocation = useCallback(async () => {
    log('Home', 'refresh location pressed');
    // Go back to following GPS for pickup.
    setRideDraft({ pickupPinned: false, pickupLabel: '', pickup: null });
    setLocationHint('');
    setLocating(true);
    try {
      const { status } = await Location.getForegroundPermissionsAsync();
      const permission = status === 'granted'
        ? { status }
        : await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        setLocationHint('Location permission is required.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      applyGps({ lat: pos.coords.latitude, lng: pos.coords.longitude });
    } catch {
      setLocationHint('Could not read your current location.');
    } finally {
      setLocating(false);
    }
  }, [applyGps]);

  const openDropLocation = useCallback((vehicle?: RideVehicle, dropLabel?: string) => {
    if (vehicle) {
      setService(vehicle);
      setRideDraft({ vehicle });
    }
    const drop = dropLabel ?? destination;
    if (dropLabel) {
      setRideDestination(dropLabel);
      setDestination(dropLabel);
    }
    router.push({
      pathname: '/destination',
      params: { pickup: pinnedPickup || pickup || 'Current location', destination: drop },
    });
  }, [pinnedPickup, pickup, destination]);

  /** One tap on a saved place: straight to fares (its coordinates are known, no lookup). */
  const goToSaved = useCallback((drop: RecentDrop) => {
    const draft = getRideDraft();
    const pickupCoords = (draft.pickupPinned ? draft.pickup : null) ?? lastGps.current ?? peekLocation();
    if (!pickupCoords) {
      // No GPS yet: fall back to the drop screen, which can still book with the map.
      openDropLocation(undefined, drop.title);
      return;
    }
    setRideDraft({
      pickupLabel: pinnedPickup || pickup || 'Current location',
      pickup: pickupCoords,
      // Full address ("PVP Square Mall, MG Road, Labbipet, Vijayawada"), not just the name,
      // so the fare, search and ride screens all show exactly where the rider is going.
      dropLabel: fullDropLabel(drop),
      drop: drop.coords,
    });
    void saveRecentDrop(drop);
    router.push('/ride-quote');
  }, [openDropLocation, pinnedPickup, pickup]);

  useEffect(() => {
    let subscription: Location.LocationSubscription | null = null;
    let cancelled = false;

    (async () => {
      try {
        const known = peekLocation();
        if (known) applyGps(known);

        const warmed = await warmLocation();
        if (cancelled) return;
        if (!warmed) {
          setLocating(false);
          setLocationHint('Location permission is required.');
          return;
        }
        log('Home', 'boot GPS');
        applyGps(warmed);

        const { status } = await Location.getForegroundPermissionsAsync();
        if (cancelled || status !== 'granted') return;

        subscription = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.Balanced, distanceInterval: MOVE_THRESHOLD_M, timeInterval: 4000 },
          (update) => {
            if (cancelled) return;
            const next = { lat: update.coords.latitude, lng: update.coords.longitude };
            const prev = lastGps.current;
            if (prev && distanceMeters(prev, next) < MOVE_THRESHOLD_M) return;
            applyGps(next);
          },
        );
      } catch {
        if (!cancelled) {
          setLocating(false);
          setLocationHint('Could not read your current location.');
        }
      }
    })();

    return () => {
      cancelled = true;
      subscription?.remove();
      addressRequest.current += 1;
      if (geocodeTimer.current) clearTimeout(geocodeTimer.current);
    };
  }, [applyGps]);

  const { fs, gutter, contentW, serviceGap, serviceH, promoH } = layout;
  const pickupText = pinnedPickup
    || (geocoding && !pickup
      ? 'Finding address…'
      : pickup || (locating ? 'Getting your location…' : 'Tap to set pickup on the map'));
  const userInitials = initials(session?.user.name);
  const serviceImg = Math.round(serviceH * 0.56);

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={[
        styles.scroll,
        { paddingTop: insets.top + 12, paddingHorizontal: gutter },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <View style={[styles.column, { width: contentW }]}>
        {/* Header */}
        <View style={styles.header}>
          <Image
            source={require('@/assets/images/mana-logo.png')}
            resizeMode="contain"
            style={styles.logo}
            accessibilityLabel="Mana Prayanam"
          />
          <View style={styles.headerCopy}>
            <Text style={[styles.greet, { fontSize: fs(13) }]}>{greeting()}</Text>
            <Text style={[styles.headline, { fontSize: fs(19) }]} numberOfLines={1} accessibilityRole="header">
              Where are you going?
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open profile"
            onPress={() => router.push('/profile')}
            style={({ pressed }) => [styles.avatar, pressed && styles.dim]}
          >
            {userInitials ? (
              <Text style={styles.avatarText}>{userInitials}</Text>
            ) : (
              <Ionicons name="person-outline" size={20} color={ui.ink} />
            )}
          </Pressable>
        </View>

        {/* Pickup + Where to */}
        <View style={styles.tripCard}>
          <View style={styles.pickupRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Pickup: ${pickupText}. Edit pickup`}
              onPress={editPickup}
              style={({ pressed }) => [styles.pickupTap, pressed && styles.dim]}
            >
              <View style={styles.pickupDot} />
              <View style={styles.flexCopy}>
                <Text style={[styles.label, { fontSize: fs(12) }]}>
                  {pinnedPickup ? 'Pickup · on map' : 'Pickup · current location'}
                </Text>
                <Text style={[styles.pickupAddress, { fontSize: fs(15) }]} numberOfLines={1}>
                  {pickupText}
                </Text>
              </View>
              <Text style={[styles.editText, { fontSize: fs(13) }]}>Edit</Text>
            </Pressable>
            {!!pinnedPickup && <Pressable
              accessibilityRole="button"
              accessibilityLabel="Use my current location for pickup"
              hitSlop={6}
              onPress={() => { void refreshLocation(); }}
              style={({ pressed }) => [styles.locateBtn, pinnedPickup ? styles.locateBtnOn : null, pressed && styles.dim]}
            >
              <MyLocationIcon />
            </Pressable>}
          </View>
          {!!locationHint && <Text style={[styles.hint, { fontSize: fs(13) }]}>{locationHint}</Text>}

          <View style={styles.whereRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={destination ? `Destination ${destination}` : 'Where to?'}
              onPress={() => openDropLocation()}
              style={({ pressed }) => [styles.whereBtn, pressed && styles.dim]}
            >
              <Ionicons name="search" size={22} color={ui.green} />
              <Text
                style={[styles.whereText, { fontSize: fs(17) }, !!destination && styles.whereTextFilled]}
                numberOfLines={1}
              >
                {destination || 'Where to?'}
              </Text>
              {!destination ? (
                <View style={styles.nowChip}>
                  <Ionicons name="time-outline" size={14} color={ui.ink} />
                  <Text style={styles.nowText}>Now</Text>
                </View>
              ) : null}
            </Pressable>
            {/* Sibling, not nested: a button inside a button breaks on web. */}
            {destination ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear destination"
                hitSlop={6}
                onPress={() => {
                  clearRideDraft();
                  setDestination('');
                }}
                style={({ pressed }) => [styles.clearBtn, pressed && styles.dim]}
              >
                <Ionicons name="close-circle" size={22} color="#9AA0A6" />
              </Pressable>
            ) : null}
          </View>
        </View>

        {/* Service */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { fontSize: fs(17) }]} accessibilityRole="header">Service</Text>
          <View style={[styles.serviceRow, { gap: serviceGap }]}>
            {([
              { id: 'bike', name: 'Bike', meta: '1 seat · fastest', bg: ui.greenTint, metaColor: '#3E5246', img: require('@/assets/images/fleet/bike-3d.png') },
              { id: 'auto', name: 'Auto', meta: '3 seats · comfy', bg: ui.goldTint, metaColor: ui.goldInk, img: require('@/assets/images/fleet/auto-3d.png') },
            ] as const).map((s) => {
              const on = service === s.id;
              return (
                <Pressable
                  key={s.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${s.name}, ${s.meta}`}
                  accessibilityState={{ selected: on }}
                  onPress={() => openDropLocation(s.id)}
                  style={({ pressed }) => [
                    styles.serviceCard,
                    { height: serviceH, backgroundColor: s.bg },
                    on && styles.serviceCardOn,
                    pressed && styles.dim,
                  ]}
                >
                  <View style={styles.serviceCopy}>
                    <Text style={[styles.serviceName, { fontSize: fs(17) }]}>{s.name}</Text>
                    <Text style={[styles.serviceMeta, { fontSize: fs(12), color: s.metaColor }]}>{s.meta}</Text>
                  </View>
                  <Image
                    source={s.img}
                    resizeMode="contain"
                    accessible={false}
                    style={[styles.serviceImg, { width: serviceImg * 1.1, height: serviceImg }]}
                  />
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Offers carousel */}
        <View style={styles.promoWrap}>
          <ScrollView
            ref={promoScrollRef as never}
            horizontal
            showsHorizontalScrollIndicator={false}
            decelerationRate="fast"
            snapToInterval={promoStep}
            snapToAlignment="start"
            disableIntervalMomentum
            onMomentumScrollEnd={onPromoScrollEnd}
            contentContainerStyle={styles.promoTrack}
          >
            {PROMOS.map((p) => (
              <Pressable
                key={p.id}
                accessibilityRole="button"
                accessibilityLabel={`${p.title}. ${p.body}`}
                onPress={() => openDropLocation(p.vehicle)}
                style={({ pressed }) => [styles.promo, { width: contentW, minHeight: promoH }, pressed && styles.dim]}
              >
                <View style={styles.promoBlobBig} />
                <View style={styles.promoBlobGold} />
                <View style={styles.promoTag}>
                  <Text style={styles.promoTagText}>{p.tag}</Text>
                </View>
                <Text style={[styles.promoTitle, { fontSize: fs(19) }]}>{p.title}</Text>
                <Text style={[styles.promoBody, { fontSize: fs(13) }]}>{p.body}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <View style={styles.promoDots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {PROMOS.map((p, i) => (
              <View key={p.id} style={[styles.promoDot, i === promoIndex && styles.promoDotOn]} />
            ))}
          </View>
        </View>

        {/* Previously used */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { fontSize: fs(17) }]} accessibilityRole="header">
            {hasOwnRecents ? 'Previously used' : 'Popular places'}
          </Text>
          <View>
            {recentList.map((ride, index) => (
              <Pressable
                key={`${ride.title}-${index}`}
                accessibilityRole="button"
                accessibilityLabel={`Go to ${ride.title}`}
                onPress={() => goToSaved(ride)}
                style={({ pressed }) => [
                  styles.pastRow,
                  index < recentList.length - 1 && styles.pastDivider,
                  pressed && styles.dim,
                ]}
              >
                <View style={styles.pastIcon}>
                  <Ionicons name="time-outline" size={18} color={ui.ink} />
                </View>
                <View style={styles.flexCopy}>
                  <Text style={[styles.pastTitle, { fontSize: fs(15) }]} numberOfLines={1}>{ride.title}</Text>
                  <Text style={[styles.pastAddress, { fontSize: fs(13) }]} numberOfLines={1}>{ride.address}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={ui.muted} />
              </Pressable>
            ))}
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

const shadow = {
  shadowColor: '#16241B',
  shadowOpacity: 0.08,
  shadowRadius: 14,
  shadowOffset: { width: 0, height: 6 },
  elevation: 3,
};

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: ui.canvas },
  scroll: { alignItems: 'center', paddingBottom: 28 },
  column: { gap: 20 },
  dim: { opacity: 0.75 },
  flexCopy: { flex: 1, minWidth: 0, gap: 1 },

  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logo: { width: 46, height: 46, borderRadius: 14, backgroundColor: ui.surface, ...shadow },
  headerCopy: { flex: 1, minWidth: 0 },
  greet: { color: ui.muted, fontWeight: '500' },
  headline: { color: ui.ink, fontWeight: '800', letterSpacing: -0.2 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: ui.line,
    backgroundColor: ui.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: ui.green, fontSize: 15, fontWeight: '800' },

  tripCard: { backgroundColor: ui.surface, borderRadius: 22, padding: 8, ...shadow },
  pickupRow: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 10, paddingRight: 2, paddingTop: 4, paddingBottom: 6 },
  pickupTap: { flex: 1, minWidth: 0, minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12 },
  editText: { color: ui.green, fontWeight: '800', paddingHorizontal: 4 },
  locateBtnOn: { backgroundColor: ui.greenTint },
  pickupDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: ui.greenBright,
    borderWidth: 3,
    borderColor: ui.greenTint,
  },
  label: { color: ui.muted, fontWeight: '700' },
  pickupAddress: { color: ui.ink, fontWeight: '700' },
  locateBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  hint: { color: ui.goldInk, paddingHorizontal: 10, paddingBottom: 8 },
  whereRow: { flexDirection: 'row', alignItems: 'center', borderRadius: 16, backgroundColor: ui.canvas },
  whereBtn: {
    flex: 1,
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
  },
  clearBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: 4 },
  whereText: { flex: 1, color: ui.ink, fontWeight: '700' },
  whereTextFilled: { fontWeight: '700' },
  nowChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 99,
    backgroundColor: ui.surface,
    borderWidth: 1,
    borderColor: ui.line,
  },
  nowText: { color: ui.ink, fontSize: 12, fontWeight: '700' },

  section: { gap: 12 },
  sectionTitle: { color: ui.ink, fontWeight: '800' },
  serviceRow: { flexDirection: 'row' },
  serviceCard: {
    flex: 1,
    borderRadius: 20,
    padding: 14,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  serviceCardOn: { borderColor: ui.greenBright },
  serviceName: { color: ui.ink, fontWeight: '800' },
  serviceMeta: { fontWeight: '600', marginTop: 2 },
  serviceCopy: { zIndex: 1 },
  serviceImg: { position: 'absolute', right: -4, bottom: -2 },

  promoWrap: { gap: 10 },
  promoTrack: { gap: 12 },
  promo: {
    borderRadius: 20,
    backgroundColor: ui.green,
    paddingHorizontal: 18,
    paddingVertical: 16,
    justifyContent: 'center',
    gap: 4,
    overflow: 'hidden',
  },
  promoBlobBig: {
    position: 'absolute',
    right: -40,
    top: -60,
    width: 160,
    height: 160,
    borderRadius: 80,
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  promoBlobGold: {
    position: 'absolute',
    right: -20,
    bottom: -40,
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: 'rgba(217,154,22,0.35)',
  },
  promoTag: { alignSelf: 'flex-start', backgroundColor: ui.gold, borderRadius: 99, paddingHorizontal: 9, paddingVertical: 3 },
  promoTagText: { color: ui.ink, fontSize: 11, fontWeight: '800', letterSpacing: 0.4 },
  promoTitle: { color: '#FFFFFF', fontWeight: '800', letterSpacing: -0.2 },
  promoBody: { color: '#DDF2E5', fontWeight: '500' },
  promoDots: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  promoDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#D0D5D2' },
  promoDotOn: { width: 16, backgroundColor: ui.greenBright },

  pastRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, minHeight: 60 },
  pastDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: ui.line },
  pastIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: ui.surface,
    borderWidth: 1,
    borderColor: ui.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pastTitle: { color: ui.ink, fontWeight: '700' },
  pastAddress: { color: ui.muted },
});
