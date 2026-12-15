import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { Image } from "expo-image";
import * as SecureStore from "expo-secure-store";
import { TOKEN_KEY } from "../lib/api";
import { getApiHttpUrl } from "../lib/config";
import { colors } from "./ui";

const SIGNED_URL_REFRESH_MS = 4 * 60 * 1000;

type ImageMessageProps = { messageId: number; fileName?: string | null };

export function ImageMessage({ messageId, fileName }: ImageMessageProps) {
  const [token, setToken] = useState<string | null>(null);
  const [tokenLoaded, setTokenLoaded] = useState(false);
  const [source, setSource] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync(TOKEN_KEY)
      .then(value => { if (active) { setToken(value); setTokenLoaded(true); } })
      .catch(() => { if (active) { setTokenLoaded(true); setLoading(false); setLoadError(true); } });
    return () => { active = false; };
  }, []);

  const refreshUrl = useCallback(async () => {
    if (!token) {
      setLoading(false);
      setLoadError(true);
      return;
    }
    setLoading(true);
    try {
      const response = await fetch(getApiHttpUrl(`/api/files/${messageId}?url=1`), {
        headers: { "x-nexo-token": token },
      });
      if (!response.ok) throw new Error("Não foi possível abrir a imagem.");
      const result = await response.json();
      if (typeof result.url !== "string") throw new Error("Link de imagem inválido.");
      setSource(result.url);
      setLoadError(false);
    } catch {
      setSource(null);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [messageId, token]);

  useEffect(() => {
    if (!tokenLoaded) return;
    if (!token) {
      setLoading(false);
      setLoadError(true);
      return;
    }
    void refreshUrl();
    const timer = setInterval(() => void refreshUrl(), SIGNED_URL_REFRESH_MS);
    return () => clearInterval(timer);
  }, [refreshUrl, token, tokenLoaded]);

  return (
    <View style={{ width: 220, minHeight: 150, maxHeight: 280, borderRadius: 10, overflow: "hidden", backgroundColor: "#102B46", alignItems: "center", justifyContent: "center" }}>
      {source ? (
        <Image
          source={{ uri: source }}
          contentFit="contain"
          autoplay
          cachePolicy="none"
          onError={() => { setSource(null); setLoadError(true); }}
          accessibilityLabel={fileName || "Imagem ou GIF anexado"}
          style={{ width: 220, height: 220 }}
        />
      ) : loading ? (
        <View style={{ minHeight: 150, alignItems: "center", justifyContent: "center", padding: 18 }}>
          <ActivityIndicator color={colors.cyan} />
          <Text style={{ color: colors.muted, fontSize: 11, marginTop: 8 }}>Carregando imagem…</Text>
        </View>
      ) : (
        <Text style={{ color: colors.muted, fontSize: 12, padding: 16, textAlign: "center" }}>
          {loadError ? "Imagem indisponível" : "Imagem"}
        </Text>
      )}
    </View>
  );
}
