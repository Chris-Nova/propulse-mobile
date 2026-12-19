import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, AppState } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { activateSubscription, refreshBilling, startCheckout, confirmCheckout } from '@/store/slices/billing';
import { BRAND_PURPLE } from '@/constants/authTheme';
import { SettingsShell } from '@/components/settings/SettingsShell';
import { Card, Gap, useSettingsTheme } from '@/components/settings/parts';

const MIN_SEATS = 2;
const MAX_SEATS = 99;
const TRIAL_DAYS = 14;

const money = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;

// The web's /subscription/activate/<plan>[?is_free_trial=true] page. Opened from the "Start Free
// Trial" and "Subscribe" buttons on the plan cards.
export const ActivateScreen = () => {
  const dispatch = useAppDispatch();
  const { theme, accent } = useSettingsTheme();
  const params = useLocalSearchParams<{ planName?: string; is_free_trial?: string }>();
  const { plans, subscription } = useAppSelector((s) => s.account);

  const planName = String(params.planName ?? 'basic');
  const isFreeTrial = params.is_free_trial === 'true';

  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [seats, setSeats] = useState(planName === 'pro' ? MIN_SEATS : 1);
  // A Checkout that was opened and not yet confirmed
  const [pending, setPending] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [notPaidYet, setNotPaidYet] = useState(false);
  const pendingRef = useRef<string | null>(null);
  pendingRef.current = pending;

  const load = useCallback(async () => {
    await dispatch(refreshBilling() as any);
    setLoaded(true);
  }, [dispatch]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const plan = plans.find((p) => p.name === planName);
  // A free trial shows what the trial includes (the web shows the Enterprise plan's features)
  const shown = isFreeTrial ? plans.find((p) => p.name === 'enterprise') ?? plan : plan;
  const isPro = planName === 'pro';
  // The card form only starts a first free trial. Anyone with an ended trial or a plan on record pays
  // through Checkout (the server answers "subscribe via checkout" to the card form for them).
  const viaCheckout = !isFreeTrial && (subscription.is_trial_expired || !!subscription.plan);
  const total = plan ? (isPro ? plan.price * seats : plan.price) : 0;
  const features = Object.values(shown?.features ?? {}) as { text: string; supported?: boolean }[];

  useEffect(() => { setSeats(isPro ? MIN_SEATS : 1); }, [isPro]);

  const finish = () =>
    router.replace(isFreeTrial ? ('/(app)/dashboard' as any) : ('/(app)/account/billing' as any));

  const check = useCallback(async (sessionId: string) => {
    setChecking(true);
    const ok = await dispatch(confirmCheckout(sessionId) as any);
    setChecking(false);
    if (ok) {
      setPending(null);
      setNotPaidYet(false);
      router.replace('/(app)/account/billing' as any);
    } else {
      setNotPaidYet(true);
    }
  }, [dispatch]);

  // Coming back to the app from the browser: ask the server whether the payment went through
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && pendingRef.current) check(pendingRef.current);
    });
    return () => sub.remove();
  }, [check]);

  const submit = async () => {
    if (!plan) return;
    setBusy(true);
    if (viaCheckout) {
      const result = await dispatch(startCheckout(plan.name, seats) as any);
      setBusy(false);
      if (!result) return;
      setPending(result.sessionId);
      setNotPaidYet(false);
      // iOS resolves this when the sheet closes; on Android the app-state listener does the same job
      WebBrowser.openBrowserAsync(result.url).then(() => check(result.sessionId));
      return;
    }
    const result = await dispatch(activateSubscription(plan.name, seats, isFreeTrial) as any);
    setBusy(false);
    if (result === 'saved') finish();
  };

  return (
    <SettingsShell title={isFreeTrial ? 'Activate Free Trial' : 'Activate Subscription'}>
      {!loaded || !plan ? (
        loaded ? (
          <Text style={{ color: theme.muted, fontSize: 13, textAlign: 'center', marginTop: 24 }}>
            That plan couldn’t be found. Please go back and choose a plan again.
          </Text>
        ) : (
          <ActivityIndicator color={accent} style={{ marginTop: 24 }} />
        )
      ) : (
        <>
          <Text style={{ color: theme.text, fontSize: 17, fontWeight: '700', lineHeight: 24 }}>
            {isFreeTrial
              ? `Provide your card details to begin your ${TRIAL_DAYS}-day free trial.`
              : viaCheckout
                ? 'Your free trial has ended. Subscribe to keep going.'
                : 'Provide your card details to make payment.'}
          </Text>

          <View style={{ marginTop: 12, gap: 8 }}>
            <View style={styles.note}>
              <Ionicons name="checkmark-circle" size={16} color={theme.palette.mint.icon} style={{ marginTop: 1 }} />
              <Text style={{ flex: 1, color: theme.text, fontSize: 13, lineHeight: 19 }}>
                {isFreeTrial
                  ? `Your card is saved securely with Stripe to start your ${plan.display_name} free trial.`
                  : viaCheckout
                    ? `You’ll be charged ${money(total)} / month for the ${plan.display_name} plan on Stripe’s secure checkout page.`
                    : `You’ll be charged ${money(total)} for the ${plan.display_name} plan.`}
              </Text>
            </View>
            <View style={styles.note}>
              <Ionicons name="checkmark-circle" size={16} color={theme.palette.mint.icon} style={{ marginTop: 1 }} />
              <Text style={{ flex: 1, color: theme.text, fontSize: 13, lineHeight: 19 }}>You can cancel anytime.</Text>
            </View>
          </View>

          <Gap h={18} />
          <Text style={{ color: theme.text, fontSize: 15, fontWeight: '700', marginBottom: 10 }}>What you get</Text>
          <Card style={styles.cardPad}>
            <Text style={{ color: theme.text, fontSize: 16, fontWeight: '700' }}>{shown?.display_name}</Text>
            <View style={{ marginTop: 10, gap: 8 }}>
              {features.map((f, i) => (
                <View key={i} style={styles.note}>
                  <Ionicons
                    name={f.supported ? 'checkmark-circle' : 'close-circle-outline'}
                    size={16}
                    color={f.supported ? theme.palette.mint.icon : theme.muted}
                    style={{ marginTop: 1 }}
                  />
                  <Text style={{ flex: 1, fontSize: 12.5, color: f.supported ? theme.text : theme.muted }}>{f.text}</Text>
                </View>
              ))}
            </View>
          </Card>

          {isPro && (
            <>
              <Gap />
              <Card style={styles.cardPad}>
                <Text style={{ color: theme.muted, fontSize: 12.5, lineHeight: 18, marginBottom: 12 }}>
                  The Pro plan is priced per user. Choose how many users to subscribe for
                  {isFreeTrial ? ' when your trial is over' : ''}. Minimum of {MIN_SEATS} users.
                </Text>
                <View style={styles.seatRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: theme.text, fontSize: 13, fontWeight: '600' }}>Users</Text>
                    <Text style={{ color: theme.muted, fontSize: 11.5 }}>{money(total)} / month</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setSeats((n) => Math.max(MIN_SEATS, n - 1))}
                    disabled={seats <= MIN_SEATS}
                    style={[styles.stepBtn, { borderColor: theme.cardBorder, opacity: seats <= MIN_SEATS ? 0.4 : 1 }]}
                    accessibilityLabel="Fewer users"
                  >
                    <Ionicons name="remove" size={18} color={theme.text} />
                  </TouchableOpacity>
                  <Text style={{ color: theme.text, fontSize: 16, fontWeight: '700', minWidth: 28, textAlign: 'center' }}>{seats}</Text>
                  <TouchableOpacity
                    onPress={() => setSeats((n) => Math.min(MAX_SEATS, n + 1))}
                    disabled={seats >= MAX_SEATS}
                    style={[styles.stepBtn, { borderColor: theme.cardBorder, opacity: seats >= MAX_SEATS ? 0.4 : 1 }]}
                    accessibilityLabel="More users"
                  >
                    <Ionicons name="add" size={18} color={theme.text} />
                  </TouchableOpacity>
                </View>
              </Card>
            </>
          )}

          <TouchableOpacity
            onPress={submit}
            disabled={busy}
            activeOpacity={0.85}
            style={[styles.btn, { backgroundColor: BRAND_PURPLE, opacity: busy ? 0.6 : 1 }]}
            accessibilityRole="button"
          >
            {busy ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '600' }}>
                {isFreeTrial ? 'Start Free Trial' : `Proceed to Pay ${money(total)}`}
              </Text>
            )}
          </TouchableOpacity>
          <View style={styles.secure}>
            <Ionicons name="lock-closed-outline" size={12} color={theme.muted} />
            <Text style={{ color: theme.muted, fontSize: 11.5 }}>Card details are handled securely by Stripe.</Text>
          </View>

          {!!pending && (
            <>
              <Gap />
              <Card style={styles.cardPad}>
                <Text style={{ color: theme.text, fontSize: 15, fontWeight: '700' }}>Finishing your payment</Text>
                <Text style={{ color: theme.muted, fontSize: 12.5, lineHeight: 18, marginTop: 6 }}>
                  {checking
                    ? 'Confirming your payment…'
                    : notPaidYet
                      ? 'We haven’t received a payment yet. If you’ve just paid, give it a moment and check again.'
                      : 'Once you’ve paid in the browser, come back here. We’ll confirm it automatically.'}
                </Text>
                <TouchableOpacity
                  onPress={() => pending && check(pending)}
                  disabled={checking}
                  style={[styles.btn, { backgroundColor: BRAND_PURPLE, marginTop: 14, opacity: checking ? 0.6 : 1 }]}
                >
                  {checking ? <ActivityIndicator color="#FFFFFF" /> : <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '600' }}>Check payment</Text>}
                </TouchableOpacity>
              </Card>
            </>
          )}
        </>
      )}
    </SettingsShell>
  );
};

const styles = StyleSheet.create({
  cardPad: { paddingVertical: 16 },
  note: { flexDirection: 'row', gap: 8 },
  seatRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepBtn: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  btn: { height: 46, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginTop: 22 },
  secure: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 10 },
});
