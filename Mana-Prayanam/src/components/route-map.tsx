import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type Ref,
} from 'react';
import { StyleSheet, Text, View } from 'react-native';
import NativeWebView from 'react-native-webview';
import type { MapCoords } from '@/api/geocode';
import type { NearbyVehicle } from '@/api/rides';
import {
  AUTO_MARKER_DATA_URI,
  AUTO_MARKER_SIZE,
  BIKE_MARKER_DATA_URI,
  BIKE_MARKER_SIZE,
} from '@/components/vehicle-marker-data';

type MapWebViewHandle = { injectJavaScript: (script: string) => void };
const WebView = NativeWebView as unknown as ComponentType<{
  ref?: Ref<MapWebViewHandle>;
  source: { html: string };
  originWhitelist: string[];
  onShouldStartLoadWithRequest: (request: { url: string }) => boolean;
  applicationNameForUserAgent: string;
  scrollEnabled: boolean;
  onError: () => void;
  onMessage: (event: { nativeEvent: { data: string } }) => void;
}>;

export type RouteMapHandle = {
  goToPickup: () => void;
  resetNorth: () => void;
  fitRoute: () => void;
  startSearchRadar: () => void;
  stopSearchRadar: () => void;
  showApproachingDriver: (
    coords: MapCoords,
    etaMin?: number,
    distKm?: number,
    vehicleKind?: 'bike' | 'auto',
  ) => void;
  frameApproachingDriver: () => void;
  hideTripRoute: () => void;
};

type Props = {
  pickup: MapCoords;
  drop: MapCoords;
  route: [number, number][];
  nearby: NearbyVehicle[];
  vehicle: 'bike' | 'auto';
  pickupLabel: string;
  dropLabel: string;
  bottomPadRatio?: number;
  onPickupCenteredChange?: (centered: boolean) => void;
  onEditPickup?: () => void;
  onEditDrop?: () => void;
  onApproachEta?: (mins: number | null) => void;
  /** Minutes for the nearest free bike / auto to reach the pickup (from the map's fleet). */
  onFleetEta?: (eta: { bike: number | null; auto: number | null }) => void;
  /** Called once the map has loaded (camera and radar calls work from then on). */
  onReady?: () => void;
};

