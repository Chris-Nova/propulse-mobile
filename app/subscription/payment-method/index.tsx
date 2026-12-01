import { Redirect } from 'expo-router';

// The web app's /subscription/payment-method address (e.g. from an old link) opens the
// Payment Methods screen
export default function PaymentMethodRoute() {
  return <Redirect href={'/(app)/account/payment-methods' as any} />;
}
