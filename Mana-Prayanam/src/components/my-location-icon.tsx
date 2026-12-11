import { StyleSheet, View } from 'react-native';

const GREEN = '#12803D';

/** Bold, steady current-location target. */
export function MyLocationIcon() {
  return (
    <View accessible={false} pointerEvents="none" style={styles.icon}>
      <View style={styles.ring} />
      <View style={[styles.vertical, styles.top]} />
      <View style={[styles.vertical, styles.bottom]} />
      <View style={[styles.horizontal, styles.left]} />
      <View style={[styles.horizontal, styles.right]} />
      <View style={styles.dot} />
    </View>
  );
}

const styles = StyleSheet.create({
  icon: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
  ring: { width: 19, height: 19, borderRadius: 10, borderWidth: 2.5, borderColor: GREEN },
  dot: { position: 'absolute', width: 8, height: 8, borderRadius: 4, backgroundColor: GREEN },
  vertical: { position: 'absolute', width: 3, height: 6, borderRadius: 1.5, backgroundColor: GREEN },
  horizontal: { position: 'absolute', width: 6, height: 3, borderRadius: 1.5, backgroundColor: GREEN },
  top: { top: 0 },
  bottom: { bottom: 0 },
  left: { left: 0 },
  right: { right: 0 },
});
