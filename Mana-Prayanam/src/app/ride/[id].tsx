import { Stack, useLocalSearchParams } from 'expo-router';
import { useSession } from '@/auth/session';
import { LiveRideScreen } from '@/screens/live-ride-screen';
import { RideScreen } from '@/screens/rides-screen';

/** Riders get the live ride flow (searching → driver → trip → pay → rate); drivers get their controls. */
export default function RideRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useSession();
  if (session?.user.role === 'driver' || !id) return <RideScreen />;
  return (
    <>
      <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
      <LiveRideScreen rideId={String(id)} />
    </>
  );
}
