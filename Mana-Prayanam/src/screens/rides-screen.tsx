import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { getRideDetails, listRides, markArrived, rideHistory, updateRide } from '@/api/rides';
import { errorMessage } from '@/api/client';
import { useSession } from '@/auth/session';
import { Button, Card, Feedback, Field, Label, Screen } from '@/components/ridego-ui';
import { RideCard, statusLabel } from '@/components/ride-card';
import { useFocusedData } from '@/hooks/use-focused-data';

export function RidesScreen() {
  const { authenticated } = useSession();
  const load = useCallback(() => authenticated(listRides), [authenticated]);
  const { data, error, refresh } = useFocusedData(load);
  return <Screen title="My rides">
    <Feedback error={error} loading={!data} />
    {data?.length === 0 && <Label muted>No rides yet.</Label>}
    {data?.map((ride) => <RideCard key={ride.id} ride={ride} status={ride.status}>
      <Button label="View ride" secondary onPress={() => router.push({ pathname: '/ride/[id]', params: { id: ride.id } })} />
    </RideCard>)}
    <Button label="Refresh rides" secondary onPress={refresh} />
  </Screen>;
}

export function RideScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { authenticated, session } = useSession();
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [otp, setOtp] = useState('');
  const load = useCallback(() => authenticated(async (token) => {
    const rides = await listRides(token);
    const ride = rides.find((item) => item.id === id);
    if (!ride) throw new Error('Ride not found.');
    const [history, details] = await Promise.all([rideHistory(token, ride.id), getRideDetails(token, ride.id)]);
    return { ride, history, details };
  }), [authenticated, id]);
  const { data, error, refresh } = useFocusedData(load, 10000);
  const driver = session?.user.role === 'driver';

  async function run(action: (token: string) => Promise<unknown>) {
    if (!data) return;
    setBusy(true);
    setActionError('');
    try {
      await authenticated(action);
    } catch (cause) {
      setActionError(errorMessage(cause));
    } finally {
      refresh();
      setBusy(false);
    }
  }

  const status = data?.ride.status;
  const arrived = !!data?.details.ride.arrivedAt;
  return <Screen title="Ride details">
    <Feedback error={actionError || error} loading={!data || busy} />
    {data && <>
      <RideCard ride={data.ride} status={status}>
        {driver && status === 'accepted' && !arrived &&
          <Button label="I've arrived at pickup" disabled={busy} onPress={() => run((t) => markArrived(t, data.ride.id))} />}
        {driver && status === 'accepted' && <>
          <Field
            label="Rider's 4-digit OTP"
            value={otp}
            onChangeText={(v) => setOtp(v.replace(/\D/g, '').slice(0, 4))}
            keyboardType="number-pad"
            maxLength={4}
            placeholder="Ask the rider for the code"
          />
          <Button label="Start ride" disabled={busy || otp.length !== 4}
            onPress={() => run((t) => updateRide(t, data.ride.id, 'in_progress', otp))} />
        </>}
        {driver && status === 'in_progress' &&
          <Button label="Complete ride" disabled={busy} onPress={() => run((t) => updateRide(t, data.ride.id, 'completed'))} />}
        {(status === 'accepted' || status === 'requested') &&
          <Button label="Cancel ride" secondary disabled={busy} onPress={() => run((t) => updateRide(t, data.ride.id, 'cancelled'))} />}
      </RideCard>
      {driver && data.details.ride.payableInr != null && <Card>
        <Label>Collect from rider</Label>
        <Label muted>
          ₹{data.details.ride.payableInr}{data.details.ride.paymentMethod ? ` · ${data.details.ride.paymentMethod.toUpperCase()}` : ''}
          {data.details.ride.paidAt ? ' · rider marked paid' : ''}
        </Label>
      </Card>}
      <Card>
        <Label>Status history</Label>
        {data.history.map((event, index) => <Label key={index} muted>
          {statusLabel[event.status]} · {new Date(event.created_at).toLocaleString()}
        </Label>)}
        {arrived && <Label muted>Arrived at pickup · {new Date(data.details.ride.arrivedAt!).toLocaleString()}</Label>}
      </Card>
    </>}
    <Button label="Refresh status" secondary onPress={refresh} />
  </Screen>;
}
