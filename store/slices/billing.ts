import { AppDispatch, store } from '@/store';
import { Fetch } from '@/utils/api';
import { startAsyncAction, endAsyncAction } from '@/store/reducers/asyncActions';
import { showFeedback } from '@/store/reducers/feedback';
import { fetchSubscription, fetchSubscriptionPlans, fetchSubscriptionQuota } from '@/store/slices/teams';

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
  ]);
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
// Stripe subscription; anyone else subscribes through Checkout.
export const changePlan = (planName: string, isUpgrade: boolean, seats = 1) => async (dispatch: AppDispatch) => {
  dispatch(startAsyncAction('updateSubscriptionPlan'));

  const { success, message } = await Fetch({
    path: '/subscription',
    method: 'PUT',
    body: { plan_name: planName, is_upgrade: isUpgrade, quantity: seats },
  });

  dispatch(finishAsyncAction({
    feedbackType: 'notification',
    target: 'updateSubscriptionPlan',
    success,
    message: success ? 'Your plan has been updated.' : message,
  }) as any);

  if (success) await dispatch(refreshBilling() as any);
  return success;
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
