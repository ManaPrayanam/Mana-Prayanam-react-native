import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

export type PayIconKind = 'Cash' | 'UPI' | 'Card';

const TILE = {
  Cash: { bg: '#E8F6EE', fg: '#12803D' },
  Card: { bg: '#E8EEF8', fg: '#2B4C8C' },
  UPI: { bg: '#FFF1E3', fg: '#16241B' },
} as const;

/**
 * Payment method mark in a small rounded tile.
 * Cash = banknote, Card = card, UPI = the arrow mark + "UPI" wordmark.
 */
export function PayIcon({ kind, size = 24 }: { kind: PayIconKind; size?: number }) {
  const tile = TILE[kind];
  const box = { width: size, height: size, borderRadius: Math.round(size * 0.28), backgroundColor: tile.bg };

  if (kind === 'UPI') {
    const t = Math.max(3, Math.round(size * 0.17)); // triangle size
    return (
      <View style={[styles.tile, box]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={styles.upiArrows}>
          <View style={[styles.tri, { borderTopWidth: t, borderBottomWidth: t, borderLeftWidth: t * 1.25, borderLeftColor: '#12803D' }]} />
          <View style={[styles.tri, { marginLeft: -t * 0.45, borderTopWidth: t, borderBottomWidth: t, borderLeftWidth: t * 1.25, borderLeftColor: '#E87722' }]} />
        </View>
        <Text style={[styles.upiText, { fontSize: Math.max(6, Math.round(size * 0.27)), color: tile.fg }]}>UPI</Text>
      </View>
    );
  }

  return (
    <View style={[styles.tile, box]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Ionicons name={kind === 'Cash' ? 'cash-outline' : 'card-outline'} size={Math.round(size * 0.66)} color={tile.fg} />
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  upiArrows: { flexDirection: 'row', alignItems: 'center', marginBottom: 1 },
  tri: {
    width: 0,
    height: 0,
    borderTopColor: 'transparent',
    borderBottomColor: 'transparent',
  },
  upiText: { fontWeight: '900', letterSpacing: 0.3, lineHeight: undefined },
});
