import { AppDispatch, store } from '@/store';
import { Fetch } from '@/utils/api';
import { startAsyncAction, endAsyncAction } from '@/store/reducers/asyncActions';
import { showFeedback } from '@/store/reducers/feedback';
import { setPaymentMethods, setInvoices } from '@/store/reducers/account';
import { BRAND_PURPLE } from '@/constants/authTheme';
import { ensureStripeReady, STRIPE_PUBLISHABLE_KEY } from '@/utils/stripe';
import { PaymentMethod, Invoice } from '@/types';
import {
  fetchSubscription, fetchSubscriptionPlans, fetchSubscriptionQuota, fetchUserProfile,
} from '@/store/slices/teams';

const finishAsyncAction = (payload: any) => (dispatch: AppDispatch) => {
  if (payload.feedbackType) {
    const type = payload.success ? 'success' : 'error';
    dispatch(showFeedback({ ...payload, type }));
  }
  dispatch(endAsyncAction(payload));
};

// Where Stripe sends the person after paying or cancelling. They close the browser and come back
// to the app, which then asks the server whether the payment went through.
const WEB_URL = 'https://app.getpropulse.app';
export const CHECKOUT_SUCCESS_URL = `${WEB_URL}/dashboard/account?checkout=success`;
export const CHECKOUT_CANCEL_URL = `${WEB_URL}/dashboard/account?checkout=cancelled`;

const toast = (message: string, type: 'success' | 'error' | 'info') => (dispatch: AppDispatch) =>
  dispatch(showFeedback({ feedbackType: 'notification', type, message } as any));

// Subscription, plans and usage, together
export const refreshBilling = () => async (dispatch: AppDispatch) => {
  await Promise.all([
    dispatch(fetchSubscription() as any),
    dispatch(fetchSubscriptionPlans() as any),
    dispatch(fetchSubscriptionQuota() as any),
    dispatch(fetchPaymentMethods() as any),
  ]);
};

// ─── Payment methods and billing history ───────────────────

// Saved cards. A company with no billing profile yet answers "billing_setup_required", which just
// means there are no cards, so it is not shown as an error.
export const fetchPaymentMethods = () => async (dispatch: AppDispatch) => {
  dispatch(startAsyncAction('fetchPaymentMethods'));

  const { success, message, data, code } = await Fetch({ path: '/payment/subscription/payment-methods' });
  const none = !success && code === 'billing_setup_required';

  dispatch(finishAsyncAction({ target: 'fetchPaymentMethods', success: success || none, message }) as any);

  if (success && Array.isArray(data)) dispatch(setPaymentMethods(data as PaymentMethod[]));
  else if (none) dispatch(setPaymentMethods([]));
  return success || none;
};

// Stripe invoices, newest first
export const fetchBillingHistory = () => async (dispatch: AppDispatch) => {
  dispatch(startAsyncAction('fetchSubscriptionHistory'));

  const { success, message, data, code } = await Fetch({ path: '/payment/subscription/history' });
  const none = !success && code === 'billing_setup_required';

  dispatch(finishAsyncAction({ target: 'fetchSubscriptionHistory', success: success || none, message }) as any);

  if (success && Array.isArray(data)) dispatch(setInvoices(data as Invoice[]));
  else if (none) dispatch(setInvoices([]));
  return success || none;
};

export type AddCardResult = 'saved' | 'cancelled' | 'failed';

type CardStep =
  | { ok: true; customerId: string; paymentMethodId: string }
  | { ok: false; result: 'cancelled' | 'failed' };

