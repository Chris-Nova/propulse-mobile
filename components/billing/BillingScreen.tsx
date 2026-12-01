import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Alert, Linking, AppState,
} from 'react-native';
import { useFocusEffect, router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { refreshBilling, startCheckout, confirmCheckout, changePlan } from '@/store/slices/billing';
import { Plan, PlanQuota, PaymentMethod } from '@/types';
import { BRAND_PURPLE } from '@/constants/authTheme';
import { formatLong } from '@/utils/format';
import { SettingsShell } from '@/components/settings/SettingsShell';
import { Card, Gap, useSettingsTheme } from '@/components/settings/parts';

const SALES_URL = 'mailto:info@getpropulse.app?subject=ProPulse%20Enterprise%20plan';
const ORDER = ['basic', 'pro', 'enterprise'];
const rank = (name?: string) => ORDER.indexOf(name ?? '');
const MIN_SEATS = 2;
const MAX_SEATS = 99;
const COLLAPSED_FEATURES = 6;

const money = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;

const formatBytes = (bytes: number) => {
  if (!bytes) return '0 MB';
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb >= 10 ? Math.round(gb) : gb.toFixed(1)} GB`;
  const mb = bytes / 1024 ** 2;
  return `${mb >= 10 ? Math.round(mb) : mb.toFixed(1)} MB`;
};

const daysUntil = (iso?: string) =>
  iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000)) : 0;

// ─── Usage ─────────────────────────────────────────────────

const UsageRow = ({
  label, used, allocated, format = (n: number) => String(n),
}: { label: string; used: number; allocated: number | 'unlimited'; format?: (n: number) => string }) => {
  const { theme, accent } = useSettingsTheme();
  const unlimited = allocated === 'unlimited';
  const ratio = unlimited || !allocated ? 0 : Math.min(1, used / allocated);
  const color = ratio >= 0.9 ? theme.palette.pink.icon : ratio >= 0.75 ? theme.palette.amber.icon : accent;
  return (
    <View style={styles.usageRow}>
      <View style={styles.usageHead}>
        <Text style={{ color: theme.text, fontSize: 13, fontWeight: '600' }}>{label}</Text>
        <Text style={{ color: theme.muted, fontSize: 12 }}>
          {format(used)} / {unlimited ? 'Unlimited' : format(allocated as number)}
        </Text>
      </View>
      {!unlimited && (
        <View style={[styles.track, { backgroundColor: theme.divider }]}>
          <View style={{ width: `${ratio * 100}%`, height: 6, borderRadius: 3, backgroundColor: color }} />
        </View>
      )}
    </View>
  );
};

const Usage = ({ quota }: { quota: PlanQuota }) => {
  const { theme } = useSettingsTheme();
  const projects = quota.active_projects;
  return (
    <Card style={styles.cardPad}>
      <Text style={[styles.cardTitle, { color: theme.text }]}>Usage</Text>
      <UsageRow
        label={projects.is_monthly ? 'Active projects this month' : 'Active projects'}
        used={projects.used}
        allocated={projects.allocated}
      />
      <UsageRow label="Storage" used={quota.storage.used} allocated={quota.storage.allocated} format={formatBytes} />
      <UsageRow label="Admin users" used={quota.users.admin.used} allocated={quota.users.admin.allocated} />
    </Card>
  );
};

// ─── Payment method ────────────────────────────────────────

const PAYMENT_METHODS_ROUTE = '/(app)/account/payment-methods' as any;

const brandLabel = (brand?: string | null) =>
  brand ? brand.charAt(0).toUpperCase() + brand.slice(1).replace('_', ' ') : 'Card';

const PaymentCard = ({
  method, hasCard, hasPlan,
}: { method?: PaymentMethod; hasCard: boolean; hasPlan: boolean }) => {
  const { theme, accent } = useSettingsTheme();
  const exp = method?.exp_month && method?.exp_year
    ? `${String(method.exp_month).padStart(2, '0')}/${String(method.exp_year).slice(-2)}`
    : '';
  return (
    <Card style={styles.cardPad}>
      <View style={styles.planHead}>
        <View style={[styles.statusIcon, { backgroundColor: hasCard || !hasPlan ? theme.palette.lavender.bg : theme.palette.amber.bg }]}>
          <Ionicons
            name="card-outline"
            size={22}
            color={hasCard || !hasPlan ? theme.palette.lavender.icon : theme.palette.amber.icon}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: theme.text, fontSize: 15, fontWeight: '700' }}>
            {hasCard || !hasPlan ? 'Payment method' : 'Payment method required'}
          </Text>
          <Text style={{ color: theme.muted, fontSize: 12.5, lineHeight: 18, marginTop: 2 }}>
            {hasCard
              ? method
                ? `${brandLabel(method.brand)} •••• ${method.last4 ?? '----'}${exp ? ` · Expires ${exp}` : ''}`
                : 'A card is on file.'
              : hasPlan
                ? 'Add a payment method to avoid restriction to subscription benefits.'
                : 'Add a card now so your subscription can be billed when you choose a plan.'}
          </Text>
        </View>
      </View>
      <TouchableOpacity
        onPress={() => router.push(PAYMENT_METHODS_ROUTE)}
        activeOpacity={0.85}
        style={[
          styles.btn,
          hasCard ? { borderWidth: 1.5, borderColor: BRAND_PURPLE } : { backgroundColor: BRAND_PURPLE },
        ]}
        accessibilityRole="button"
      >
        <Text style={{ color: hasCard ? accent : '#FFFFFF', fontSize: 15, fontWeight: '600' }}>
          {hasCard ? 'Payment methods & history' : 'Add Payment Method'}
        </Text>
      </TouchableOpacity>
    </Card>
  );
};

// ─── Plans ─────────────────────────────────────────────────

type Action =
  | { kind: 'current' }
  | { kind: 'contact' }
  | { kind: 'trial'; label: string }
  | { kind: 'checkout'; label: string }
  | { kind: 'change'; label: string; isUpgrade: boolean }
  | { kind: 'none' };

const PlanCard = ({
  plan, action, seats, onSeats, busy, onPress,
}: {
  plan: Plan; action: Action; seats: number; onSeats: (n: number) => void; busy: boolean; onPress: () => void;
}) => {
  const { theme, accent } = useSettingsTheme();
  const [open, setOpen] = useState(false);
  const features = Object.values(plan.features ?? {}) as { text: string; supported?: boolean; in_development?: boolean }[];
  const shown = open ? features : features.slice(0, COLLAPSED_FEATURES);
  const perSeat = plan.billing_unit === 'per_seat';
  const buys = action.kind === 'checkout' || action.kind === 'change';
  const hasButton = buys || action.kind === 'trial';
  const total = perSeat ? plan.price * seats : plan.price;

  return (
    <Card style={[styles.cardPad, action.kind === 'current' && { borderColor: accent, borderWidth: 1.5 }]}>
      <View style={styles.planHead}>
        <Text style={{ color: theme.text, fontSize: 18, fontWeight: '700', flex: 1 }}>{plan.display_name}</Text>
        {action.kind === 'current' && (
          <View style={[styles.chip, { backgroundColor: theme.palette.lavender.bg }]}>
            <Text style={{ color: theme.palette.lavender.icon, fontSize: 11, fontWeight: '700' }}>Current plan</Text>
          </View>
        )}
      </View>
      <Text style={{ color: theme.text, marginTop: 4 }}>
        <Text style={{ fontSize: 24, fontWeight: '700' }}>{money(plan.price)}</Text>
        <Text style={{ color: theme.muted, fontSize: 12.5 }}>{perSeat ? ' / user / month' : ' / month'}</Text>
      </Text>

      <View style={{ marginTop: 12, gap: 8 }}>
        {shown.map((f, i) => (
          <View key={i} style={styles.feature}>
            <Ionicons
              name={f.supported ? 'checkmark-circle' : 'close-circle-outline'}
              size={16}
              color={f.supported ? theme.palette.mint.icon : theme.muted}
              style={{ marginTop: 1 }}
            />
            <Text style={{ flex: 1, fontSize: 12.5, color: f.supported ? theme.text : theme.muted }}>
              {f.text}
              {f.in_development ? '  (coming soon)' : ''}
            </Text>
          </View>
        ))}
      </View>
      {features.length > COLLAPSED_FEATURES && (
        <TouchableOpacity onPress={() => setOpen((o) => !o)} style={{ marginTop: 10 }} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Text style={{ color: accent, fontSize: 12.5, fontWeight: '600' }}>
            {open ? 'Show fewer features' : `Show all ${features.length} features`}
          </Text>
        </TouchableOpacity>
      )}

      {perSeat && buys && (
        <View style={[styles.seatRow, { borderTopColor: theme.divider }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: theme.text, fontSize: 13, fontWeight: '600' }}>Users</Text>
            <Text style={{ color: theme.muted, fontSize: 11.5 }}>
              {money(total)} / month · minimum {MIN_SEATS}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => onSeats(Math.max(MIN_SEATS, seats - 1))}
            disabled={seats <= MIN_SEATS}
            style={[styles.stepBtn, { borderColor: theme.cardBorder, opacity: seats <= MIN_SEATS ? 0.4 : 1 }]}
            accessibilityLabel="Fewer users"
          >
            <Ionicons name="remove" size={18} color={theme.text} />
          </TouchableOpacity>
          <Text style={{ color: theme.text, fontSize: 16, fontWeight: '700', minWidth: 28, textAlign: 'center' }}>{seats}</Text>
          <TouchableOpacity
            onPress={() => onSeats(Math.min(MAX_SEATS, seats + 1))}
            disabled={seats >= MAX_SEATS}
            style={[styles.stepBtn, { borderColor: theme.cardBorder, opacity: seats >= MAX_SEATS ? 0.4 : 1 }]}
            accessibilityLabel="More users"
          >
            <Ionicons name="add" size={18} color={theme.text} />
          </TouchableOpacity>
        </View>
      )}

      {(hasButton || action.kind === 'contact') && (
        <TouchableOpacity
          onPress={onPress}
          disabled={busy}
          activeOpacity={0.85}
          style={[
            styles.btn,
            action.kind === 'contact'
              ? { borderWidth: 1.5, borderColor: BRAND_PURPLE }
              : { backgroundColor: BRAND_PURPLE },
            { opacity: busy ? 0.6 : 1 },
          ]}
          accessibilityRole="button"
        >
          {busy ? (
            <ActivityIndicator color={action.kind === 'contact' ? BRAND_PURPLE : '#FFFFFF'} />
          ) : (
            <Text style={{ color: action.kind === 'contact' ? accent : '#FFFFFF', fontSize: 15, fontWeight: '600' }}>
              {action.kind === 'contact' ? 'Contact sales' : action.label}
            </Text>
          )}
        </TouchableOpacity>
      )}
    </Card>
  );
};

// ─── Screen ────────────────────────────────────────────────

export const BillingScreen = () => {
  const dispatch = useAppDispatch();
  const { theme, accent } = useSettingsTheme();
  const { subscription, plans, quota, paymentMethods, user } = useAppSelector((s) => s.account);

  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [seats, setSeats] = useState(MIN_SEATS);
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

  const check = useCallback(async (sessionId: string) => {
    setChecking(true);
    const ok = await dispatch(confirmCheckout(sessionId) as any);
    setChecking(false);
    if (ok) {
      setPending(null);
      setNotPaidYet(false);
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

  const sorted = [...plans].sort((a, b) => rank(a.name) - rank(b.name));
  const plan = subscription.plan;
  const onTrial = subscription.status === 'trialing' && !subscription.is_trial_expired;
  const paid = subscription.status === 'active' && !subscription.is_trial;
  const hasPlan = !!plan && (onTrial || paid);
  const cancelled = subscription.status === 'cancelled';
  const hasQuota = hasPlan && (quota.active_projects.allocated !== 0 || quota.storage.allocated !== 0);
  // A card is on file when the server says so, or when its list of cards is not empty
  const defaultCard = paymentMethods?.find((m) => m.is_default) ?? paymentMethods?.[0];
  const hasCard = !!user?.stripe_payment_method || !!defaultCard;

  const actionFor = (p: Plan): Action => {
    if (paid && plan?.name === p.name) return { kind: 'current' };
    if (p.name === 'enterprise') return { kind: 'contact' };
    if (onTrial) return { kind: 'none' };
    if (paid) {
      if (plan?.name === 'enterprise') return { kind: 'none' };
      const isUpgrade = rank(p.name) > rank(plan?.name);
      return { kind: 'change', label: isUpgrade ? 'Upgrade' : 'Downgrade', isUpgrade };
    }
    // Same as the web: no plan yet and the free trial not used up → "Start Free Trial"
    if (!plan && !subscription.is_trial_expired) return { kind: 'trial', label: 'Start Free Trial' };
    return { kind: 'checkout', label: 'Subscribe' };
  };

  const seatsFor = (p: Plan) => (p.billing_unit === 'per_seat' ? seats : 1);

  // The web's /subscription/activate/<plan>?is_free_trial=true page
  const startTrial = (p: Plan) =>
    router.push({
      pathname: '/(app)/account/activate',
      params: { planName: p.name, is_free_trial: 'true' },
    } as any);

  const subscribe = (p: Plan) => {
    const n = seatsFor(p);
    const total = p.billing_unit === 'per_seat' ? p.price * n : p.price;
    Alert.alert(
      `Subscribe to ${p.display_name}?`,
      `You’ll be taken to Stripe’s secure checkout page to pay ${money(total)} / month` +
        `${p.billing_unit === 'per_seat' ? ` for ${n} users` : ''}. Come back to the app when you’re done.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Continue',
          onPress: async () => {
            setBusy(p.name);
            const result = await dispatch(startCheckout(p.name, n) as any);
            setBusy(null);
            if (!result) return;
            setPending(result.sessionId);
            setNotPaidYet(false);
            // On iOS this resolves when the sheet is closed; on Android the app-state listener above
            // does the same job when the person returns
            WebBrowser.openBrowserAsync(result.url).then(() => check(result.sessionId));
          },
        },
      ]
    );
  };

  const change = (p: Plan, isUpgrade: boolean) => {
    const n = seatsFor(p);
    Alert.alert(
      `${isUpgrade ? 'Upgrade' : 'Downgrade'} to ${p.display_name}?`,
      'Your plan changes right away, and Stripe adjusts your next bill for the difference.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: isUpgrade ? 'Upgrade' : 'Downgrade',
          onPress: async () => {
            setBusy(p.name);
            const result = await dispatch(changePlan(p.name, isUpgrade, n) as any);
            setBusy(null);
            // The server wants a card first, as the web does: take them to add one
            if (result === 'needs_card') {
              Alert.alert(
                'Add a payment method',
                'Please set up your payment method first, then choose your plan again.',
                [
                  { text: 'Not now', style: 'cancel' },
                  { text: 'Add payment method', onPress: () => router.push(PAYMENT_METHODS_ROUTE) },
                ]
              );
            }
          },
        },
      ]
    );
  };

  const onPlanPress = (p: Plan, a: Action) => {
    if (a.kind === 'contact') Linking.openURL(SALES_URL).catch(() => Alert.alert('Error', 'Unable to open your email app.'));
    else if (a.kind === 'trial') startTrial(p);
    else if (a.kind === 'checkout') subscribe(p);
    else if (a.kind === 'change') change(p, a.isUpgrade);
  };

  // ── Status card ──
  const tone = onTrial
    ? theme.palette.blue
    : paid ? theme.palette.mint
    : theme.palette.amber;
  const chipLabel = onTrial ? 'Free trial' : paid ? 'Active' : cancelled ? 'Cancelled' : subscription.is_trial_expired ? 'Trial ended' : 'No plan';
  const days = daysUntil(subscription.end_date);

  const heading = onTrial
    ? `${plan?.display_name ?? 'Free'} trial`
    : paid ? `${plan?.display_name} plan`
    : cancelled ? 'Subscription cancelled'
    : subscription.is_trial_expired ? 'Your free trial has ended'
    : 'No active plan';

  const detail = onTrial
    ? `${days} day${days === 1 ? '' : 's'} left, ending ${formatLong(subscription.end_date)}. You have full access until then.`
    : paid
      ? `Subscribed${subscription.start_date ? ` since ${formatLong(subscription.start_date)}` : ''}.`
      : !plan && !subscription.is_trial_expired
        ? 'You’re not subscribed to any plan yet. Activate your free trial to enjoy all the features.'
        : 'Choose a plan below to keep creating projects and sending messages.';

  return (
    <SettingsShell title="Billing & Plan">
      <Card style={styles.cardPad}>
        <View style={styles.planHead}>
          <View style={[styles.statusIcon, { backgroundColor: tone.bg }]}>
            <Ionicons name={paid ? 'checkmark-circle' : onTrial ? 'time-outline' : 'alert-circle-outline'} size={22} color={tone.icon} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: theme.text, fontSize: 16, fontWeight: '700' }}>{loaded ? heading : 'Loading your plan…'}</Text>
          </View>
          {loaded && (
            <View style={[styles.chip, { backgroundColor: tone.bg }]}>
              <Text style={{ color: tone.icon, fontSize: 11, fontWeight: '700' }}>{chipLabel}</Text>
            </View>
          )}
        </View>
        {loaded && <Text style={{ color: theme.muted, fontSize: 12.5, lineHeight: 18, marginTop: 10 }}>{detail}</Text>}
      </Card>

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
            <View style={styles.pendingBtns}>
              <TouchableOpacity
                onPress={() => pending && check(pending)}
                disabled={checking}
                style={[styles.smallBtn, { backgroundColor: BRAND_PURPLE, opacity: checking ? 0.6 : 1 }]}
              >
                {checking ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.smallBtnText}>Check payment</Text>}
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => { setPending(null); setNotPaidYet(false); }}
                style={[styles.smallBtn, { borderWidth: 1, borderColor: theme.cardBorder }]}
              >
                <Text style={[styles.smallBtnText, { color: theme.text }]}>Dismiss</Text>
              </TouchableOpacity>
            </View>
          </Card>
        </>
      )}

      {loaded && (
        <>
          <Gap />
          <PaymentCard method={defaultCard} hasCard={hasCard} hasPlan={hasPlan} />
        </>
      )}

      {hasQuota && (
        <>
          <Gap />
          <Usage quota={quota} />
        </>
      )}

      <Gap h={22} />
      <Text style={[styles.sectionTitle, { color: theme.text }]}>Plans</Text>
      {onTrial && (
        <Text style={{ color: theme.muted, fontSize: 12.5, lineHeight: 18, marginBottom: 12 }}>
          Plans become available to choose when your free trial ends.
        </Text>
      )}
      {paid && plan?.name === 'enterprise' && (
        <Text style={{ color: theme.muted, fontSize: 12.5, lineHeight: 18, marginBottom: 12 }}>
          Enterprise plans are managed by our team. Contact sales to make changes.
        </Text>
      )}

      {!loaded ? (
        <ActivityIndicator color={accent} style={{ marginTop: 24 }} />
      ) : sorted.length === 0 ? (
        <Text style={{ color: theme.muted, fontSize: 13, textAlign: 'center', marginTop: 24 }}>
          Plans couldn’t be loaded. Please try again shortly.
        </Text>
      ) : (
        sorted.map((p) => {
          const a = actionFor(p);
          return (
            <View key={p.id} style={{ marginBottom: 12 }}>
              <PlanCard
                plan={p}
                action={a}
                seats={seats}
                onSeats={setSeats}
                busy={busy === p.name}
                onPress={() => onPlanPress(p, a)}
              />
            </View>
          );
        })
      )}
    </SettingsShell>
  );
};

const styles = StyleSheet.create({
  cardPad: { paddingVertical: 16 },
  cardTitle: { fontSize: 15, fontWeight: '700', marginBottom: 12 },
  sectionTitle: { fontSize: 17, fontWeight: '700', marginBottom: 10 },
  planHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  statusIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  chip: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 },
  usageRow: { marginBottom: 14 },
  usageHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  feature: { flexDirection: 'row', gap: 8 },
  seatRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14, paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  stepBtn: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  btn: { height: 46, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  pendingBtns: { flexDirection: 'row', gap: 10, marginTop: 14 },
  smallBtn: { height: 40, borderRadius: 10, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', minWidth: 110 },
  smallBtnText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '600' },
});
