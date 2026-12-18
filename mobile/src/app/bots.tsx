import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, Text } from "react-native";
import * as SecureStore from "expo-secure-store";
import { WebView } from "react-native-webview";
import { getApiConfig } from "../lib/config";
import { TOKEN_KEY } from "../lib/api";
import { Page, colors } from "../components/ui";
import { router } from "expo-router";

export default function BotsScreen() {
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const origin = getApiConfig().url?.replace(/\/api\/trpc\/?$/, "") ?? "";
  const target = useMemo(() => `${origin}/bots`, [origin]);
  useEffect(() => { SecureStore.getItemAsync(TOKEN_KEY).then(setToken).finally(() => setReady(true)); }, []);
  if (!ready) return <Page><ActivityIndicator color={colors.cyan} /></Page>;
  if (!origin || !token) return <Page><Text style={{ color: colors.text, fontSize: 18, marginBottom: 12 }}>Sessão necessária</Text><Text style={{ color: colors.muted, marginBottom: 20 }}>Entre no app antes de gerenciar bots.</Text><Pressable onPress={() => router.replace("/login")}><Text style={{ color: colors.cyan }}>Ir para login</Text></Pressable></Page>;
  return <WebView source={{ uri: target }} sharedCookiesEnabled javaScriptEnabled domStorageEnabled injectedJavaScript={`localStorage.setItem("nexo.session.token", ${JSON.stringify(token)}); localStorage.setItem("nexo.api.url", ${JSON.stringify(getApiConfig().url ?? "")}); true;`} onError={() => Alert.alert("Erro", "Não foi possível abrir o gerenciamento de bots.")} />;
}