function makeHtml(
  pickup: MapCoords,
  drop: MapCoords,
  route: [number, number][],
  nearby: NearbyVehicle[],
  bikeIcon: string,
  autoIcon: string,
  initialVehicle: 'bike' | 'auto',
  pickupLabel: string,
  dropLabel: string,
  bottomPadRatio: number,
) {
  const line = route.length >= 2
    ? route
    : ([[pickup.lng, pickup.lat], [drop.lng, drop.lat]] as [number, number][]);

  return `<!doctype html>
<html><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/maplibre-gl@5.6.2/dist/maplibre-gl.css">
<script src="https://unpkg.com/maplibre-gl@5.6.2/dist/maplibre-gl.js"></script>
<style>
html,body,#map{margin:0;width:100%;height:100%;background:#e8eee9}
.pin{
  width:28px;height:40px;
  filter:drop-shadow(0 2px 3px rgba(0,0,0,.35));
}
.pin svg{display:block;width:28px;height:40px}
.pickup-dot{
  width:22px;height:22px;border-radius:50%;
  background:#159447;border:3px solid #fff;
  box-shadow:0 1px 5px rgba(0,0,0,.35);
}
.pickup-dot:after{
  content:'';position:absolute;left:50%;top:50%;
  width:7px;height:7px;margin:-3.5px 0 0 -3.5px;
  border-radius:50%;background:#111;
}
.tag{
  display:flex;align-items:center;gap:6px;
  background:#fff;border-radius:16px;padding:7px 10px 7px 12px;
  font:600 12px -apple-system,BlinkMacSystemFont,sans-serif;color:#111827;
  box-shadow:0 2px 8px rgba(0,0,0,.18);max-width:168px;cursor:pointer;
  -webkit-tap-highlight-color:transparent;
}
.tag span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:120px}
.no-edit .tag .edit{display:none}
.no-edit .tag{cursor:default;padding-right:12px}
.tag .edit{
  width:18px;height:18px;border-radius:9px;background:#F3F4F6;
  display:flex;align-items:center;justify-content:center;flex-shrink:0;
}
.tag .edit svg{width:11px;height:11px}
.fleet-wrap{width:52px;height:52px;display:flex;align-items:center;justify-content:center;background:transparent;transition:opacity .7s ease}
.fleet{object-fit:contain;background:transparent;border:0;border-radius:0;transform-origin:50% 50%;transition:transform .45s ease;filter:drop-shadow(0 2px 2px rgba(0,0,0,.35))}
.eta-bubble{
  background:#fff;color:#16241B;border-radius:10px;padding:6px 10px;
  font:800 14px -apple-system,BlinkMacSystemFont,sans-serif;white-space:nowrap;
  box-shadow:0 3px 10px rgba(0,0,0,.2);pointer-events:none;
}
.driver-wrap{
  width:56px;height:56px;display:flex;align-items:center;justify-content:center;
  background:transparent;
}
.driver-wrap img{
  object-fit:contain;display:block;transform-origin:50% 50%;
  transition:transform .45s ease;filter:drop-shadow(0 2px 2px rgba(0,0,0,.35));
}
/* No 'position' on marker roots: MapLibre makes them absolute; overriding it shifts markers. */
.radar-wrap{width:160px;height:160px;pointer-events:none}
.radar-ring{
  position:absolute;left:50%;top:50%;width:100%;height:100%;box-sizing:border-box;
  border:2.5px solid rgba(21,148,71,.85);border-radius:50%;
  transform:translate(-50%,-50%) scale(0.15);opacity:0.75;
  animation:radarPulse 2.1s ease-out infinite;
}
.radar-ring.r2{animation-delay:.7s}
.radar-ring.r3{animation-delay:1.4s}
@keyframes radarPulse{
  0%{transform:translate(-50%,-50%) scale(0.15);opacity:.75}
  100%{transform:translate(-50%,-50%) scale(1);opacity:0}
}
.dist-pill{
  background:#fff;color:#16241B;border-radius:8px;padding:8px 12px;
  font:600 15px -apple-system,BlinkMacSystemFont,sans-serif;
  box-shadow:0 2px 10px rgba(0,0,0,.22);white-space:nowrap;
}
.eta-pill{
  background:#159447;color:#fff;border-radius:16px;padding:7px 12px;
  font:700 12px -apple-system,BlinkMacSystemFont,sans-serif;
  box-shadow:0 2px 8px rgba(0,0,0,.2);white-space:nowrap;
}
</style>
</head><body><div id="map"></div>
<script>
const post = (payload) => window.ReactNativeWebView.postMessage(JSON.stringify(payload));
/** Map problems are sent to the app, which prints them in the dev terminal (not shown to riders). */
const mapLog = (text) => { try { post({ type: 'log', text: String(text).slice(0, 300) }); } catch (_) {} };
window.addEventListener('error', (e) => mapLog('error: ' + (e && e.message)));
const warn0 = console.warn.bind(console);
console.warn = function() { mapLog('warn: ' + Array.prototype.join.call(arguments, ' ')); warn0.apply(console, arguments); };
const pickup = ${JSON.stringify([pickup.lng, pickup.lat])};
const drop = ${JSON.stringify([drop.lng, drop.lat])};
const route = ${JSON.stringify(line)};
const nearby = ${JSON.stringify(nearby)};
const icons = { bike: ${JSON.stringify(bikeIcon)}, auto: ${JSON.stringify(autoIcon)} };
const iconSize = ${JSON.stringify({ bike: BIKE_MARKER_SIZE, auto: AUTO_MARKER_SIZE })};
/**
 * Top-down vehicles (drawn pointing north) are turned to the road's compass bearing, like
 * Uber / Rapido. The angle is unwrapped so a turn from 350° to 10° goes the short way
 * (the CSS transition then animates the turn smoothly at corners).
 */
function setHeading(img, bearing) {
  if (typeof bearing !== 'number' || !isFinite(bearing)) return;
  let target = bearing - (window.__map ? window.__map.getBearing() : 0);
  if (typeof img.__rot === 'number') {
    const diff = ((target - img.__rot) % 360 + 540) % 360 - 180;
    if (Math.abs(diff) < 2) return;
    target = img.__rot + diff;
  }
  img.__rot = target;
  img.__bearing = bearing;
  img.style.transform = 'rotate(' + target.toFixed(1) + 'deg)';
}
let currentVehicle = ${JSON.stringify(initialVehicle)};
const pickupLabel = ${JSON.stringify(pickupLabel)};
const dropLabel = ${JSON.stringify(dropLabel)};
const bottomPad = ${JSON.stringify(bottomPadRatio)};
const fleetImgs = [];

function shortLabel(text) {
  const t = String(text || '');
  return t.length > 18 ? t.slice(0, 17) + '…' : t;
}

function pinEl(color) {
  const el = document.createElement('div');
  el.className = 'pin';
  el.innerHTML = '<svg viewBox="0 0 28 40" xmlns="http://www.w3.org/2000/svg"><path d="M14 0C6.268 0 0 6.268 0 14c0 10.5 14 26 14 26s14-15.5 14-26C28 6.268 21.732 0 14 0z" fill="'+color+'"/><circle cx="14" cy="14" r="5.5" fill="#fff"/></svg>';
  return el;
}

function tagEl(text, kind) {
  const el = document.createElement('div');
  el.className = 'tag';
  el.innerHTML = '<span></span><div class="edit"><svg viewBox="0 0 24 24" fill="none" stroke="#6B7280" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg></div>';
  el.querySelector('span').textContent = shortLabel(text);
  el.addEventListener('click', function(e) {
    e.stopPropagation();
    post({ type: kind === 'pickup' ? 'editPickup' : 'editDrop' });
  });
  return el;
}

try {
  const map = new maplibregl.Map({
    container:'map',
    center: pickup,
    zoom: 14,
    maxZoom: 18,
    dragRotate: true,
    pitchWithRotate: false,
    style: { version: 8, sources: { streets: { type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256, maxzoom: 19, attribution: '© OpenStreetMap' } },
      // Light grey street map (like ride apps) so vehicles and the route stand out.
      layers: [{ id: 'streets', type: 'raster', source: 'streets',
        paint: { 'raster-saturation': -0.9, 'raster-brightness-min': 0.12, 'raster-contrast': -0.08 } }] }
  });
  // Exposed so RN can force camera/markers even if page JS is stale
  window.__map = map;

  // Redraw whenever the map's size changes (e.g. it opened while the keyboard was
  // still closing). Without this the tiles stay cut off at the old, smaller height.
  let lastH = 0;
  const fitMap = () => {
    try {
      const h = map.getContainer().clientHeight;
      map.resize();
      // It grew a lot (keyboard went away): redo the last framing for the new size.
      if (lastH && h > lastH * 1.25 && window.__reframe) window.__reframe();
      lastH = h;
    } catch (_) {}
  };
  map.once('load', () => { lastH = map.getContainer().clientHeight; });
  try { new ResizeObserver(fitMap).observe(map.getContainer()); } catch (_) {}
  window.addEventListener('resize', fitMap);
  [250, 700, 1500].forEach((t) => setTimeout(fitMap, t));
  window.__fitMap = fitMap;
  window.__pickup = pickup;

  /**
   * Road-snapped nearby fleet. Marker art is top-down and points UP (north),
   * so it is rotated to the road's compass bearing (0 = north, 90 = east).
   */
  function fleetFromNearby(list) {
    if (!list || !list.length) return [];
    return list.map((v, i) => {
      let bearing = typeof v.bearing === 'number' ? v.bearing : (i * 45);
      bearing = ((bearing % 360) + 360) % 360;
      const angle = bearing; // compass bearing → marker rotation
      const kind = v.kind === 'auto' ? 'auto' : 'bike';
      const path = Array.isArray(v.path) && v.path.length >= 2 ? v.path : null;
      return { lng: v.lng, lat: v.lat, angle, kind, path };
    });
  }

  /** Zoom tight around pickup + nearby fleet. */
  function fitPickupArea(fleetPts) {
    const bounds = new maplibregl.LngLatBounds(pickup, pickup);
    (fleetPts || []).forEach((p) => bounds.extend([p.lng, p.lat]));
    const pad = 0.0005;
    bounds.extend([pickup[0] - pad, pickup[1] - pad]);
    bounds.extend([pickup[0] + pad, pickup[1] + pad]);
    map.fitBounds(bounds, {
      padding: visiblePad(),
      maxZoom: 17.4,
      duration: 450,
    });
  }

  /** Zoom out so the full pickup → drop trip is visible above the sheet. */
  function fitFullTrip() {
    window.__reframe = fitFullTrip;
    const bounds = new maplibregl.LngLatBounds(pickup, pickup);
    bounds.extend(drop);
    (route || []).forEach(function(c) {
      if (c && c.length >= 2) bounds.extend(c);
    });
    try {
      map.stop();
      map.fitBounds(bounds, {
        padding: visiblePad(),
        maxZoom: 14.2,
        duration: 0,
      });
      setTimeout(function() {
        try {
          map.fitBounds(bounds, {
            padding: visiblePad(),
            maxZoom: 14.2,
            duration: 500,
          });
        } catch (_) {}
      }, 250);
    } catch (_) {
      const mid = [(pickup[0] + drop[0]) / 2, (pickup[1] + drop[1]) / 2];
      map.jumpTo({ center: mid, zoom: 12.5 });
    }
  }

  function visiblePad() {
    const h = map.getContainer().clientHeight || 700;
    return {
      top: 72,
      left: 40,
      right: 40,
      // Keep route in the visible map ABOVE the quote sheet
      bottom: Math.min(Math.round(h * Math.max(bottomPad, 0.55)) + 28, h - 180),
    };
  }

  let pickupCentered = null;
  function reportPickupCentered() {
    const centered = map.getCenter().distanceTo(pickup) < 25;
    if (centered !== pickupCentered) {
      pickupCentered = centered;
      post({ type: 'pickupCentered', centered: centered });
    }
  }
  map.on('move', reportPickupCentered);
  map.on('load', reportPickupCentered);

  window.goToPickup = function() {
    window.__reframe = window.goToPickup;
    map.easeTo({
      center: pickup,
      zoom: 17,
      padding: visiblePad(),
      duration: 450,
    });
  };
  window.resetNorth = function() {
    map.easeTo({ bearing: 0, duration: 350 });
  };
  window.fitRoute = function() { fitFullTrip(); };
  window.fitPickupArea = function() { fitPickupArea(fleetFromNearby(nearby)); };
  const fleetMarkers = [];
  let radarMarker = null;
  let driverMarker = null;
  let driverImgEl = null;
  let etaMarker = null;
  let approachTimer = null;
  let approachStart = null;
  let approachEnd = null;

  /** Bike selected → only bikes on the map; Auto selected → only autos. */
  window.setVehicleIcon = function(kind) {
    currentVehicle = kind === 'auto' ? 'auto' : 'bike';
    fleetMarkers.forEach((m) => {
      m.getElement().style.display = m.__kind === currentVehicle ? 'flex' : 'none';
    });
    if (driverImgEl) {
      driverImgEl.src = icons[currentVehicle];
      driverImgEl.style.width = iconSize[currentVehicle].w + 'px';
      driverImgEl.style.height = iconSize[currentVehicle].h + 'px';
    }
    updateEtaBubble();
  };

  // If the rider twists the map, keep every vehicle lying along its road.
  map.on('rotate', () => {
    document.querySelectorAll('.fleet, .driver-wrap img').forEach((img) => {
      if (typeof img.__bearing === 'number') setHeading(img, img.__bearing);
    });
  });

  function kmBetween(a, b) {
    const toRad = (d) => d * Math.PI / 180;
    const dLat = toRad(b[1] - a[1]);
    const dLng = toRad(b[0] - a[0]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(h));
  }
  /** Rough minutes for the nearest free vehicle of a kind to reach the pickup. */
  function nearestEta(kind) {
    let best = null;
    fleetMarkers.forEach((m) => {
      if (m.__kind !== kind || m.__away) return;
      const ll = m.getLngLat();
      const km = kmBetween(pickup, [ll.lng, ll.lat]);
      if (best === null || km < best) best = km;
    });
    if (best === null) return null;
    // Roads wind ~35% more than a straight line; bikes ~20 km/h, autos ~16 km/h in town,
    // plus ~30 s to set off. Recomputed every second from where the vehicles are NOW, so the
    // "X min" goes up and down as they drive toward or away from the pickup (like Uber).
    const roadKm = best * 1.35;
    const perKm = kind === 'auto' ? 3.75 : 3;
    return Math.max(1, Math.ceil(0.5 + roadKm * perKm));
  }
  let etaBubble = null;
  let lastEtaKey = '';
  function updateEtaBubble() {
    const eta = { bike: nearestEta('bike'), auto: nearestEta('auto') };
    const key = eta.bike + '/' + eta.auto;
    if (key !== lastEtaKey) {
      lastEtaKey = key;
      post({ type: 'fleetEta', bike: eta.bike, auto: eta.auto });
    }
    const mins = eta[currentVehicle];
    if (!etaBubble) return;
    const el = etaBubble.getElement();
    if (mins === null || !fleetMarkers.length) { el.style.display = 'none'; return; }
    el.style.display = 'block';
    el.textContent = mins + ' min';
  }
  let pickDotMarker = null;
  let dropPinMarker = null;
  let pickupTagMarker = null;
  let dropTagMarker = null;

  function setTripRouteVisible(on) {
    try {
      if (map.getLayer('route-line')) map.setLayoutProperty('route-line', 'visibility', on ? 'visible' : 'none');
      if (map.getLayer('route-glow')) map.setLayoutProperty('route-glow', 'visibility', on ? 'visible' : 'none');
      if (map.getLayer('approach-line')) map.setLayoutProperty('approach-line', 'visibility', on ? 'none' : 'visible');
    } catch (_) {}
  }

  window.clearFleet = function() {
    while (fleetMarkers.length) {
      const m = fleetMarkers.pop();
      try { m.remove(); } catch (_) {}
    }
    fleetImgs.length = 0;
    movers.length = 0;
    if (fleetTimer) { clearInterval(fleetTimer); fleetTimer = null; }
    if (etaBubble) etaBubble.getElement().style.display = 'none';
  };

  // ---- Live fleet: vehicles drive along their road, leave, and new ones arrive ----
  const movers = [];
  let fleetTimer = null;
  const TICK_MS = 100;
  function buildMover(marker, img, kind, path, start) {
    const seg = [];
    let total = 0;
    for (let k = 1; k < path.length; k++) {
      const d = kmBetween(path[k - 1], path[k]) * 1000;
      seg.push(d);
      total += d;
    }
    if (total < 15) return null;
    // Start where the vehicle was placed (nearest path point).
    let best = 0, bestD = Infinity, acc = 0, startDist = 0;
    for (let k = 0; k < path.length; k++) {
      const d = kmBetween(path[k], start);
      if (d < bestD) { bestD = d; best = k; startDist = acc; }
      if (k < seg.length) acc += seg[k];
    }
    // Metres per second (bikes a bit quicker), with some variety between vehicles.
    const base = kind === 'auto' ? 5 : 6.5;
    return {
      marker, img, path, seg, total,
      dist: Math.min(startDist, total * 0.6),
      speed: base * (0.8 + Math.random() * 0.4),
      waitUntil: 0,
    };
  }
  function pointOnPath(m) {
    let d = m.dist;
    for (let k = 0; k < m.seg.length; k++) {
      if (d <= m.seg[k] || k === m.seg.length - 1) {
        const f = m.seg[k] ? Math.min(1, d / m.seg[k]) : 0;
        const a = m.path[k], b = m.path[k + 1];
        return { ll: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], bearing: bearingDeg(a, b) };
      }
      d -= m.seg[k];
    }
    return null;
  }
  function turnTo(m, bearing) {
    setHeading(m.img, bearing);
  }
  let etaTick = 0;
  function tickFleet() {
    const now = Date.now();
    const dt = TICK_MS / 1000;
    movers.forEach((m) => {
      const el = m.marker.getElement();
      if (m.waitUntil) {
        if (now < m.waitUntil) return;
        // A "new" vehicle appears at the start of the road.
        m.waitUntil = 0;
        m.dist = 0;
        m.speed = (m.marker.__kind === 'auto' ? 5 : 6.5) * (0.8 + Math.random() * 0.4);
        m.marker.__away = false;
        const p0 = pointOnPath(m);
        if (p0) { m.marker.setLngLat(p0.ll); turnTo(m, p0.bearing); }
        el.style.opacity = '1';
        return;
      }
      m.dist += m.speed * dt;
      if (m.dist >= m.total) {
        // Driver took a ride / drove off: fade out, come back as a new vehicle later.
        m.marker.__away = true;
        el.style.opacity = '0';
        m.waitUntil = now + 2500 + Math.random() * 5000;
        return;
      }
      const p = pointOnPath(m);
      if (!p) return;
      m.marker.setLngLat(p.ll);
      turnTo(m, p.bearing);
    });
    // Refresh "X min" every second from wherever the nearest vehicle is now.
    etaTick += 1;
    if (etaTick % Math.max(1, Math.round(1000 / TICK_MS)) === 0) updateEtaBubble();
  }
  function startFleetMotion() {
    if (fleetTimer || !movers.length) return;
    fleetTimer = setInterval(tickFleet, TICK_MS);
  }

  window.startSearchRadar = function() {
    // Nearby vehicles stay on the map while searching (the ride screen adds them after 10 s).
    // Hide trip route + drop pin; keep the pickup dot and its label so the rider sees where.
    setTripRouteVisible(false);
    if (dropPinMarker) dropPinMarker.getElement().style.display = 'none';
    if (dropTagMarker) dropTagMarker.getElement().style.display = 'none';
    if (pickupTagMarker) pickupTagMarker.getElement().style.display = '';
    if (radarMarker) return;
    const el = document.createElement('div');
    el.className = 'radar-wrap';
    // Rings only — reuse existing pickup green dot as the center (no second green pin)
    el.innerHTML = '<div class="radar-ring"></div><div class="radar-ring r2"></div><div class="radar-ring r3"></div>';
    radarMarker = new maplibregl.Marker({ element: el, anchor: 'center' })
      .setLngLat(pickup).addTo(map);
    const frameSearch = () => map.easeTo({ center: pickup, zoom: 16.5, padding: visiblePad(), duration: 500 });
    window.__reframe = frameSearch;
    frameSearch();
  };

  /** Driver assigned / arrived: the green pickup→drop route isn't shown until the trip starts. */
  window.hideTripRoute = function() { setTripRouteVisible(false); };

  window.stopSearchRadar = function() {
    if (radarMarker) {
      try { radarMarker.remove(); } catch (_) {}
      radarMarker = null;
    }
  };

  /** Compass bearing a → b ([lng, lat]); longitude scaled by latitude so angles are true. */
  function bearingDeg(a, b) {
    const k = Math.cos(((a[1] + b[1]) / 2) * Math.PI / 180);
    return Math.atan2((b[0] - a[0]) * k, b[1] - a[1]) * 180 / Math.PI;
  }

  /** Turn the driver's vehicle to point along the road it is driving on. */
  function faceAlong(img, from, to) {
    if (from[0] === to[0] && from[1] === to[1]) return;
    setHeading(img, bearingDeg(from, to));
  }

  /** Frame vehicle origin + pickup ABOVE the sheet using jumpTo (fitBounds was failing). */
  function forceFrameDriverOrigin(a, b, durationMs) {
    const dLng = Math.abs(a[0] - b[0]);
    const dLat = Math.abs(a[1] - b[1]);
    // Zoom in as close as possible while the vehicle and the pickup both stay visible
    // above the bottom sheet (street level, like ride apps), not a fixed city-wide zoom.
    // Animated (zooms OUT from the pickup to show where the driver is), unless told otherwise.
    try {
      const bounds = new maplibregl.LngLatBounds(a, a);
      bounds.extend(b);
      // Earlier easeTo calls leave a sticky map padding; MapLibre ADDS it to fitBounds padding,
      // which on a phone overflows the screen ("cannot fit within canvas") and the camera never
      // moves. Clear it, and keep our own padding inside the screen.
      map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
      const h = map.getContainer().clientHeight || 700;
      const w = map.getContainer().clientWidth || 360;
      const pad = visiblePad();
      const framePad = {
        top: pad.top + 40,
        left: Math.min(56, Math.round(w * 0.15)),
        right: Math.min(56, Math.round(w * 0.15)),
        bottom: Math.min(pad.bottom + 24, h - (pad.top + 40) - 140),
      };
      map.fitBounds(bounds, {
        padding: framePad,
        maxZoom: 16.6,
        duration: typeof durationMs === 'number' ? durationMs : 1100,
        essential: true,
      });
      mapLog('frame: driver+pickup, ' + Math.round(map.getContainer().clientHeight) + 'px tall');
      // If the animation didn't run (a paused/background WebView skips frames), jump there.
      const ms = typeof durationMs === 'number' ? durationMs : 1100;
      if (ms > 0) {
        setTimeout(function() {
          try {
            const view = map.getBounds();
            if (!view.contains(a) || !view.contains(b)) {
              mapLog('frame: animation did not land, jumping');
              map.stop();
              map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
              map.fitBounds(bounds, {
                padding: framePad,
                maxZoom: 16.6,
                duration: 0,
              });
            }
          } catch (_) {}
        }, ms + 300);
      }
    } catch (_) {
      const span = Math.max(dLng, dLat, 0.004);
      map.jumpTo({ center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], zoom: span < 0.01 ? 14.6 : 13.4 });
    }
  }

  window.forceShowDriverOrigin = function(driverLng, driverLat) {
    // Once the vehicle is moving, the approach itself keeps the camera on it: don't jump back.
    if (approachTimer) return;
    forceFrameDriverOrigin([driverLng, driverLat], pickup.slice());
  };

  function setDriverPoint(lngLat) {
    const feature = {
      type: 'Feature',
      properties: {},
      geometry: { type: 'Point', coordinates: lngLat },
    };
    if (map.getSource('driver-point')) {
      map.getSource('driver-point').setData(feature);
      return;
    }
    map.addSource('driver-point', { type: 'geojson', data: feature });
    map.addLayer({
      id: 'driver-halo',
      type: 'circle',
      source: 'driver-point',
      paint: {
        'circle-radius': 14,
        'circle-color': '#159447',
        'circle-opacity': 0.22,
      },
    });
    map.addLayer({
      id: 'driver-dot',
      type: 'circle',
      source: 'driver-point',
      paint: {
        'circle-radius': 5,
        'circle-color': '#D99A16',
        'circle-stroke-width': 2,
        'circle-stroke-color': '#FFFFFF',
      },
    });
  }

  function makeDriverMarkerEl(kind) {
    const wrap = document.createElement('div');
    wrap.className = 'driver-wrap';
    const img = document.createElement('img');
    img.alt = kind === 'auto' ? 'Auto' : 'Bike';
    img.src = icons[kind] || icons.bike;
    const size = iconSize[kind] || iconSize.bike;
    img.style.width = size.w + 'px';
    img.style.height = size.h + 'px';
    wrap.appendChild(img);
    return { wrap: wrap, img: img };
  }

  function runApproachAlongPath(path, mins, vehicleKind) {
    if (!path || path.length < 2) return;
    if (approachTimer) { clearInterval(approachTimer); approachTimer = null; }
    if (vehicleKind === 'auto' || vehicleKind === 'bike') {
      currentVehicle = vehicleKind;
    }

    // Draw the approach path (driver → pickup) in green
    if (map.getSource('approach')) {
      map.getSource('approach').setData({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: path },
      });
      try {
        if (map.getLayer('approach-line')) {
          map.setLayoutProperty('approach-line', 'visibility', 'visible');
        }
      } catch (_) {}
    } else {
      map.addSource('approach', {
        type: 'geojson',
        data: {
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: path },
        },
      });
      map.addLayer({
        id: 'approach-line',
        type: 'line',
        source: 'approach',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#16241B', 'line-width': 5, 'line-opacity': 0.95 },
      });
    }
    try {
      map.setPaintProperty('approach-line', 'line-opacity-transition', { duration: 0, delay: 0 });
      map.setPaintProperty('approach-line', 'line-opacity', 0.95);
    } catch (_) {}

    const start = path[0];
    const end = path[path.length - 1];
    approachStart = start;
    approachEnd = end;

    if (driverMarker) {
      try { driverMarker.remove(); } catch (_) {}
      driverMarker = null;
    }
    if (etaMarker) {
      try { etaMarker.remove(); } catch (_) {}
      etaMarker = null;
    }

    let moveImg = null;
    // Prefer the RN-injected origin marker if present — keep it and move it
    if (window.__originMk) {
      try {
        driverMarker = window.__originMk;
        window.__originMk = null;
        driverMarker.setLngLat(start);
        moveImg = driverMarker.getElement().querySelector('img');
        if (moveImg) {
          moveImg.style.transition = 'transform .45s ease';
          moveImg.style.transformOrigin = '50% 50%';
          driverImgEl = moveImg;
          faceAlong(moveImg, path[0], path[Math.min(1, path.length - 1)]);
        }
      } catch (_) {
        driverMarker = null;
      }
    }
    if (!driverMarker) {
      const built = makeDriverMarkerEl(currentVehicle);
      moveImg = built.img;
      driverImgEl = built.img;
      faceAlong(built.img, path[0], path[Math.min(1, path.length - 1)]);
      driverMarker = new maplibregl.Marker({ element: built.wrap, anchor: 'center' })
        .setLngLat(start)
        .addTo(map);
    }
    setDriverPoint(start);

    const startMins = Math.max(1, Math.round(mins) || 8);
    // Road distance still to go, shown in a white pill half-way along the remaining route.
    const segKm = [];
    for (let k = 1; k < path.length; k++) segKm.push(kmBetween(path[k - 1], path[k]));
    function remainingFrom(i) {
      let km = 0;
      for (let k = Math.max(0, i); k < segKm.length; k++) km += segKm[k];
      return km;
    }
    function midpointFrom(i) {
      const half = remainingFrom(i) / 2;
      let acc = 0;
      for (let k = Math.max(0, i); k < segKm.length; k++) {
        if (acc + segKm[k] >= half) return path[k + 1];
        acc += segKm[k];
      }
      return path[path.length - 1];
    }
    function distText(km) {
      return km < 1 ? (Math.max(10, Math.round(km * 100) * 10)) + ' meters' : km.toFixed(1) + ' km';
    }
    const tag = document.createElement('div');
    tag.className = 'dist-pill';
    tag.textContent = distText(remainingFrom(0));
    etaMarker = new maplibregl.Marker({ element: tag, anchor: 'center' })
      .setLngLat(midpointFrom(0))
      .addTo(map);
    post({ type: 'approachEta', mins: startMins, arrived: false });

    function trimApproachBehind(fromIdx, head) {
      // Only keep the path AHEAD of the vehicle — line disappears behind it
      const remaining = path.slice(Math.min(fromIdx, path.length - 1));
      if (head) remaining.unshift(head);
      if (remaining.length < 2) {
        remaining.length = 0;
        remaining.push(path[path.length - 1], path[path.length - 1]);
      }
      try {
        if (map.getSource('approach')) {
          map.getSource('approach').setData({
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates: remaining },
          });
        }
      } catch (_) {}
    }

    function clearApproachLine() {
      // Fade the line out (and the distance pill), then remove it.
      try {
        map.setPaintProperty('approach-line', 'line-opacity-transition', { duration: 900, delay: 0 });
        map.setPaintProperty('approach-line', 'line-opacity', 0);
      } catch (_) {}
      setTimeout(removeApproachLine, 950);
    }
    function removeApproachLine() {
      if (approachTimer) return; // a new approach started meanwhile
      try {
        if (map.getSource('approach')) {
          map.getSource('approach').setData({
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates: [] },
          });
        }
        if (map.getLayer('approach-line')) {
          map.setLayoutProperty('approach-line', 'visibility', 'none');
        }
      } catch (_) {}
    }

    // Ride accepted: zoom OUT from the pickup to show where the driver is and the road to you.
    forceFrameDriverOrigin(start, end, 1400);
    window.__reframe = function() {
      const at = driverMarker ? driverMarker.getLngLat() : null;
      forceFrameDriverOrigin(at ? [at.lng, at.lat] : start, end, 600);
    };

    const total = Math.max(1, path.length - 1);
    const durationMs = 24000;
    const tickMs = 100;
    const routeKm = Math.max(remainingFrom(0), 0.0001);
    /** Point km along the path, interpolated inside its segment (smooth, not node-to-node). */
    function pointAlong(km) {
      let acc = 0;
      for (let k = 0; k < segKm.length; k++) {
        if (acc + segKm[k] >= km || k === segKm.length - 1) {
          const f = segKm[k] ? Math.min(1, Math.max(0, (km - acc) / segKm[k])) : 1;
          const a = path[k], b = path[k + 1];
          return { idx: k, ll: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f] };
        }
        acc += segKm[k];
      }
      return { idx: total - 1, ll: path[total] };
    }
    const startedAt = Date.now();
    let lastPosted = startMins;
    let finished = false;
    let lastCam = 0;
    let lastTrimIdx = -1;

    approachTimer = setInterval(function() {
      if (finished) return;
      const elapsed = Date.now() - startedAt;
      const t = Math.min(1, elapsed / durationMs);
      const at = pointAlong(t * routeKm);
      const idx = at.idx;
      const cur = at.ll;
      if (moveImg) faceAlong(moveImg, path[idx], path[idx + 1] || path[idx]);
      if (driverMarker) driverMarker.setLngLat(cur);
      setDriverPoint(cur);

      // Erase the line behind the vehicle as it moves (line starts at the vehicle).
      if (idx !== lastTrimIdx) {
        lastTrimIdx = idx;
        trimApproachBehind(idx + 1, cur);
      }

      // Follow it in: every few seconds, smoothly re-frame vehicle + pickup (closer each time).
      if (elapsed > 1600 && elapsed - lastCam > 3500 && t < 0.9) {
        lastCam = elapsed;
        forceFrameDriverOrigin(cur, end, 1200);
      }

      const remainMin = Math.max(1, Math.ceil(startMins * (1 - t)));
      if (t < 0.94) {
        if (etaMarker) {
          try {
            etaMarker.setLngLat(midpointFrom(idx));
            tag.textContent = distText(remainingFrom(idx));
          } catch (_) {}
        }
        if (remainMin !== lastPosted) {
          lastPosted = remainMin;
          post({ type: 'approachEta', mins: remainMin, arrived: false });
        }
        return;
      }

      finished = true;
      if (driverMarker) driverMarker.setLngLat(path[total]);
      setDriverPoint(path[total]);
      clearApproachLine();
      if (etaMarker) {
        const pill = etaMarker;
        etaMarker = null;
        try {
          pill.getElement().style.transition = 'opacity .8s ease';
          pill.getElement().style.opacity = '0';
        } catch (_) {}
        setTimeout(function() { try { pill.remove(); } catch (_) {} }, 850);
      }
      try {
        map.easeTo({
          center: path[total],
          zoom: 15.2,
          padding: { top: 80, left: 40, right: 40, bottom: Math.round((map.getContainer().clientHeight || 700) * 0.5) },
          duration: 700,
        });
      } catch (_) {}
      post({ type: 'approachEta', mins: 0, arrived: true });
      clearInterval(approachTimer);
      approachTimer = null;
    }, tickMs);
  }

  window.frameApproachingDriver = function() {
    if (approachStart && approachEnd) forceFrameDriverOrigin(approachStart, approachEnd);
  };

  window.showApproachingDriver = function(lat, lng, etaMin, _distKm, vehicleKind) {
    // Map still loading its style: run as soon as it can (adding the line would throw now).
    if (!(map.style && map.style._loaded)) {
      mapLog('approach: style not ready, waiting');
      map.once('idle', function() { window.showApproachingDriver(lat, lng, etaMin, _distKm, vehicleKind); });
      return;
    }
    mapLog('approach: start from ' + Number(lat).toFixed(5) + ',' + Number(lng).toFixed(5));
    window.stopSearchRadar();
    window.clearFleet();
    setTripRouteVisible(false);
    if (dropPinMarker) dropPinMarker.getElement().style.display = 'none';
    if (dropTagMarker) dropTagMarker.getElement().style.display = 'none';
    if (pickupTagMarker) {
      const tagEl = pickupTagMarker.getElement();
      tagEl.style.display = '';
      const span = tagEl.querySelector('span');
      if (span) span.textContent = 'Pickup spot';
    }
    if (pickDotMarker) pickDotMarker.getElement().style.display = '';

    const mins = etaMin || 8;
    const kind = (vehicleKind === 'auto' || vehicleKind === 'bike')
      ? vehicleKind
      : currentVehicle;
    currentVehicle = kind;

    const start = [Number(lng), Number(lat)];
    // Show vehicle at its origin immediately (before OSRM)
    runApproachAlongPath([start, pickup.slice()], mins, kind);

    const url = 'https://router.project-osrm.org/route/v1/driving/'
      + start[0] + ',' + start[1] + ';' + pickup[0] + ',' + pickup[1]
      + '?overview=full&geometries=geojson';

    fetch(url)
      .then(function(r) { return r.json(); })
      .then(function(data) {
        const coords = data && data.routes && data.routes[0] && data.routes[0].geometry
          && data.routes[0].geometry.coordinates;
        if (coords && coords.length >= 2) {
          runApproachAlongPath(coords, mins, kind);
        }
      })
      .catch(function() {});
  };

  /** Draw the free bikes/autos (only the selected type shows) and start them driving. */
  function buildFleet(list) {
    const fleet = fleetFromNearby(list);
    fleet.forEach((spot) => {
      const wrap = document.createElement('div');
      wrap.className = 'fleet-wrap';
      const img = document.createElement('img');
      img.className = 'fleet';
      img.src = icons[spot.kind];
      img.style.width = iconSize[spot.kind].w + 'px';
      img.style.height = iconSize[spot.kind].h + 'px';
      setHeading(img, spot.angle);
      wrap.appendChild(img);
      wrap.style.display = spot.kind === currentVehicle ? 'flex' : 'none';
      fleetImgs.push(img);
      const marker = new maplibregl.Marker({ element: wrap, anchor: 'center' })
        .setLngLat([spot.lng, spot.lat]).addTo(map);
      marker.__kind = spot.kind;
      fleetMarkers.push(marker);
      if (spot.path) {
        const mover = buildMover(marker, img, spot.kind, spot.path, [spot.lng, spot.lat]);
        if (mover) movers.push(mover);
      }
    });

  }

  /** Swap in a new fleet (e.g. road-snapped vehicles) without reloading the map. */
  window.setFleet = function(list) {
    // Allowed during the search radar (nearby vehicles show around the pickup, like Uber),
    // but not once a driver is on the way.
    if (driverMarker || window.__originMk) return;
    window.clearFleet();
    buildFleet(list || []);
    updateEtaBubble();
    startFleetMotion();
  };

  map.on('load', () => {
    map.addSource('route', {
      type: 'geojson',
      data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: route } }
    });
    map.addLayer({
      id: 'route-glow',
      type: 'line',
      source: 'route',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#86EFAC', 'line-width': 3.5, 'line-opacity': 0.55 }
    });
    map.addLayer({
      id: 'route-line',
      type: 'line',
      source: 'route',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#159447', 'line-width': 3.5, 'line-opacity': 1 }
    });

    // Rapido-style green circle at pickup
    const pickDot = document.createElement('div');
    pickDot.className = 'pickup-dot';
    pickDotMarker = new maplibregl.Marker({ element: pickDot, anchor: 'center' })
      .setLngLat(pickup).addTo(map);

    dropPinMarker = new maplibregl.Marker({ element: pinEl('#E53935'), anchor: 'bottom' })
      .setLngLat(drop).addTo(map);

    if (pickupLabel) {
      pickupTagMarker = new maplibregl.Marker({
        element: tagEl(pickupLabel, 'pickup'),
        offset: [0, -28],
        anchor: 'bottom',
      }).setLngLat(pickup).addTo(map);
    }
    if (dropLabel) {
      dropTagMarker = new maplibregl.Marker({
        element: tagEl(dropLabel, 'drop'),
        offset: [0, -28],
        anchor: 'bottom',
      }).setLngLat(drop).addTo(map);
    }

    buildFleet(nearby);

    // "4 min" bubble beside the pickup: nearest free vehicle of the selected type.
    const bubble = document.createElement('div');
    bubble.className = 'eta-bubble';
    bubble.style.display = 'none';
    etaBubble = new maplibregl.Marker({ element: bubble, anchor: 'left', offset: [16, 0] })
      .setLngLat(pickup).addTo(map);
    updateEtaBubble();
    startFleetMotion();

    // Quote screen: show full pickup → drop route (not just pickup area)
    fitFullTrip();
    post({ type: 'ready' });
  });
  map.on('error', () => post({ type: 'error' }));
} catch (_) { post({ type: 'error' }); }
</script></body></html>`;
}

