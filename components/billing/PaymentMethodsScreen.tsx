import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useFocusEffect } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { fetchPaymentMethods, fetchBillingHistory, addPaymentMethod } from '@/store/slices/billing';
import { Invoice, PaymentMethod } from '@/types';
import { BRAND_PURPLE } from '@/constants/authTheme';
import { formatLong } from '@/utils/format';
import { SettingsShell } from '@/components/settings/SettingsShell';
import { Card, Gap, useSettingsTheme } from '@/components/settings/parts';

const BRAND_NAMES: Record<string, string> = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  amex: 'American Express',
  discover: 'Discover',
  diners: 'Diners Club',
  jcb: 'JCB',
  unionpay: 'UnionPay',
  eftpos_au: 'EFTPOS',
};

const brandName = (brand?: string | null) => (brand ? BRAND_NAMES[brand] ?? brand : 'Card');

const expiry = (m: PaymentMethod) =>
  m.exp_month && m.exp_year ? `${String(m.exp_month).padStart(2, '0')}/${String(m.exp_year).slice(-2)}` : '';

const money = (amount: number, currency?: string | null) => {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: (currency || 'usd').toUpperCase() }).format(amount);
  } catch {
    return `$${amount.toFixed(2)}`;
  }
};

const titleCase = (s?: string | null) => (s ? s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : '');

const CardRow = ({ method, last }: { method: PaymentMethod; last: boolean }) => {
  const { theme, accent } = useSettingsTheme();
  const exp = expiry(method);
  return (
    <View style={[styles.row, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.divider }]}>
      <View style={[styles.cardIcon, { backgroundColor: theme.palette.lavender.bg }]}>
        <Ionicons name="card-outline" size={20} color={theme.palette.lavender.icon} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: theme.text, fontSize: 14.5, fontWeight: '600' }}>
          {brandName(method.brand)} •••• {method.last4 ?? '----'}
        </Text>
        {!!exp && <Text style={{ color: theme.muted, fontSize: 12, marginTop: 2 }}>Expires {exp}</Text>}
      </View>
      {method.is_default && (
        <View style={[styles.chip, { backgroundColor: theme.palette.mint.bg }]}>
          <Text style={{ color: theme.palette.mint.icon, fontSize: 11, fontWeight: '700' }}>Default</Text>
        </View>
      )}
    </View>
  );
};

const InvoiceRow = ({ invoice, last }: { invoice: Invoice; last: boolean }) => {
  const { theme } = useSettingsTheme();
  const paid = invoice.status === 'paid';
  const tone = paid ? theme.palette.mint : invoice.status === 'open' ? theme.palette.amber : theme.palette.pink;
  const amount = paid ? invoice.amount_paid : invoice.amount_due;
  const title = invoice.description || (invoice.number ? `Invoice ${invoice.number}` : 'Subscription payment');
  const link = invoice.hosted_invoice_url || invoice.invoice_pdf;

  return (
    <TouchableOpacity
      disabled={!link}
      activeOpacity={0.7}
      onPress={() => link && WebBrowser.openBrowserAsync(link)}
      style={[styles.row, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.divider }]}
      accessibilityRole={link ? 'link' : undefined}
      accessibilityLabel={`${title}, ${money(amount, invoice.currency)}`}
    >
      <View style={{ flex: 1 }}>
        <Text style={{ color: theme.text, fontSize: 14, fontWeight: '600' }} numberOfLines={2}>{title}</Text>
        <Text style={{ color: theme.muted, fontSize: 12, marginTop: 2 }}>
          {invoice.created_at ? formatLong(invoice.created_at) : ''}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 4 }}>
        <Text style={{ color: theme.text, fontSize: 14, fontWeight: '700' }}>{money(amount, invoice.currency)}</Text>
        <View style={[styles.chip, { backgroundColor: tone.bg }]}>
          <Text style={{ color: tone.icon, fontSize: 11, fontWeight: '700' }}>{titleCase(invoice.status) || 'Unknown'}</Text>
        </View>
      </View>
      {!!link && <Ionicons name="open-outline" size={16} color={theme.muted} style={{ marginLeft: 4 }} />}
    </TouchableOpacity>
  );
};

