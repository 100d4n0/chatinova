import React, { useMemo, useState } from "react";
import { ActivityIndicator, Alert, BackHandler, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { WebView, type WebViewNavigation } from "react-native-webview";
import { apiHost, getApiConfig } from "../lib/config";
import { readToken } from "../lib/api";
import { colors } from "../components/ui";

/**
 * A interface principal vive em client/src e é servida como HTML pelo backend.
 * Assim, mudanças de layout, botões e estilos entram no aparelho quando o servidor
 * for atualizado, sem precisar gerar outro APK.
 */
export default function WebAppScreen() {
  const [token, setToken] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const config = getApiConfig();
  const origin = config.url ? `${config.url.replace(/\/api\/trpc$/, "")}` : "";
  // O servidor configurado já serve o cliente web completo em /. Assim, o APK
  // não depende de GitHub Pages, que precisa de uma permissão administrativa
  // separada e pode retornar 404 antes de ser habilitado.
  const webUiUrl = (process.env.EXPO_PUBLIC_WEB_UI_URL ?? "").trim() || origin;
  const source = useMemo(() => ({ uri: webUiUrl }), [webUiUrl]);
  const injectedJavaScriptBeforeContentLoaded = useMemo(
    () => `
      try {
        window.localStorage.setItem('nexo.session.token', ${JSON.stringify(token ?? "")});
        window.localStorage.setItem('nexo.api.url', ${JSON.stringify(config.url ?? "")});
        window.__NEXO_MOBILE__ = true;
      } catch (_) {}
      true;
    `,
    [token]
  );

  React.useEffect(() => {
    void readToken().then(setToken);
  }, []);

  React.useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      router.back();
      return true;
    });
    return () => subscription.remove();
  }, []);

  if (!origin || !token) {
    return <View style={styles.center}><ActivityIndicator color={colors.cyan} size="large" /></View>;
  }

  const handleNavigation = (event: WebViewNavigation) => {
    if (!event.url.startsWith(webUiUrl) && !event.url.startsWith(origin)) {
      Alert.alert("Navegação bloqueada", "Este link não pertence ao servidor configurado.");
    }
  };

  return (
    <View style={styles.root}>
      {!loaded ? <View style={styles.loading}><ActivityIndicator color={colors.cyan} size="large" /></View> : null}
      <WebView
        source={source}
        originWhitelist={[webUiUrl, `${webUiUrl}/**`, origin, `${origin}/**`]}
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        javaScriptEnabled
        domStorageEnabled
        allowsBackForwardNavigationGestures
        setSupportMultipleWindows={false}
        injectedJavaScriptBeforeContentLoaded={injectedJavaScriptBeforeContentLoaded}
        onLoadEnd={() => setLoaded(true)}
        onShouldStartLoadWithRequest={event => {
          handleNavigation(event);
          return event.url.startsWith(webUiUrl) || event.url.startsWith(origin);
        }}
        style={styles.webview}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  webview: { flex: 1, backgroundColor: colors.bg },
  loading: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg, zIndex: 2 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg },
});
