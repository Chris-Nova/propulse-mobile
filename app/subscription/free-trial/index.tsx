import { Redirect } from 'expo-router';

// Same as the web's "Activate Free Trial" link: /subscription/activate/basic?is_free_trial=true
export default function FreeTrialRoute() {
  return (
    <Redirect
      href={{
        pathname: '/(app)/account/activate',
        params: { planName: 'basic', is_free_trial: 'true' },
      } as any}
    />
  );
}
