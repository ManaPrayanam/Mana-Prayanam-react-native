import type { ComponentProps } from 'react';
import { StyleSheet, Text as RNText, TextInput as RNTextInput, type TextStyle } from 'react-native';
import { fontFor } from '@/theme/fonts';

/**
 * Global font: use these instead of React Native's Text / TextInput.
 * They draw everything in DM Sans and turn `fontWeight` into the right DM Sans file,
 * so Medium, SemiBold, Bold and ExtraBold look correct on iPhone and Android.
 */
function withFont<S>(style: S) {
  const flat = (StyleSheet.flatten(style as never) ?? {}) as TextStyle;
  if (flat.fontFamily) return style; // an explicit font (e.g. icons) wins
  return [style, { fontFamily: fontFor(flat.fontWeight), fontWeight: 'normal' as const }];
}

export function Text({ style, ...props }: ComponentProps<typeof RNText>) {
  return <RNText {...props} style={withFont(style)} />;
}

export function TextInput({ style, ...props }: ComponentProps<typeof RNTextInput>) {
  return <RNTextInput {...props} style={withFont(style)} />;
}
