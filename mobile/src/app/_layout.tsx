import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Linking, ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, router, useRootNavigationState, useSegments } from "expo-router";
import Constants from "expo-constants";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { readToken, setUnauthorizedHandler, writeToken } from "../lib/api";
import { getApiConfig, parseApiUrl, setApiConfig } from "../lib/config";
import { readServerUrl } from "../lib/settings";
import { ServerForm } from "../components/ServerForm";
import { colors } from "../components/ui";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 5_000 } },
});

const PUBLIC_ROUTES = new Set(["login", "register", "settings"]);

type SessionValue = {
  token: string | null;
  ready: boolean;
  setToken: (token: string | null) => Promise<void>;
};

const SessionContext = createContext<SessionValue>({
  token: null,
  ready: false,
  setToken: async () => {},
});

export function useSession(): SessionValue {
  return useContext(SessionContext);
}

function Splash() {
  return (
    <View style={styles.center} accessibilityLabel="Carregando aplicativo">
      <ActivityIndicator color={colors.cyan} size="large" />
    </View>
  );
}

function ServerSetup({
  initialValue,
  initialError,
  onConfigured,
}: {
  initialValue: string;
  initialError: string;
  onConfigured: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[
        styles.setupContent,
        { paddingTop: insets.top + 36, paddingBottom: insets.bottom + 24 },
      ]}
    >
      <Text style={styles.brand}>NEXOCHAT</Text>
      <ServerForm
        initialValue={initialValue}
        initialError={initialError}
        title="Conectar ao servidor"
        description="Informe o endereço público do seu ChatInova. Ele precisa terminar em /api/trpc. Esse valor fica salvo neste aparelho."
        onConfigured={onConfigured}
      />
    </ScrollView>
  );
}

function Navigator() {
  const [token, setTokenState] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [configured, setConfigured] = useState(Boolean(getApiConfig().url));
  const [initialServer, setInitialServer] = useState(process.env.EXPO_PUBLIC_API_URL?.trim() ?? "");
  const [serverProblem, setServerProblem] = useState(getApiConfig().error ?? "");
  const segments = useSegments();
  const navigationState = useRootNavigationState();

  useEffect(() => {
    let active = true;
    (async () => {
      const [stored, savedToken] = await Promise.all([readServerUrl(), readToken()]);
      if (!active) return;

      if (stored) {
        const parsed = parseApiUrl(stored);
        setInitialServer(stored);
        if (parsed.url) {
          setApiConfig(parsed);
          setConfigured(true);
          setServerProblem("");
        } else if (!getApiConfig().url) {
          setConfigured(false);
          setServerProblem(parsed.error ?? "Endereço salvo inválido.");
        }
      }

      setTokenState(savedToken);
      setReady(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  const setToken = useCallback(async (next: string | null) => {
    await writeToken(next);
    setTokenState(next);
    queryClient.clear();
  }, []);

  // Sessão expirada em qualquer chamada: limpa o token e a guarda abaixo leva ao login.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      void setToken(null);
    });
    return () => setUnauthorizedHandler(null);
  }, [setToken]);

  useEffect(() => {
    if (!ready || !configured || !navigationState?.key) return;
    const current = segments[0];
    const publicRoute = current !== undefined && PUBLIC_ROUTES.has(current);
    if (!token && !publicRoute) router.replace("/login");
    else if (token && (current === "login" || current === "register" || current === "conversations" || current === undefined)) {
      router.replace("/web");
    }
  }, [ready, configured, token, segments, navigationState?.key]);

  // Atualização sem serviço externo: o GitHub Actions publica o APK em uma
  // GitHub Release e o app abre o instalador quando encontra uma versão maior.
  useEffect(() => {
    if (!ready || !configured || __DEV__) return;
    let active = true;
    void (async () => {
      try {
        const response = await fetch("https://api.github.com/repos/100d4n0/chatinova/releases/latest", {
          headers: { Accept: "application/vnd.github+json" },
        });
        if (!response.ok) return;
        const release = (await response.json()) as {
          tag_name?: string;
          assets?: { name?: string; browser_download_url?: string }[];
        };
        const versionMatch = (release.tag_name ?? "").match(/(\d+)\.(\d+)\.(\d+)/);
        const latest = versionMatch ? versionMatch.slice(1).map(Number) : [];
        const current = String(Constants.expoConfig?.version ?? "0.0.0").split(".").map(Number);
        const newer = latest.length >= 2 && latest.some((part, index) => part > (current[index] ?? 0));
        const apk = release.assets?.find(asset => asset.name?.endsWith(".apk"))?.browser_download_url;
        if (!active || !newer || !apk) return;
        Alert.alert("Atualização disponível", `O Nexo Chat ${release.tag_name} já está disponível. Baixe e instale a nova versão.`, [
          { text: "Agora", onPress: () => void Linking.openURL(apk) },
          { text: "Depois", style: "cancel" },
        ]);
      } catch {
        // Falha na consulta não impede o app de funcionar normalmente.
      }
    })();
    return () => {
      active = false;
    };
  }, [ready, configured]);

  const session = useMemo<SessionValue>(() => ({ token, ready, setToken }), [token, ready, setToken]);

  if (!ready) return <Splash />;

  if (!configured) {
    return (
      <ServerSetup
        initialValue={initialServer}
        initialError={serverProblem}
        onConfigured={() => setConfigured(true)}
      />
    );
  }

  return (
    <SessionContext.Provider value={session}>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
          animation: "fade",
        }}
      />
    </SessionContext.Provider>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <Navigator />
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center" },
  setupContent: { paddingHorizontal: 24, flexGrow: 1, justifyContent: "center" },
  brand: { color: colors.cyan, fontSize: 14, fontWeight: "700", letterSpacing: 2, marginBottom: 18 },
});
