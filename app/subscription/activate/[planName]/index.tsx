import { Redirect, useLocalSearchParams } from 'expo-router';

// The web app's /subscription/activate/<plan>?is_free_trial=true address opens the Activate screen
export default function ActivateRoute() {
  const { planName, is_free_trial } = useLocalSearchParams<{ planName?: string; is_free_trial?: string }>();
  return (
    <Redirect
      href={{
        pathname: '/(app)/account/activate',
        params: { planName: planName ?? 'basic', ...(is_free_trial ? { is_free_trial } : {}) },
      } as any}
    />
  );
}
