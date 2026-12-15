import React, { useEffect, useRef, useState } from "react";
import { AppState, Linking, Pressable, Text, View } from "react-native";
import * as Location from "expo-location";
import { trpc } from "../lib/api";
import { colors } from "./ui";

type Props = { conversationId: number; conversationKind: string };
type Coordinates = { latitude: number; longitude: number; accuracyMeters: number | null };
type ActiveSession = { conversationId: number; sessionKey: string; expiresAt: string };
type LiveLocation = {
  userId: number;
  name: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  updatedAt: string;
  expiresAt: string;
  mine: boolean;
};

function mapUrl(latitude: number, longitude: number) {
  return `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=16/${latitude}/${longitude}`;
}

export function LiveLocationControls({ conversationId, conversationKind }: Props) {
  const [locations, setLocations] = useState<LiveLocation[]>([]);
  const [activeSession, setActiveSession] = useState<ActiveSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const currentPosition = useRef<Coordinates | null>(null);
  const mine = locations.find(location => location.mine);
  const mySession = activeSession?.conversationId === conversationId ? activeSession : null;

  const refresh = async () => {
    if (conversationKind !== "direct") {
      setLocations([]);
      return;
    }
    try {
      const result = await trpc.chat.liveLocations.query({ conversationId });
      setLocations(result as LiveLocation[]);
    } catch (cause: any) {
      setError(cause?.message || "Não foi possível atualizar a localização.");
    }
  };

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 12_000);
    return () => clearInterval(timer);
  }, [conversationId, conversationKind]);

  useEffect(() => {
    if (!activeSession) return;
    let canceled = false;
    let subscription: Location.LocationSubscription | null = null;
    const observe = async () => {
      try {
        const next = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.Balanced, timeInterval: 15_000, distanceInterval: 10 },
          location => {
            currentPosition.current = {
              latitude: location.coords.latitude,
              longitude: location.coords.longitude,
              accuracyMeters: location.coords.accuracy ?? null,
            };
          },
        );
        if (canceled) next.remove();
        else subscription = next;
      } catch {
        setError("O Android parou de fornecer sua localização. O compartilhamento ficará invisível se parar de atualizar.");
      }
    };
    void observe();
    const timer = setInterval(() => {
      if (Date.now() >= new Date(activeSession.expiresAt).getTime()) {
        void trpc.chat.stopLiveLocation.mutate({ conversationId: activeSession.conversationId }).catch(() => undefined);
        setActiveSession(null);
        return;
      }
      if (AppState.currentState !== "active") return;
      const position = currentPosition.current;
      if (!position) return;
      void trpc.chat.heartbeatLiveLocation.mutate({ sessionKey: activeSession.sessionKey, ...position })
        .then(() => void trpc.chat.liveLocations.query({ conversationId: activeSession.conversationId })
          .then((result: LiveLocation[]) => setLocations(result)))
        .catch(() => {
          setActiveSession(null);
          setError("O compartilhamento terminou ou perdeu autorização.");
        });
    }, 15_000);
    return () => {
      canceled = true;
      subscription?.remove();
      clearInterval(timer);
    };
  }, [activeSession]);

  if (conversationKind !== "direct") return null;

  const startSharing = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) throw new Error("Permita a localização enquanto usa o Chatinova para compartilhar.");
      const location = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const position: Coordinates = {
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
        accuracyMeters: location.coords.accuracy ?? null,
      };
      const result = await trpc.chat.startLiveLocation.mutate({ conversationId, ...position });
      currentPosition.current = position;
      setActiveSession({ conversationId, sessionKey: result.sessionKey, expiresAt: result.expiresAt });
      await refresh();
    } catch (cause: any) {
      setError(cause?.message || "Não foi possível iniciar o compartilhamento.");
    } finally {
      setBusy(false);
    }
  };

  const stopSharing = async () => {
    setBusy(true);
    setError("");
    try {
      await trpc.chat.stopLiveLocation.mutate({ conversationId });
      if (activeSession?.conversationId === conversationId) setActiveSession(null);
      await refresh();
    } catch (cause: any) {
      setError(cause?.message || "Não foi possível parar o compartilhamento.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ marginHorizontal: 18, marginBottom: 8, padding: 10, borderRadius: 12, backgroundColor: "#102B46", borderWidth: 1, borderColor: "#254260" }}>
      <Text style={{ color: colors.text, fontWeight: "800", fontSize: 12 }}>Localização ao vivo</Text>
      {mySession || mine ? (
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 6 }}>
          <Text style={{ color: "#A5F3D4", fontSize: 11, flex: 1 }}>Sua localização está sendo compartilhada nesta conversa.</Text>
          <Pressable onPress={() => void stopSharing()} disabled={busy} accessibilityRole="button" style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: "#572B3A", opacity: busy ? 0.5 : 1 }}>
            <Text style={{ color: "#FFD5DE", fontSize: 11, fontWeight: "800" }}>{busy ? "…" : "Parar"}</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable onPress={() => void startSharing()} disabled={busy} accessibilityRole="button" style={{ alignSelf: "flex-start", marginTop: 7, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, backgroundColor: "#164D68", opacity: busy ? 0.5 : 1 }}>
          <Text style={{ color: colors.text, fontSize: 11, fontWeight: "800" }}>{busy ? "Obtendo localização…" : "Compartilhar minha localização por até 1 h"}</Text>
        </Pressable>
      )}
      {locations.filter(location => !location.mine).map(location => (
        <Pressable key={location.userId} onPress={() => void Linking.openURL(mapUrl(location.latitude, location.longitude))} accessibilityRole="link" style={{ marginTop: 7 }}>
          <Text style={{ color: colors.cyan, fontSize: 11, fontWeight: "700" }}>{location.name} compartilha localização · tocar para abrir mapa</Text>
          <Text style={{ color: colors.muted, fontSize: 10 }}>Atualizada às {new Date(location.updatedAt).toLocaleTimeString()} · termina às {new Date(location.expiresAt).toLocaleTimeString()}</Text>
        </Pressable>
      ))}
      {error ? <Text style={{ color: "#FF9E9E", fontSize: 10, marginTop: 5 }}>{error}</Text> : null}
      <Text style={{ color: colors.muted, fontSize: 9, lineHeight: 13, marginTop: 6 }}>A outra pessoa desta conversa verá a localização exata enquanto estiver ativa. Você pode parar a qualquer momento; se o app parar de atualizar, ela some em cerca de 1 minuto. Nunca há rastreamento em segundo plano.</Text>
    </View>
  );
}