export const RouteMap = forwardRef<RouteMapHandle, Props>(function RouteMap(
  {
    pickup,
    drop,
    route,
    nearby,
    vehicle,
    pickupLabel,
    dropLabel,
    bottomPadRatio = 0.5,
    onPickupCenteredChange,
    onEditPickup,
    onEditDrop,
    onApproachEta,
    onFleetEta,
    onReady,
  },
  ref,
) {
  const web = useRef<MapWebViewHandle>(null);
  const etaCb = useRef(onApproachEta);
  etaCb.current = onApproachEta;
  const fleetEtaCb = useRef(onFleetEta);
  fleetEtaCb.current = onFleetEta;
  const readyCb = useRef(onReady);
  readyCb.current = onReady;
  const [failed, setFailed] = useState(false);
  const source = useMemo(
    () => ({
      html: makeHtml(
        pickup,
        drop,
        route,
        nearby,
        BIKE_MARKER_DATA_URI,
        AUTO_MARKER_DATA_URI,
        vehicle,
        pickupLabel,
        dropLabel,
        bottomPadRatio,
      ),
    }),
    // Intentionally omit `vehicle` and `nearby` — both update via injectJS (no map reload).
    // Points are compared by VALUE: a screen that re-fetches the ride passes new objects with
    // the same coordinates, and that must not reload the map (it wiped the search radar).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pickup.lat, pickup.lng, drop.lat, drop.lng, route, pickupLabel, dropLabel, bottomPadRatio],
  );

  // A new fleet (e.g. road-snapped vehicles arriving after the quote) is swapped in live.
  const firstNearby = useRef(nearby);
  const mapReady = useRef(false);
  useEffect(() => {
    if (nearby === firstNearby.current || !mapReady.current) return;
    web.current?.injectJavaScript(`window.setFleet?.(${JSON.stringify(nearby)}); true;`);
  }, [nearby]);

  useEffect(() => {
    web.current?.injectJavaScript(
      `window.setVehicleIcon?.(${JSON.stringify(vehicle)}); true;`,
    );
  }, [vehicle]);

  useImperativeHandle(ref, () => ({
    goToPickup() {
      web.current?.injectJavaScript('window.goToPickup?.(); true;');
    },
    resetNorth() {
      web.current?.injectJavaScript('window.resetNorth?.(); true;');
    },
    fitRoute() {
      web.current?.injectJavaScript('window.fitRoute?.(); true;');
    },
    startSearchRadar() {
      web.current?.injectJavaScript('window.startSearchRadar?.(); true;');
    },
    stopSearchRadar() {
      web.current?.injectJavaScript('window.stopSearchRadar?.(); true;');
    },
    hideTripRoute() {
      web.current?.injectJavaScript('window.hideTripRoute?.(); true;');
    },
    showApproachingDriver(coords, etaMin = 8, distKm = 2.5, vehicleKind?: 'bike' | 'auto') {
      const kind = vehicleKind === 'auto' ? 'auto' : 'bike';
      const dLat = Math.abs(coords.lat - pickup.lat);
      const dLng = Math.abs(coords.lng - pickup.lng);
      const span = Math.max(dLat, dLng, 0.012);
      const zoom =
        span < 0.01 ? 13
          : span < 0.014 ? 12.4
            : span < 0.02 ? 11.9
              : span < 0.028 ? 11.5
                : 11.1;
      const centerLng = (coords.lng + pickup.lng) / 2;
      const centerLat = (coords.lat + pickup.lat) / 2 - dLat * 0.28;
      const iconUri = kind === 'auto' ? AUTO_MARKER_DATA_URI : BIKE_MARKER_DATA_URI;
      const iconPx = kind === 'auto' ? AUTO_MARKER_SIZE : BIKE_MARKER_SIZE;

      // Always inject fresh camera + visible marker from RN (WebView HTML can be stale)
      web.current?.injectJavaScript(
        `(function(){
          var lat = ${coords.lat};
          var lng = ${coords.lng};
          var eta = ${etaMin};
          var kind = ${JSON.stringify(kind)};
          var iconUri = ${JSON.stringify(iconUri)};
          var center = [${centerLng}, ${centerLat}];
          var zoom = ${zoom};
          try {
            if (window.showApproachingDriver) {
              window.showApproachingDriver(lat, lng, eta, ${distKm}, kind);
            }
          } catch (e) {
            try { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'log', text: 'approach failed: ' + (e && e.message) })); } catch (_) {}
            setTimeout(function() {
              try { window.showApproachingDriver && window.showApproachingDriver(lat, lng, eta, ${distKm}, kind); } catch (e2) {}
            }, 800);
          }
          function placeMarker() {
            var m = window.__map;
            if (!m || !window.maplibregl) return;
            try {
              if (window.__originMk) { window.__originMk.remove(); window.__originMk = null; }
              var wrap = document.createElement('div');
              wrap.style.cssText = 'width:56px;height:56px;display:flex;align-items:center;justify-content:center;background:transparent;';
              var img = document.createElement('img');
              img.src = iconUri;
              img.style.cssText = 'width:${iconPx.w}px;height:${iconPx.h}px;object-fit:contain;display:block;filter:drop-shadow(0 2px 2px rgba(0,0,0,.35));';
              wrap.appendChild(img);
              window.__originMk = new maplibregl.Marker({ element: wrap, anchor: 'center' }).setLngLat([lng, lat]).addTo(m);
            } catch (e) {}
          }
          function hardZoom() {
            var m = window.__map;
            if (!m) return;
            try {
              if (window.forceShowDriverOrigin) { window.forceShowDriverOrigin(lng, lat); return; }
            } catch (e) {}
            try { m.stop(); } catch (e) {}
            try { m.jumpTo({ center: center, zoom: zoom }); } catch (e) {}
          }
          placeMarker();
          hardZoom();
          setTimeout(hardZoom, 100);
          setTimeout(hardZoom, 400);
          setTimeout(hardZoom, 800);
          setTimeout(hardZoom, 1400);
        })(); true;`,
      );
    },
    frameApproachingDriver() {
      web.current?.injectJavaScript(
        `(function(){
          try {
            if (window.frameApproachingDriver) window.frameApproachingDriver();
            else if (window.forceShowDriverOrigin && window.__pickup) {
              var p = window.__pickup;
              /* no-op without driver coords */
            }
          } catch (e) {}
        })(); true;`,
      );
    },
  }));

  const mapKey = `${pickup.lat},${pickup.lng},${drop.lat},${drop.lng}`;

  return (
    <View
      style={styles.container}
      onLayout={() => web.current?.injectJavaScript('window.__fitMap && window.__fitMap(); true;')}
    >
      <WebView
        ref={web}
        key={mapKey}
        source={source}
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={({ url }) => url === 'about:blank' || url.startsWith('data:text/html')}
        applicationNameForUserAgent="ManaPrayanam/1.0"
        scrollEnabled={false}
        onError={() => setFailed(true)}
        onMessage={({ nativeEvent }) => {
          try {
            const message = JSON.parse(nativeEvent.data);
            if (message.type === 'pickupCentered') onPickupCenteredChange?.(message.centered === true);
            if (message.type === 'error') setFailed(true);
            if (message.type === 'ready') {
              setFailed(false);
              mapReady.current = true;
              // Read-only screens (live ride): show labels without the edit pencil.
              if (!onEditPickup && !onEditDrop) {
                web.current?.injectJavaScript("document.body.classList.add('no-edit'); true;");
              }
              readyCb.current?.();
              // Fleet may have been updated while the map was still loading.
              if (nearby !== firstNearby.current) {
                web.current?.injectJavaScript(`window.setFleet?.(${JSON.stringify(nearby)}); true;`);
              }
              web.current?.injectJavaScript(
                `window.setVehicleIcon?.(${JSON.stringify(vehicle)}); true;`,
              );
            }
            if (message.type === 'fleetEta') {
              const n = (v: unknown) => (typeof v === 'number' ? v : null);
              fleetEtaCb.current?.({ bike: n(message.bike), auto: n(message.auto) });
            }
            if (message.type === 'editPickup') onEditPickup?.();
            if (message.type === 'editDrop') onEditDrop?.();
            if (message.type === 'log' && __DEV__) console.log('[map]', message.text);
            if (message.type === 'approachEta') {
              // Only treat as arrived when map says arrived:true (at pickup)
              const mins =
                message.arrived === true
                  ? 0
                  : typeof message.mins === 'number'
                    ? Math.max(1, message.mins)
                    : null;
              etaCb.current?.(mins);
            }
          } catch {
            // ignore
          }
        }}
      />
      {failed ? (
        <Text accessibilityRole="alert" style={styles.error}>Map unavailable. Check your connection.</Text>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  container: { ...StyleSheet.absoluteFill, backgroundColor: '#E8EEE9' },
  error: {
    position: 'absolute',
    top: '30%',
    alignSelf: 'center',
    backgroundColor: '#fff',
    padding: 8,
  },
});