export const PaymentMethodsScreen = () => {
  const dispatch = useAppDispatch();
  const { theme, accent } = useSettingsTheme();
  const { paymentMethods, invoices, user } = useAppSelector((s) => s.account);
  const [loaded, setLoaded] = useState(false);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    await Promise.all([dispatch(fetchPaymentMethods() as any), dispatch(fetchBillingHistory() as any)]);
    setLoaded(true);
  }, [dispatch]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const hasCard = (paymentMethods?.length ?? 0) > 0 || !!user?.stripe_payment_method;

  const add = async () => {
    setAdding(true);
    const result = await dispatch(addPaymentMethod() as any);
    setAdding(false);
    if (result === 'saved') dispatch(fetchBillingHistory() as any);
  };

  return (
    <SettingsShell title="Payment Methods">
      <Text style={{ color: theme.muted, fontSize: 12.5, lineHeight: 18, marginBottom: 14 }}>
        Your card is charged at the end of every subscription period. You can cancel anytime.
      </Text>

      <Card style={styles.cardPad}>
        <Text style={[styles.cardTitle, { color: theme.text }]}>Saved cards</Text>
        {!loaded && paymentMethods === null ? (
          <ActivityIndicator color={accent} style={{ marginVertical: 12 }} />
        ) : (paymentMethods?.length ?? 0) === 0 ? (
          <Text style={{ color: theme.muted, fontSize: 13, lineHeight: 19 }}>
            {user?.stripe_payment_method
              ? 'Your card is on file, but its details couldn’t be loaded. Please try again shortly.'
              : 'You haven’t added a payment method yet. Add one to avoid restrictions on your subscription benefits.'}
          </Text>
        ) : (
          paymentMethods!.map((m, i) => <CardRow key={m.id} method={m} last={i === paymentMethods!.length - 1} />)
        )}

        <TouchableOpacity
          onPress={add}
          disabled={adding}
          activeOpacity={0.85}
          style={[styles.btn, { backgroundColor: BRAND_PURPLE, opacity: adding ? 0.6 : 1 }]}
          accessibilityRole="button"
        >
          {adding ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '600' }}>
              {hasCard ? 'Change Payment Method' : 'Add Payment Method'}
            </Text>
          )}
        </TouchableOpacity>
        <View style={styles.secure}>
          <Ionicons name="lock-closed-outline" size={12} color={theme.muted} />
          <Text style={{ color: theme.muted, fontSize: 11.5 }}>Card details are handled securely by Stripe.</Text>
        </View>
      </Card>

      <Gap h={22} />
      <Text style={[styles.sectionTitle, { color: theme.text }]}>Billing history</Text>
      <Card style={styles.cardPad}>
        {!loaded && invoices === null ? (
          <ActivityIndicator color={accent} style={{ marginVertical: 12 }} />
        ) : (invoices?.length ?? 0) === 0 ? (
          <Text style={{ color: theme.muted, fontSize: 13, lineHeight: 19 }}>
            No payments yet. Invoices appear here once your subscription is billed.
          </Text>
        ) : (
          invoices!.map((inv, i) => <InvoiceRow key={inv.id} invoice={inv} last={i === invoices!.length - 1} />)
        )}
      </Card>
    </SettingsShell>
  );
};

const styles = StyleSheet.create({
  cardPad: { paddingVertical: 16 },
  cardTitle: { fontSize: 15, fontWeight: '700', marginBottom: 12 },
  sectionTitle: { fontSize: 17, fontWeight: '700', marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  cardIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  chip: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 },
  btn: { height: 46, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  secure: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 10 },
});
