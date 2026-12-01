import { Redirect } from 'expo-router';

// Replaced by the Billing screen
export default function Legacy() {
  return <Redirect href={'/(app)/account/billing' as any} />;
}
