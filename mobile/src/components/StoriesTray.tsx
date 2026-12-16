import React, { useCallback, useEffect, useState } from "react";
import { Alert, Image, Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { VideoView, useVideoPlayer, type VideoSource } from "expo-video";
import * as SecureStore from "expo-secure-store";
import { colors } from "./ui";
import { API_BASE_URL, TOKEN_KEY, trpc } from "../lib/api";

type Story = { id: number; kind: "text" | "image" | "video"; body: string | null; createdAt: string; expiresAt: string; durationHours: number; viewCount: number | null };
type StoryGroup = { user: { id: number; name: string; username: string; avatarUrl: string | null; isOwn: boolean }; stories: Story[] };
const MAX_BYTES = 25 * 1024 * 1024;
const STORY_DURATIONS = [
  { hours: 1, label: "1 hora" },
  { hours: 6, label: "6 horas" },
  { hours: 12, label: "12 horas" },
  { hours: 24, label: "1 dia" },
  { hours: 168, label: "7 dias" },
  { hours: 720, label: "30 dias" },
] as const;

function storyExpiryLabel(expiresAt: string): string {
  const remainingMs = new Date(expiresAt).getTime() - Date.now();
  if (remainingMs <= 0) return "Story expirado";
  const minutes = Math.ceil(remainingMs / 60_000);
  if (minutes < 60) return `Expira em ${minutes} min`;
  const hours = Math.ceil(minutes / 60);
  if (hours < 24) return `Expira em ${hours} h`;
  const days = Math.ceil(hours / 24);
  return `Expira em ${days} ${days === 1 ? "dia" : "dias"}`;
}

function StoryVideo({ source }: { source: VideoSource }) {
  const player = useVideoPlayer(source, videoPlayer => {
    videoPlayer.play();
  });
  return <VideoView player={player} nativeControls contentFit="contain" style={{ width: "100%", height: "72%" }} />;
}

export function StoriesTray() {
  const [groups, setGroups] = useState<StoryGroup[]>([]);
  const [composer, setComposer] = useState(false);
  const [body, setBody] = useState("");
  const [mediaAsset, setMediaAsset] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [durationHours, setDurationHours] = useState(24);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState<{ group: number; index: number } | null>(null);
  const [mediaUrl, setMediaUrl] = useState("");
  const [mediaHeaders, setMediaHeaders] = useState<Record<string, string>>({});
  const [mediaFailed, setMediaFailed] = useState(false);
  const [mediaApiFailed, setMediaApiFailed] = useState(false);
  const [blockedByMe, setBlockedByMe] = useState(false);

  const load = useCallback(async () => {
    try { setGroups(await trpc.chat.stories.query()); } catch { /* keep prior data during transient network errors */ }
  }, []);
  useEffect(() => { void load(); const id = setInterval(() => void load(), 60_000); return () => clearInterval(id); }, [load]);

  const currentGroup = active ? groups[active.group] : null;
  const currentStory = currentGroup?.stories[active?.index ?? 0];
  useEffect(() => {
    let alive = true;
    setMediaUrl("");
    setMediaHeaders({});
    setMediaFailed(false);
    setMediaApiFailed(false);
    if (currentStory && currentStory.kind !== "text") {
      trpc.chat.storyMedia.query({ storyId: currentStory.id }).then(async (result: any) => {
        if (!alive) return;
        if (result.requiresAuth) {
          const token = await SecureStore.getItemAsync(TOKEN_KEY);
          if (!token) throw new Error("Sessão ausente");
          setMediaHeaders({ "x-nexo-token": token, "x-client-platform": "mobile" });
          setMediaUrl(new URL(result.url, API_BASE_URL).toString());
        } else {
          setMediaUrl(result.url);
        }
      }).catch(() => { if (alive) setMediaApiFailed(true); });
    }
    return () => { alive = false; };
  }, [currentStory?.id]);
  useEffect(() => {
    if (!currentStory || currentGroup?.user.isOwn) return;
    trpc.chat.viewStory.mutate({ storyId: currentStory.id }).catch(() => {});
  }, [currentStory?.id, currentGroup?.user.isOwn]);
  useEffect(() => {
    let alive = true;
    if (!currentGroup || currentGroup.user.isOwn) {
      setBlockedByMe(false);
      return;
    }
    trpc.chat.blockStatus.query({ targetUserId: currentGroup.user.id })
      .then((status: any) => { if (alive) setBlockedByMe(Boolean(status?.blockedByMe)); })
      .catch(() => {});
    return () => { alive = false; };
  }, [currentGroup?.user.id, currentGroup?.user.isOwn]);

  const chooseMedia = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return Alert.alert("Permissão necessária", "Permita acesso às fotos e vídeos para escolher a mídia do Story.");
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images", "videos"], quality: 0.85 });
    if (!result.canceled) setMediaAsset(result.assets[0] ?? null);
  };

  const publish = async () => {
    if (!body.trim() && !mediaAsset) return Alert.alert("Story vazio", "Escreva algo ou escolha uma foto/vídeo.");
    setBusy(true);
    try {
      let attachmentKey: string | undefined;
      let attachmentMime: string | undefined;
      if (mediaAsset) {
        const isVideo = mediaAsset.type === "video" || Boolean(mediaAsset.mimeType?.toLowerCase().startsWith("video/"));
        const mime = mediaAsset.mimeType?.toLowerCase() || (isVideo ? "video/mp4" : "image/jpeg");
        if ((!mime.startsWith("image/") && !mime.startsWith("video/")) || mime === "image/svg+xml") {
          throw new Error("Escolha uma foto ou vídeo compatível.");
        }
        const fileName = mediaAsset.fileName || (isVideo ? "story.mp4" : "story.jpg");
        const response = await fetch(mediaAsset.uri);
        const blob = await response.blob();
        const size = blob.size || mediaAsset.fileSize || 0;
        if (!size || size > MAX_BYTES) throw new Error("A foto ou vídeo pode ter até 25 MB.");
        const signed = await trpc.files.presignStory.mutate({ fileName, mimeType: mime, size, serverUpload: true });
        let uploaded: Response;
        if (signed.uploadMode === "local" || signed.uploadMode === "server") {
          const token = await SecureStore.getItemAsync(TOKEN_KEY);
          uploaded = await fetch(new URL(signed.uploadUrl, API_BASE_URL).toString(), {
            method: "POST",
            headers: {
              "content-type": signed.mimeType,
              "x-client-platform": "mobile",
              "x-story-key": signed.key,
              ...(token ? { "x-nexo-token": token } : {}),
            },
            body: blob,
          });
        } else {
          const form = new FormData();
          Object.entries(signed.uploadFields as Record<string, string>).forEach(([key, value]) => form.append(key, value));
          form.append("file", { uri: mediaAsset.uri, name: fileName, type: mime } as any);
          uploaded = await fetch(signed.uploadUrl, { method: "POST", body: form });
        }
        if (!uploaded.ok) throw new Error("Não foi possível enviar a foto ou o vídeo.");
        attachmentKey = signed.key;
        attachmentMime = signed.mimeType;
      }
      await trpc.chat.createStory.mutate({ body: body.trim() || undefined, attachmentKey, attachmentMime, durationHours });
      setBody("");
      setMediaAsset(null);
      setDurationHours(24);
      setComposer(false);
      await load();
    } catch (error: any) {
      Alert.alert("Não foi possível publicar", error?.message || "Tente novamente.");
    } finally {
      setBusy(false);
    }
  };

  const advance = () => {
    if (!active || !currentGroup) return setActive(null);
    if (active.index + 1 < currentGroup.stories.length) setActive({ ...active, index: active.index + 1 });
    else setActive(active.group + 1 < groups.length ? { group: active.group + 1, index: 0 } : null);
  };

  const toggleBlock = () => {
    if (!currentGroup || currentGroup.user.isOwn) return;
    const targetUserId = currentGroup.user.id;
    Alert.alert(
      blockedByMe ? "Desbloquear esta pessoa?" : "Bloquear esta pessoa?",
      blockedByMe
        ? "Vocês voltarão a poder ver os Stories um do outro, se ainda tiverem uma conversa direta."
        : "Vocês deixarão de ver os Stories um do outro nesta conta.",
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: blockedByMe ? "Desbloquear" : "Bloquear",
          style: blockedByMe ? "default" : "destructive",
          onPress: () => {
            const action = blockedByMe ? trpc.chat.unblockUser : trpc.chat.blockUser;
            action.mutate({ targetUserId })
              .then(() => {
                setBlockedByMe(!blockedByMe);
                if (!blockedByMe) setActive(null);
                return load();
              })
              .catch((error: any) => Alert.alert("Não foi possível alterar o bloqueio", error?.message || "Tente novamente."));
          },
        },
      ]
    );
  };

  return <View style={{ marginBottom: 12 }}>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingVertical: 4 }}>
      <Pressable onPress={() => setComposer(true)} style={{ alignItems: "center", width: 64 }}>
        <View style={{ width: 52, height: 52, borderRadius: 26, borderWidth: 2, borderStyle: "dashed", borderColor: colors.cyan, alignItems: "center", justifyContent: "center" }}><Text style={{ color: colors.cyan, fontSize: 24 }}>＋</Text></View>
        <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11, marginTop: 4 }}>Seu Story</Text>
      </Pressable>
      {groups.map((group, index) => <Pressable key={group.user.id} onPress={() => setActive({ group: index, index: 0 })} style={{ alignItems: "center", width: 64 }}>
        <View style={{ width: 52, height: 52, borderRadius: 26, padding: 2, backgroundColor: colors.cyan }}>
          {group.user.avatarUrl ? <Image source={{ uri: group.user.avatarUrl }} style={{ width: 48, height: 48, borderRadius: 24 }} /> : <View style={{ flex: 1, borderRadius: 24, backgroundColor: colors.panel, alignItems: "center", justifyContent: "center" }}><Text style={{ color: colors.text, fontWeight: "700" }}>{group.user.name.slice(0, 1).toUpperCase()}</Text></View>}
        </View>
        <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11, marginTop: 4 }}>{group.user.name}</Text>
      </Pressable>)}
    </ScrollView>

    <Modal visible={composer} transparent animationType="fade" onRequestClose={() => setComposer(false)}>
      <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,.78)", justifyContent: "center", padding: 20 }}>
        <ScrollView keyboardShouldPersistTaps="handled" style={{ backgroundColor: colors.panel, borderRadius: 18, maxHeight: "88%", borderWidth: 1, borderColor: colors.line }} contentContainerStyle={{ padding: 18 }}>
          <Text style={{ color: colors.text, fontSize: 20, fontWeight: "800", marginBottom: 6 }}>Novo Story</Text>
          <Text style={{ color: colors.muted, marginBottom: 14 }}>Fica publicado pelo período escolhido para pessoas com quem você já tem conversa direta.</Text>
          <TextInput value={body} onChangeText={setBody} maxLength={500} multiline placeholder="Escreva algo…" placeholderTextColor={colors.muted} style={{ minHeight: 100, color: colors.text, backgroundColor: "#071629", borderRadius: 12, padding: 12, textAlignVertical: "top" }} />
          <Text style={{ color: colors.muted, marginTop: 14, marginBottom: 8 }}>Fica publicado por</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
            {STORY_DURATIONS.map(option => {
              const selected = durationHours === option.hours;
              return <Pressable key={option.hours} onPress={() => setDurationHours(option.hours)} disabled={busy} accessibilityRole="radio" accessibilityState={{ selected }} style={{ borderWidth: 1, borderColor: selected ? colors.cyan : colors.line, backgroundColor: selected ? "rgba(76,201,240,.14)" : "transparent", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 }}>
                <Text style={{ color: selected ? colors.cyan : colors.muted, fontSize: 12, fontWeight: selected ? "700" : "400" }}>{option.label}</Text>
              </Pressable>;
            })}
          </View>
          <Pressable disabled={busy} onPress={() => void chooseMedia()} style={{ padding: 12, opacity: busy ? 0.5 : 1 }}>
            <Text style={{ color: colors.cyan }}>{mediaAsset ? `${mediaAsset.type === "video" ? "Vídeo" : "Foto"}: ${mediaAsset.fileName || "selecionada"}` : "＋ Adicionar foto ou vídeo (até 25 MB)"}</Text>
          </Pressable>
          <Pressable disabled={busy} onPress={() => void publish()} style={{ backgroundColor: colors.cyan, borderRadius: 12, padding: 13, alignItems: "center", opacity: busy ? 0.6 : 1 }}><Text style={{ color: "#04121f", fontWeight: "800" }}>{busy ? "Publicando…" : "Publicar"}</Text></Pressable>
          <Pressable disabled={busy} onPress={() => setComposer(false)} style={{ padding: 12, alignItems: "center" }}><Text style={{ color: colors.muted }}>Cancelar</Text></Pressable>
        </ScrollView>
      </View>
    </Modal>

    <Modal visible={Boolean(active && currentStory)} transparent animationType="fade" onRequestClose={() => setActive(null)}>
      <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,.94)", alignItems: "center", justifyContent: "center", padding: 20 }}>
        {currentGroup && <View style={{ alignItems: "center", marginBottom: 18 }}>
          <Text style={{ color: "white", fontWeight: "700" }}>{currentGroup.user.name}</Text>
          {currentGroup.user.isOwn && currentStory && currentStory.viewCount !== null ? <Text style={{ color: "#aaa", fontSize: 12, marginTop: 3 }}>{currentStory.viewCount} {currentStory.viewCount === 1 ? "pessoa visualizou" : "pessoas visualizaram"}</Text> : null}
        </View>}
        {currentStory?.kind === "text" ? (
          <Text style={{ color: "white", fontSize: 25, textAlign: "center" }}>{currentStory.body}</Text>
        ) : mediaApiFailed ? (
          <Text accessibilityRole="alert" style={{ color: "#ffaaaa", textAlign: "center", maxWidth: 300 }}>Etapa 1: não foi possível obter o endereço da mídia do Story pela API.</Text>
        ) : mediaFailed ? (
          <Text accessibilityRole="alert" style={{ color: "#ffaaaa", textAlign: "center", maxWidth: 300 }}>Etapa 2: o endereço chegou, mas o aplicativo não conseguiu abrir a imagem.</Text>
        ) : !mediaUrl ? (
          <Text style={{ color: "white" }}>Carregando mídia…</Text>
        ) : currentStory?.kind === "video" ? (
          <StoryVideo key={currentStory.id} source={{ uri: mediaUrl, headers: mediaHeaders }} />
        ) : (
          <Image source={{ uri: mediaUrl, headers: mediaHeaders }} onError={() => setMediaFailed(true)} resizeMode="contain" style={{ width: "100%", height: "72%" }} />
        )}
        {currentStory?.body && currentStory.kind !== "text" ? <Text style={{ color: "white", marginTop: 10 }}>{currentStory.body}</Text> : null}
        <Text style={{ color: "#aaa", marginTop: 18, fontSize: 12 }}>{currentStory ? storyExpiryLabel(currentStory.expiresAt) : ""}</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 22, marginTop: 12 }}>
          {currentGroup?.user.isOwn && currentStory ? <Pressable onPress={() => trpc.chat.deleteStory.mutate({ storyId: currentStory.id }).then(() => load()).finally(() => setActive(null))} accessibilityRole="button"><Text style={{ color: "#ffaaaa" }}>Excluir Story</Text></Pressable> : null}
          {currentGroup && !currentGroup.user.isOwn ? <Pressable onPress={toggleBlock} accessibilityRole="button" style={{ padding: 8 }}><Text style={{ color: "#ffaaaa", fontWeight: "700" }}>{blockedByMe ? "Desbloquear" : "Bloquear"}</Text></Pressable> : null}
          {currentGroup && !currentGroup.user.isOwn && currentStory ? <Pressable onPress={() => Alert.alert("Denunciar Story", "Enviar esta denúncia para a equipe de moderação?", [{ text: "Cancelar", style: "cancel" }, { text: "Denunciar", style: "destructive", onPress: () => trpc.chat.reportUser.mutate({ targetUserId: currentGroup.user.id, storyId: currentStory.id, reason: "other", details: "Denúncia enviada pelo app móvel." }).then(() => Alert.alert("Denúncia enviada", "A equipe vai analisar o Story.")).catch((error: any) => Alert.alert("Não foi possível denunciar", error?.message || "Tente novamente.")) }])} accessibilityRole="button" style={{ padding: 8 }}><Text style={{ color: "#ffdd99" }}>Denunciar</Text></Pressable> : null}
          {currentStory ? <Pressable onPress={advance} accessibilityRole="button" style={{ padding: 8 }}><Text style={{ color: colors.cyan, fontWeight: "800" }}>Avançar ›</Text></Pressable> : null}
        </View>
        <Pressable onPress={() => setActive(null)} accessibilityRole="button" style={{ position: "absolute", top: 50, right: 24 }}><Text style={{ color: "white", fontSize: 22 }}>✕</Text></Pressable>
      </View>
    </Modal>
  </View>;
}
