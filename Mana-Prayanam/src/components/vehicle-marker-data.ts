/**
 * Map markers: top-down (bird's-eye) auto and bike, like Uber / Rapido.
 * Both are drawn POINTING UP (north). The map rotates each one to the compass bearing of
 * the road it is driving on, so a vehicle always lies along its road and turns at corners.
 */

/** Marker size on the map (CSS px). Long side runs along the road. */
export const AUTO_MARKER_SIZE = { w: 24, h: 37 };
export const BIKE_MARKER_SIZE = { w: 18, h: 40 };

/** Indian auto from above: gold canopy, green body, one front wheel, two rear wheels. */
const AUTO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 52 80">
<rect x="22.5" y="1" width="7" height="11" rx="3" fill="#1C211E"/>
<rect x="1.5" y="54" width="8" height="16" rx="3.5" fill="#1C211E"/>
<rect x="42.5" y="54" width="8" height="16" rx="3.5" fill="#1C211E"/>
<path d="M15 9 Q26 3 37 9 L45 28 L46.5 72 Q46.5 78.5 40 78.5 L12 78.5 Q5.5 78.5 5.5 72 L7 28 Z" fill="#159447"/>
<path d="M15 9 Q26 3 37 9 L39.5 15 Q26 10 12.5 15 Z" fill="#12803D"/>
<ellipse cx="26" cy="8.5" rx="3.2" ry="2.2" fill="#FFF6C8"/>
<circle cx="9" cy="22" r="2.3" fill="#16241B"/>
<circle cx="43" cy="22" r="2.3" fill="#16241B"/>
<path d="M12.5 17 Q26 12 39.5 17 L42 26 Q26 22 10 26 Z" fill="#23384A"/>
<path d="M15 17.6 Q20 15.8 24 15.4 L22 23.6 Q17 24 12 25 Z" fill="#FFFFFF" opacity=".28"/>
<path d="M10 27 Q26 23 42 27 L43 72 Q43 75.5 39.5 75.5 L12.5 75.5 Q9 75.5 9 72 Z" fill="#F4BC2C"/>
<path d="M10 27 Q26 23 42 27 L42.2 32 Q26 28.5 9.8 32 Z" fill="#D99A16"/>
<path d="M9.4 44 H42.6 M9.2 58 H42.8 M26 30 V75" stroke="#B57E0C" stroke-width="1.1" opacity=".45" fill="none"/>
<path d="M12 33 Q13 55 13 72" stroke="#FFFFFF" stroke-width="2" opacity=".35" fill="none" stroke-linecap="round"/>
</svg>`;

/** Bike from above with its rider: gold helmet, dark jacket, arms on the handlebar. */
const BIKE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 88">
<rect x="16.5" y="1.5" width="7" height="19" rx="3.5" fill="#1C211E"/>
<rect x="16.5" y="70" width="7" height="17" rx="3.5" fill="#1C211E"/>
<rect x="12.5" y="13" width="15" height="24" rx="7.5" fill="#159447"/>
<ellipse cx="20" cy="15.5" rx="3.6" ry="2.2" fill="#FFF6C8"/>
<rect x="3" y="24" width="34" height="4" rx="2" fill="#2A302C"/>
<circle cx="5" cy="21" r="3" fill="#2A302C"/>
<circle cx="35" cy="21" r="3" fill="#2A302C"/>
<rect x="10.5" y="42" width="19" height="36" rx="8.5" fill="#12803D"/>
<rect x="15.5" y="78.5" width="9" height="2.6" rx="1.3" fill="#E53935"/>
<rect x="13.5" y="56" width="13" height="19" rx="6" fill="#1E2320"/>
<path d="M12.5 47 L7 26.5 M27.5 47 L33 26.5" stroke="#16241B" stroke-width="5" stroke-linecap="round"/>
<ellipse cx="20" cy="51" rx="10.5" ry="8.5" fill="#16241B"/>
<path d="M13 48 Q20 44 27 48" stroke="#2E4436" stroke-width="2" fill="none" stroke-linecap="round"/>
<circle cx="20" cy="41" r="7.2" fill="#D99A16"/>
<path d="M14.2 38.5 Q20 33.2 25.8 38.5 Q20 36.6 14.2 38.5 Z" fill="#16241B"/>
<circle cx="18" cy="42.5" r="2" fill="#FFFFFF" opacity=".35"/>
</svg>`;

const toDataUri = (svg: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace(/\n/g, ''))}`;

export const AUTO_MARKER_DATA_URI = toDataUri(AUTO_SVG);
export const BIKE_MARKER_DATA_URI = toDataUri(BIKE_SVG);
