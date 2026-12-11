import { Ionicons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { Image, StyleSheet, useWindowDimensions, View, type ImageSourcePropType } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

const TRACK_H = 60;
const KNOB = 48;
const PAD = 4;

type Props = {
  label: string;
  /** Ionicons name OR image source for the knob */
  icon?: keyof typeof Ionicons.glyphMap;
  iconSource?: ImageSourcePropType;
  disabled?: boolean;
  loading?: boolean;
  onSwipeComplete: () => void;
};

export function SwipeToBook({
  label,
  icon,
  iconSource,
  disabled = false,
  loading = false,
  onSwipeComplete,
}: Props) {
  const { width } = useWindowDimensions();
  const labelSize = width < 360 ? 15 : 17;
  const trackW = useSharedValue(0);
  const x = useSharedValue(0);
  const locked = useSharedValue(false);

  useEffect(() => {
    if (!loading) {
      locked.value = false;
      x.value = withSpring(0, { damping: 18, stiffness: 220 });
    }
  }, [loading, locked, x]);

  const pan = Gesture.Pan()
    .enabled(!disabled && !loading)
    .activeOffsetX(8)
    .failOffsetY([-16, 16])
    .onUpdate((e) => {
      'worklet';
      if (locked.value) return;
      const max = Math.max(0, trackW.value - KNOB - PAD * 2);
      x.value = Math.min(max, Math.max(0, e.translationX));
    })
    .onEnd(() => {
      'worklet';
      if (locked.value) return;
      const max = Math.max(0, trackW.value - KNOB - PAD * 2);
      if (x.value > max * 0.72) {
        locked.value = true;
        // Start booking right away; the knob finishes its slide while the request runs.
        runOnJS(onSwipeComplete)();
        x.value = withSpring(max, { damping: 20, stiffness: 240 });
      } else {
        x.value = withSpring(0, { damping: 18, stiffness: 220 });
      }
    });

  const knobStyle = useAnimatedStyle(() => {
    'worklet';
    return { transform: [{ translateX: x.value }] };
  });

  const labelStyle = useAnimatedStyle(() => {
    'worklet';
    const max = Math.max(1, trackW.value - KNOB - PAD * 2);
    return {
      opacity: interpolate(x.value, [0, max * 0.55], [1, 0], Extrapolation.CLAMP),
    };
  });

  return (
    <View
      style={[styles.track, (disabled || loading) && styles.disabled]}
      onLayout={(e) => {
        trackW.value = e.nativeEvent.layout.width;
      }}
      accessibilityRole="adjustable"
      accessibilityLabel={loading ? 'Booking' : `Swipe to ${label}`}
    >
      <Animated.Text
        style={[styles.label, { fontSize: labelSize }, labelStyle]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
      >
        {loading ? 'Booking…' : `Swipe to ${label}`}
      </Animated.Text>
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.knob, knobStyle]}>
          {loading ? (
            <Ionicons name="hourglass-outline" size={22} color={GREEN} />
          ) : iconSource ? (
            <Image source={iconSource} style={styles.knobImg} resizeMode="contain" />
          ) : icon ? (
            <Ionicons name={icon} size={22} color={GREEN} />
          ) : (
            <View style={styles.chevrons}>
              <Ionicons name="chevron-forward" size={20} color={GREEN} />
              <Ionicons name="chevron-forward" size={20} color={GREEN} style={styles.chevron2} />
            </View>
          )}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const GREEN = '#12803D';

const styles = StyleSheet.create({
  track: {
    height: TRACK_H,
    borderRadius: 18,
    backgroundColor: GREEN,
    overflow: 'hidden',
    justifyContent: 'center',
    shadowColor: GREEN,
    shadowOpacity: 0.28,
    shadowRadius: 11,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  label: {
    alignSelf: 'center',
    // Keep the text clear of the knob on narrow phones.
    paddingLeft: KNOB + PAD + 8,
    paddingRight: 12,
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  knob: {
    position: 'absolute',
    left: PAD + 2,
    top: (TRACK_H - KNOB) / 2,
    width: KNOB,
    height: KNOB,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  knobImg: {
    width: 40,
    height: 36,
  },
  chevrons: { flexDirection: 'row', alignItems: 'center' },
  chevron2: { marginLeft: -11 },
  disabled: { opacity: 0.6 },
});