// The card step shared by "add a payment method" and "start a free trial":
//   1. POST /payment/setup  → a Stripe SetupIntent for this company's customer
//   2. Stripe's payment sheet → the person enters the card (nothing is charged here)
//   3. Read the saved card's id back from the confirmed SetupIntent
const collectCard = (submitLabel: string) => async (dispatch: AppDispatch): Promise<CardStep> => {
  const fail = (message: string): CardStep => {
    dispatch(toast(message, 'error'));
    return { ok: false, result: 'failed' };
  };

  if (!STRIPE_PUBLISHABLE_KEY) {
    return fail('Card payments are not set up in this build (EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY is missing).');
  }

  const stripe = await ensureStripeReady();
  if (!stripe) {
    return fail('Adding a card isn’t available in this version of the app. Please update the app and try again.');
  }

  dispatch(startAsyncAction('createSetupIntent'));
  const setup = await Fetch({ path: '/payment/setup', method: 'POST' });
  dispatch(finishAsyncAction({ target: 'createSetupIntent', success: setup.success, message: setup.message }) as any);

  const clientSecret: string | undefined = setup.data?.client_secret;
  const customerId: string | undefined = setup.data?.customer?.id;
  if (!setup.success || !clientSecret || !customerId) {
    return fail(setup.message || 'We couldn’t start the card form. Please try again.');
  }

  const init = await stripe.initPaymentSheet({
    merchantDisplayName: 'ProPulse',
    setupIntentClientSecret: clientSecret,
    returnURL: 'propulse://stripe-redirect',
    primaryButtonLabel: submitLabel,
    appearance: { colors: { primary: BRAND_PURPLE } },
  });
  if (init.error) return fail(init.error.message || 'We couldn’t open the card form. Please try again.');

  const sheet = await stripe.presentPaymentSheet();
  if (sheet.error) {
    if (sheet.error.code === stripe.PaymentSheetError.Canceled) return { ok: false, result: 'cancelled' };
    return fail(sheet.error.message || 'Your card could not be saved. Please try again.');
  }

  // The sheet does not hand back the card, so read it from the confirmed SetupIntent
  const intent = await stripe.retrieveSetupIntent(clientSecret);
  const paymentMethodId = intent.setupIntent?.paymentMethodId;
  if (intent.error || !paymentMethodId) {
    return fail(intent.error?.message || 'Your card was entered but could not be confirmed. Please try again.');
  }

  return { ok: true, customerId, paymentMethodId };
};

// Adds a card, or replaces the one on file (the web's Payment Method page):
// the card step above, then PUT /payment/subscription makes it the default.
export const addPaymentMethod = () => async (dispatch: AppDispatch): Promise<AddCardResult> => {
  const card: CardStep = await dispatch(collectCard('Save card') as any);
  if (!card.ok) return card.result;

  dispatch(startAsyncAction('updatePaymentMethod'));
  const saved = await Fetch({
    path: '/payment/subscription',
    method: 'PUT',
    body: { customer_id: card.customerId, payment_method: card.paymentMethodId },
  });
  dispatch(finishAsyncAction({ target: 'updatePaymentMethod', success: saved.success, message: saved.message }) as any);

  if (!saved.success) {
    dispatch(toast(saved.message || 'Your card could not be saved. Please try again.', 'error'));
    return 'failed';
  }

  // The server now has a card on file: refresh what the screens read it from
  await Promise.all([
    dispatch(fetchPaymentMethods() as any),
    dispatch(fetchSubscription() as any),
    dispatch(fetchUserProfile() as any),
  ]);
  dispatch(toast('Payment method saved.', 'success'));
  return 'saved';
};

// The web's /subscription/activate/<plan> page ("Start Free Trial" on the plan cards): the card step,
// then POST /payment/subscription with the plan and seats, as the web sends them.
export const activateSubscription = (planName: string, seats: number, isFreeTrial: boolean) => async (
  dispatch: AppDispatch
): Promise<AddCardResult> => {
  const card: CardStep = await dispatch(collectCard(isFreeTrial ? 'Start free trial' : 'Subscribe') as any);
  if (!card.ok) return card.result;

  dispatch(startAsyncAction('createSubscription'));
  const { success, message } = await Fetch({
    path: '/payment/subscription',
    method: 'POST',
    body: {
      payment_method: card.paymentMethodId,
      customer_id: card.customerId,
      quantity: seats,
      plan_name: planName,
    },
  });
  dispatch(finishAsyncAction({ target: 'createSubscription', success, message }) as any);

  if (!success) {
    dispatch(toast(message || 'We couldn’t start your subscription. Please try again.', 'error'));
    return 'failed';
  }

  await Promise.all([
    dispatch(refreshBilling() as any),
    dispatch(fetchUserProfile() as any),
  ]);
  dispatch(toast(isFreeTrial ? 'Your free trial has started.' : 'Your subscription is active. Thank you!', 'success'));
  return 'saved';
};

