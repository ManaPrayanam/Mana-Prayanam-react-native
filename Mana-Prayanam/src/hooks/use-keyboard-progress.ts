import { useEffect } from 'react';
import { Keyboard, Platform } from 'react-native';
import { Easing, useSharedValue, withTiming } from 'react-native-reanimated';

const timing = { duration: 280, easing: Easing.out(Easing.cubic) };

/**
 * 0 when the keypad is closed, 1 when it is open, animating in step with the keypad.
 * Screens use it to shrink their heading and fold pictures away while the user types.
 */
export function useKeyboardProgress() {
  const progress = useSharedValue(0);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => {
      progress.value = withTiming(1, timing);
    });
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => {
      progress.value = withTiming(0, timing);
    });
    return () => { show.remove(); hide.remove(); };
  }, [progress]);
  return progress;
}
