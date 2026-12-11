import { Alert, Linking } from 'react-native';
import type { MapCoords } from '@/api/geocode';

/**
 * Street-level photos of a spot, using Google's own Street View in the Google Maps app
 * (or Google Maps in the browser if the app isn't installed). Free: no API key, no billing.
 * Opens at the exact coordinates; Google shows the nearest street photo to that point.
 */
export async function openStreetView(coords: MapCoords) {
  const lat = coords.lat.toFixed(6);
  const lng = coords.lng.toFixed(6);
  const url = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}`;
  try {
    await Linking.openURL(url);
  } catch {
    Alert.alert('Street view unavailable', 'Could not open Google Maps on this phone.');
  }
}