// Step 1 of subscribing: ask the server for a Stripe Checkout page. Returns what the screen needs to
// open it, or null if the server said no (the reason is shown).
export const startCheckout = (planName: string, seats = 1) => async (dispatch: AppDispatch) => {
  dispatch(startAsyncAction('createPaymentIntent'));

  const { success, message, data } = await Fetch({
    path: '/payment-intent',
    method: 'POST',
    body: {
      plan_name: planName,
      success_url: CHECKOUT_SUCCESS_URL,
      cancel_url: CHECKOUT_CANCEL_URL,
      // Only the Pro plan is priced per seat
      ...(planName === 'pro' ? { user_count: seats } : {}),
    },
  });

  dispatch(finishAsyncAction({
    feedbackType: success ? undefined : 'notification',
    target: 'createPaymentIntent',
    success,
    message,
  }) as any);

  if (!success || !data?.url || !data?.checkout_session_id) return null;
  return { url: data.url as string, sessionId: data.checkout_session_id as string };
};

// Step 2: after the browser is closed, ask the server whether that checkout was paid. Safe to call
// more than once (the server answers "already processed"). Returns true once the plan is active.
export const confirmCheckout = (sessionId: string) => async (dispatch: AppDispatch) => {
  dispatch(startAsyncAction('createSubscription'));

  const { success, message } = await Fetch({
    path: `/subscription/payment/${sessionId}`,
    method: 'POST',
  });

  dispatch(finishAsyncAction({ target: 'createSubscription', success, message }) as any);

  // The webhook may already have activated the plan, so look at the subscription itself
  await dispatch(refreshBilling() as any);
  const subscription = store.getState().account.subscription;
  const active = subscription.status === 'active' && !subscription.is_trial;

  if (success || active) {
    dispatch(toast('Your subscription is active. Thank you!', 'success'));
    return true;
  }
  return false;
};

// Switch between plans for someone who already pays. The server only allows this once there is a
// Stripe subscription; anyone else subscribes through Checkout. "needs_card" means the server asked
// for a payment method first (the web sends the person to its payment-method page for this).
export type ChangePlanResult = 'done' | 'needs_card' | 'failed';

export const changePlan = (planName: string, isUpgrade: boolean, seats = 1) => async (
  dispatch: AppDispatch
): Promise<ChangePlanResult> => {
  dispatch(startAsyncAction('updateSubscriptionPlan'));

  const { success, message, code } = await Fetch({
    path: '/subscription',
    method: 'PUT',
    body: { plan_name: planName, is_upgrade: isUpgrade, quantity: seats },
  });

  const needsCard = !success && code === 'billing_setup_required';

  dispatch(finishAsyncAction({
    feedbackType: needsCard ? undefined : 'notification',
    target: 'updateSubscriptionPlan',
    success,
    message: success ? 'Your plan has been updated.' : message,
  }) as any);

  if (success) {
    await dispatch(refreshBilling() as any);
    return 'done';
  }
  return needsCard ? 'needs_card' : 'failed';
};

export const acceptTeamInvite = (inviteId: string) => async (dispatch: AppDispatch) => {
  dispatch(startAsyncAction('acceptTeamInvite'));

  const { success, message, data } = await Fetch({
    path: '/teams/accept-invite',
    method: 'POST',
  });

  dispatch(finishAsyncAction({
    feedbackType: 'notification',
    target: 'acceptTeamInvite',
    success,
    message,
  }) as any);

  return { success, data };
};

export const fetchTeamInvite = (inviteId: string) => async (dispatch: AppDispatch) => {
  dispatch(startAsyncAction('fetchTeamInvite'));

  const { success, message, data } = await Fetch({
    path: `/teams/invite/${inviteId}`,
    removeToken: true,
  });

  dispatch(finishAsyncAction({ target: 'fetchTeamInvite', success, message }) as any);

  return data;
};
