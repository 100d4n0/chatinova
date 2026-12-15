import React, { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import * as SecureStore from "expo-secure-store";
import { TOKEN_KEY } from "../lib/api";
import { getApiHttpUrl } from "../lib/config";
import { colors } from "./ui";

type AudioMessageProps = { messageId: number; durationSec?: number | null };
const SIGNED_URL_REFRESH_MS = 4 * 60 * 1000;

export function AudioMessage({ messageId, durationSec }: AudioMessageProps) {
  const [token, setToken] = useState<string | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [sourceAt, setSourceAt] = useState(0);
  const [pendingPlay, setPendingPlay] = useState(false);
  const [loadingUrl, setLoadingUrl] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync(TOKEN_KEY).then(value => { if (active) setToken(value); });
    return () => { active = false; };
  }, []);
  const player = useAudioPlayer(source);
  const status = useAudioPlayerStatus(player);

  useEffect(() => {
    player.setPlaybackRate(playbackRate);
  }, [player, playbackRate]);

  useEffect(() => {
    if (pendingPlay && status.isLoaded) {
      player.play();
      setPendingPlay(false);
    }
  }, [pendingPlay, player, status.isLoaded]);

  const play = async () => {
    if (status.playing) {
      player.pause();
      return;
    }
    if (source && Date.now() - sourceAt < SIGNED_URL_REFRESH_MS) {
      player.play();
      return;
    }
    if (!token || loadingUrl) return;
    setLoadingUrl(true);
    setLoadError(false);
    try {
      const response = await fetch(getApiHttpUrl(`/api/files/${messageId}?url=1`), {
        headers: { "x-nexo-token": token },
      });
      if (!response.ok) throw new Error("Não foi possível abrir o áudio.");
      const result = await response.json();
      if (typeof result.url !== "string") throw new Error("Link de áudio inválido.");
      setSource(result.url);
      setSourceAt(Date.now());
      setPendingPlay(true);
    } catch {
      setLoadError(true);
    } finally {
      setLoadingUrl(false);
    }
  };

  const total = Math.max(0, Math.round(status.duration || durationSec || 0));
  const current = Math.max(0, Math.round(status.currentTime || 0));
  const time = (value: number) => `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;

  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minWidth: 180 }}>
      <Pressable
        onPress={() => void play()}
        disabled={!token || loadingUrl}
        accessibilityRole="button"
        accessibilityLabel={status.playing ? "Pausar áudio" : "Reproduzir áudio"}
        style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: "#164D68", alignItems: "center", justifyContent: "center", opacity: loadingUrl ? 0.55 : 1 }}
      >
        <Text style={{ color: colors.text, fontSize: 16 }}>{status.playing ? "Ⅱ" : "▶"}</Text>
      </Pressable>
      <View style={{ flex: 1 }}>
        <View style={{ height: 4, borderRadius: 2, backgroundColor: "#254260", overflow: "hidden" }}>
          <View style={{ height: 4, width: `${total ? Math.min(100, (current / total) * 100) : 0}%`, backgroundColor: colors.cyan }} />
        </View>
        <Text style={{ color: colors.muted, fontSize: 10, marginTop: 5 }}>
          {loadError ? "Áudio indisponível" : loadingUrl || status.isBuffering ? "Carregando áudio…" : `${time(current)} / ${time(total)}`}
        </Text>
      </View>
      <Pressable
        onPress={() => {
          const rates = [1, 1.5, 2];
          const currentIndex = rates.indexOf(playbackRate as 1 | 1.5 | 2);
          const nextRate = rates[(currentIndex + 1) % rates.length];
          setPlaybackRate(nextRate);
        }}
        accessibilityRole="button"
        accessibilityLabel={`Velocidade do áudio ${playbackRate}×; alterar velocidade`}
        style={{ borderWidth: 1, borderColor: "#254260", borderRadius: 8, paddingHorizontal: 7, paddingVertical: 5 }}
      >
        <Text style={{ color: colors.cyan, fontSize: 11, fontWeight: "700" }}>{playbackRate}×</Text>
      </Pressable>
    </View>
  );
}
