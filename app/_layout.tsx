import { useEffect } from 'react';
import { Alert } from 'react-native';
import { Stack, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Provider } from 'react-redux';
import Toast from 'react-native-toast-message';
import * as SplashScreen from 'expo-splash-screen';
import { store } from '@/store';
import { registerSignOutCallback, registerSubscriptionRequiredCallback } from '@/utils/api';
import { restoreColorScheme } from '@/utils/appearance';
import { signOut } from '@/store/slices/auth';
import { FeedbackToast } from '@/components/shared/FeedbackToast';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  useEffect(() => {
    // Register global sign-out for 401 errors
    registerSignOutCallback(() => {
      store.dispatch(signOut() as any);
    });
    // When the server says the plan does not cover something, offer the plans (only company admins
    // can change a plan, so everyone else just gets the message). Asked at most once every 30 s.
    let lastPrompt = 0;
    registerSubscriptionRequiredCallback((message) => {
      if (Date.now() - lastPrompt < 30000) return;
      lastPrompt = Date.now();
      const text = message || 'Your plan does not include this. Choose a plan to continue.';
      if (store.getState().account.user?.role === 'admin') {
        Alert.alert('Subscription needed', text, [
          { text: 'Not now', style: 'cancel' },
          { text: 'View plans', onPress: () => router.push('/(app)/account/billing' as any) },
        ]);
      } else {
        Alert.alert('Subscription needed', `${text}\n\nAsk your company admin to choose a plan.`);
      }
    });
    // Apply a saved Dark mode choice before the native splash goes away, so there is no flash.
    restoreColorScheme().finally(() => SplashScreen.hideAsync());
  }, []);

  return (
    <Provider store={store}>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(app)" />
        <Stack.Screen name="company/setup" options={{ title: 'Company Setup', headerShown: true }} />
        <Stack.Screen name="invite/[inviteId]" options={{ title: 'Accept Invite', headerShown: true }} />
        <Stack.Screen name="subscription/free-trial/index" options={{ title: 'Free Trial', headerShown: true }} />
        <Stack.Screen name="subscription/payment-method/index" options={{ title: 'Payment Method', headerShown: true }} />
        <Stack.Screen name="subscription/activate/[planName]/index" options={{ title: 'Subscribe', headerShown: true }} />
      </Stack>
      <FeedbackToast />
      <Toast />
    </Provider>
  );
}
