import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as SecureStore from "expo-secure-store";
import { router } from "expo-router";
import { WebView, type WebViewNavigation } from "react-native-webview";
import { TOKEN_KEY } from "../lib/api";
import { getApiConfig } from "../lib/config";
import { isAllowedWebViewUrl, resolveWebViewTarget } from "../lib/webview";
import { useSession } from "./_layout";
import { colors } from "../components/ui";

export default function WebAppScreen() {
  const { setToken } = useSession();
  const webViewRef = useRef<WebView<{}>>(null);
  const canGoBackRef = useRef(false);
  const currentTokenRef = useRef<string | null>(null);
  const [tokenReady, setTokenReady] = useState(false);
  const [token, setTokenState] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");

  const apiConfig = getApiConfig();
  const apiOrigin = apiConfig.url?.replace(/\/api\/trpc\/?$/, "") ?? "";
  const targetResult = useMemo(() => {
    try {
      if (!apiOrigin) throw new Error("Configure o servidor antes de abrir a interface Web.");
      return {
        target: resolveWebViewTarget(
          process.env.EXPO_PUBLIC_WEB_UI_URL,
          apiOrigin
        ),
        error: "",
      };
    } catch (error) {
      return {
        target: null,
        error: error instanceof Error ? error.message : "URL Web inválida.",
      };
    }
  }, [apiOrigin]);

  useEffect(() => {
    let active = true;
    SecureStore.getItemAsync(TOKEN_KEY)
      .then(value => {
        if (!active) return;
        currentTokenRef.current = value;
        setTokenState(value);
      })
      .catch(() => {
        if (active)
          setLoadError("Não foi possível ler a sessão salva neste aparelho.");
      })
      .finally(() => {
        if (active) setTokenReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (canGoBackRef.current) {
          webViewRef.current?.goBack();
          return true;
        }
        if (router.canGoBack()) {
          router.back();
        } else {
          router.replace("/conversations");
        }
        return true;
      }
    );
    return () => subscription.remove();
  }, []);

  const injectedJavaScript = useMemo(() => {
    if (!token) return "true;";
    return `
      (function() {
        try {
          var key = "nexo.session.token";
          var initialToken = ${JSON.stringify(token)};
          window.localStorage.setItem(key, initialToken);
          window.localStorage.setItem("nexo.api.url", ${JSON.stringify(apiConfig.url ?? "")});
          var notifyNative = function(value) {
            if (window.ReactNativeWebView) {
              window.ReactNativeWebView.postMessage(JSON.stringify({ type: "nexo.session", token: value }));
            }
          };
          var originalSetItem = Storage.prototype.setItem;
          Storage.prototype.setItem = function(name, value) {
            originalSetItem.call(this, name, value);
            if (name === key) notifyNative(String(value));
          };
          var originalRemoveItem = Storage.prototype.removeItem;
          Storage.prototype.removeItem = function(name) {
            originalRemoveItem.call(this, name);
            if (name === key) notifyNative(null);
          };
        } catch (_) {}
      })();
      true;
    `;
  }, [token]);

  const handleNavigation = (event: WebViewNavigation) => {
    if (
      targetResult.target &&
      !isAllowedWebViewUrl(event.url, targetResult.target.origin)
    ) {
      Alert.alert(
        "Link bloqueado",
        "Por segurança, a versão Web só pode navegar no domínio configurado."
      );
    }
  };

  const handleMessage = (data: string) => {
    try {
      const message = JSON.parse(data) as { type?: unknown; token?: unknown };
      if (message.type !== "nexo.session") return;
      const nextToken =
        typeof message.token === "string" ? message.token : null;
      if (nextToken && nextToken.length > 4096) return;
      if (nextToken === currentTokenRef.current) return;
      currentTokenRef.current = nextToken;
      setTokenState(nextToken);
      void setToken(nextToken);
    } catch {
      // Ignora mensagens que não pertençam à ponte de sessão.
    }
  };

  const target = targetResult.target;
  const configurationError = targetResult.error;

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Pressable
          onPress={() =>
            router.canGoBack()
              ? router.back()
              : router.replace("/conversations")
          }
          accessibilityRole="button"
          accessibilityLabel="Voltar para o app nativo"
          style={styles.backButton}
        >
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <Text style={styles.title}>Versão Web</Text>
        <View style={styles.headerSpacer} />
      </View>

      {!tokenReady ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.cyan} size="large" />
        </View>
      ) : !token ? (
        <View style={styles.center}>
          <Text style={styles.message}>
            Sua sessão não está ativa. Entre novamente para abrir a versão Web.
          </Text>
          <Pressable
            onPress={() => router.replace("/login")}
            accessibilityRole="button"
            style={styles.action}
          >
            <Text style={styles.actionText}>Fazer login</Text>
          </Pressable>
        </View>
      ) : configurationError || !target ? (
        <View style={styles.center}>
          <Text style={styles.message}>
            {configurationError || "Configure a URL da interface Web."}
          </Text>
        </View>
      ) : loadError ? (
        <View style={styles.center}>
          <Text style={styles.message}>{loadError}</Text>
          <Pressable
            onPress={() => {
              setLoadError("");
              setLoaded(false);
              webViewRef.current?.reload();
            }}
            accessibilityRole="button"
            style={styles.action}
          >
            <Text style={styles.actionText}>Tentar novamente</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.webContainer}>
          {!loaded ? (
            <View style={styles.loading}>
              <ActivityIndicator color={colors.cyan} size="large" />
            </View>
          ) : null}
          <WebView<{}>
            ref={webViewRef}
            source={{ uri: target.url }}
            originWhitelist={["https://*"]}
            javaScriptEnabled
            domStorageEnabled
            sharedCookiesEnabled
            thirdPartyCookiesEnabled={false}
            geolocationEnabled
            mediaPlaybackRequiresUserAction={false}
            allowsBackForwardNavigationGestures
            setSupportMultipleWindows={false}
            injectedJavaScriptBeforeContentLoaded={injectedJavaScript}
            onLoadStart={() => {
              setLoaded(false);
              setLoadError("");
            }}
            onLoadEnd={() => setLoaded(true)}
            onError={event => {
              setLoaded(true);
              setLoadError(
                event.nativeEvent.description ||
                  "Não foi possível abrir a interface Web."
              );
            }}
            onHttpError={event => {
              if (event.nativeEvent.statusCode >= 400) {
                setLoaded(true);
                setLoadError(
                  `O servidor respondeu com HTTP ${event.nativeEvent.statusCode}.`
                );
              }
            }}
            onNavigationStateChange={navigation => {
              canGoBackRef.current = navigation.canGoBack;
            }}
            onShouldStartLoadWithRequest={event => {
              const allowed = isAllowedWebViewUrl(event.url, target.origin);
              if (!allowed) handleNavigation(event);
              return allowed;
            }}
            onMessage={event => handleMessage(event.nativeEvent.data)}
            style={styles.webView}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    height: 54,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    paddingHorizontal: 12,
  },
  backButton: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  backText: { color: colors.cyan, fontSize: 34, lineHeight: 38 },
  title: { color: colors.text, fontSize: 16, fontWeight: "700" },
  headerSpacer: { flex: 1 },
  webContainer: { flex: 1 },
  webView: { flex: 1, backgroundColor: colors.bg },
  loading: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.bg,
    zIndex: 2,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  message: {
    color: colors.text,
    textAlign: "center",
    fontSize: 14,
    lineHeight: 21,
  },
  action: {
    marginTop: 16,
    borderRadius: 12,
    backgroundColor: colors.cyan,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  actionText: { color: colors.bg, fontWeight: "700" },
});
