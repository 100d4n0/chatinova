import React, { createContext, useContext, useEffect, useState } from 'react';
import { Stack, router, useSegments } from 'expo-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as SecureStore from 'expo-secure-store';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View } from 'react-native';
import { TOKEN_KEY } from '../lib/api';
import { colors } from '../components/ui';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });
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
  if (!ready) return <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center' }}><ActivityIndicator color={colors.cyan} /></View>;
  return <SessionContext.Provider value={{ token, ready, setToken }}><StatusBar style="light" /><Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} /></SessionContext.Provider>;
}
export default function RootLayout() { return <QueryClientProvider client={queryClient}><Navigator /></QueryClientProvider>; }
