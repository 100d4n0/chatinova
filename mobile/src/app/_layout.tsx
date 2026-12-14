import React, { createContext, useContext, useEffect, useState } from 'react';
import { Stack, router, useSegments } from 'expo-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as SecureStore from 'expo-secure-store';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Platform, View } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { TOKEN_KEY, trpc } from '../lib/api';
import { colors } from '../components/ui';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });
const PUSH_TOKEN_KEY = 'nexo-expo-push-token';
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});
type Session = { token: string | null; ready: boolean; setToken: (token: string | null) => Promise<void> };
const SessionContext = createContext<Session>({ token: null, ready: false, setToken: async () => {} });
export const useSession = () => useContext(SessionContext);

function Navigator() {
  const [token, setTokenState] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const segments = useSegments();
  useEffect(() => {
    let mounted = true;
    SecureStore.getItemAsync(TOKEN_KEY)
      .then(value => { if (mounted) setTokenState(value); })
      .catch(() => { if (mounted) setTokenState(null); })
      .finally(() => { if (mounted) setReady(true); });
    return () => { mounted = false; };
  }, []);
  const setToken = async (next: string | null) => {
    if (!next) {
      const pushToken = await SecureStore.getItemAsync(PUSH_TOKEN_KEY);
      if (pushToken) {
        await trpc.notifications.unregisterPushDevice.mutate({ token: pushToken }).catch(() => {});
        await SecureStore.deleteItemAsync(PUSH_TOKEN_KEY);
      }
    }
    if (next) await SecureStore.setItemAsync(TOKEN_KEY, next);
    else await SecureStore.deleteItemAsync(TOKEN_KEY);
    setTokenState(next);
    queryClient.clear();
  };
  useEffect(() => {
    if (!ready) return;
    const inAuth = segments[0] === 'login' || segments[0] === 'register';
    if (!token && !inAuth) router.replace('/login');
    if (token && inAuth) router.replace('/conversations');
  }, [ready, token, segments]);
  useEffect(() => {
    if (!ready || !token || Platform.OS === 'web' || !Device.isDevice) return;
    let active = true;
    const register = async () => {
      try {
        if (Platform.OS === 'android') {
          await Notifications.setNotificationChannelAsync('messages', {
            name: 'Mensagens',
            importance: Notifications.AndroidImportance.HIGH,
            vibrationPattern: [0, 250, 250, 250],
            lightColor: '#31C5D2',
          });
        }
        const projectId = Constants.expoConfig?.extra?.eas?.projectId
          ?? Constants.easConfig?.projectId
          ?? process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
        if (!projectId) {
          console.warn('[Push] Configure EXPO_PUBLIC_EAS_PROJECT_ID após criar o projeto EAS.');
          return;
        }
        const current = await Notifications.getPermissionsAsync();
        const permission = current.granted ? current : await Notifications.requestPermissionsAsync();
        if (!permission.granted || !active) return;
        const pushToken = await Notifications.getExpoPushTokenAsync({ projectId, deviceId: Device.osInternalBuildId ?? undefined });
        const previous = await SecureStore.getItemAsync(PUSH_TOKEN_KEY);
        if (previous && previous !== pushToken.data) {
          await trpc.notifications.unregisterPushDevice.mutate({ token: previous }).catch(() => {});
        }
        await trpc.notifications.registerPushDevice.mutate({
          token: pushToken.data,
          platform: Platform.OS === 'ios' ? 'ios' : 'android',
          deviceId: Device.osInternalBuildId ?? Device.modelId ?? null,
        });
        if (active) await SecureStore.setItemAsync(PUSH_TOKEN_KEY, pushToken.data);
      } catch (error) {
        console.warn('[Push] Não foi possível registrar notificações neste dispositivo:', error);
      }
    };
    void register();
    return () => { active = false; };
  }, [ready, token]);
  useEffect(() => {
    let lastHandledResponse = "";
    const openConversation = (response: Notifications.NotificationResponse) => {
      const responseKey = `${response.notification.request.identifier}:${response.actionIdentifier}`;
      if (responseKey === lastHandledResponse) return;
      lastHandledResponse = responseKey;
      const id = response.notification.request.content.data?.conversationId;
      const conversationId = Number(id);
      if (Number.isInteger(conversationId) && conversationId > 0) {
        router.push({ pathname: '/chat/[id]', params: { id: String(conversationId) } });
      }
      void Notifications.clearLastNotificationResponseAsync().catch(() => {});
    };
    const subscription = Notifications.addNotificationResponseReceivedListener(openConversation);
    void Notifications.getLastNotificationResponseAsync().then(response => {
      if (response) openConversation(response);
    });
    return () => subscription.remove();
  }, []);
  if (!ready) return <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center' }}><ActivityIndicator color={colors.cyan} /></View>;
  return <SessionContext.Provider value={{ token, ready, setToken }}><StatusBar style="light" /><Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} /></SessionContext.Provider>;
}
export default function RootLayout() { return <QueryClientProvider client={queryClient}><Navigator /></QueryClientProvider>; }
