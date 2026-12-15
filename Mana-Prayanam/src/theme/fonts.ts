import {
  DMSans_300Light,
  DMSans_400Regular,
  DMSans_500Medium,
  DMSans_600SemiBold,
  DMSans_700Bold,
  DMSans_800ExtraBold,
} from '@expo-google-fonts/dm-sans';

/**
 * The one place to change the app's font.
 *
 * Custom fonts on Android ignore `fontWeight`, so every weight is its own font file.
 * Screens just write `fontWeight: '500'` (or '600', '800' …) and the shared <Text>
 * picks the matching DM Sans file from this table.
 */
export const FONT_FILES = {
  DMSans_300Light,
  DMSans_400Regular,
  DMSans_500Medium,
  DMSans_600SemiBold,
  DMSans_700Bold,
  DMSans_800ExtraBold,
};

export const FONT = {
  light: 'DMSans_300Light',
  regular: 'DMSans_400Regular',
  medium: 'DMSans_500Medium',
  semibold: 'DMSans_600SemiBold',
  bold: 'DMSans_700Bold',
  extrabold: 'DMSans_800ExtraBold',
} as const;

type Weight = string | number | undefined;

/** Map a CSS-style weight to the DM Sans file that draws it. */
export function fontFor(weight: Weight): string {
  const w = weight === 'bold' ? 700 : weight === 'normal' || weight == null ? 400 : Number(weight);
  if (!Number.isFinite(w)) return FONT.regular;
  if (w <= 350) return FONT.light;
  if (w < 450) return FONT.regular;
  if (w < 550) return FONT.medium;
  if (w < 650) return FONT.semibold;
  if (w < 750) return FONT.bold;
  return FONT.extrabold;
}
