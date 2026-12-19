// Loads Stripe's native module only when a card is actually being added, so a build or an Expo Go
// that lacks the module cannot break the rest of the app at start-up.
type StripeModule = typeof import('@stripe/stripe-react-native');

let cached: StripeModule | null | undefined;
let initialisedKey: string | undefined;

export const getStripe = (): StripeModule | null => {
  if (cached !== undefined) return cached;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    cached = require('@stripe/stripe-react-native') as StripeModule;
  } catch {
    cached = null;
  }
  return cached;
};

export const STRIPE_PUBLISHABLE_KEY = process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? '';
console.log('=========================================', process.env);

// Safe to call before every use; Stripe is only initialised once per key.
export const ensureStripeReady = async (): Promise<StripeModule | null> => {
  const stripe = getStripe();
  if (!stripe || !STRIPE_PUBLISHABLE_KEY) return null;
  if (initialisedKey !== STRIPE_PUBLISHABLE_KEY) {
    await stripe.initStripe({ publishableKey: STRIPE_PUBLISHABLE_KEY });
    initialisedKey = STRIPE_PUBLISHABLE_KEY;
  }
  return stripe;
};
