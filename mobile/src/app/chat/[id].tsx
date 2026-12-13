import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  Text,
  View,
} from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Button, Field, colors } from "../../components/ui";
import { Avatar } from "../../components/Avatar";
import { AudioMessage } from "../../components/AudioMessage";
import { trpc } from "../../lib/api";
import * as FileSystem from "expo-file-system/legacy";
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from "expo-audio";

type MessageView = {
  id: number;
  body: string | null;
  mine: boolean;
  deleted: boolean;
  kind: string;
  readByPeer?: boolean | null;
  createdAt?: string;
  durationSec?: number | null;
};

export default function ChatScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const conversationId = Number(params.id);
  const [messages, setMessages] = useState<MessageView[]>([]);
  const [title, setTitle] = useState("Conversa");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [subtitle, setSubtitle] = useState("");
  const [typingNames, setTypingNames] = useState<string[]>([]);
  const [peerId, setPeerId] = useState<number | null>(null);
  const [blockedByMe, setBlockedByMe] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState<Array<{ id: number; body: string; createdAt: string; mine: boolean }>>([]);
  const [searching, setSearching] = useState(false);
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const focused = useRef(false);
  const inFlight = useRef(false);
  const lastReadMessageId = useRef(0);
  const lastTypingPing = useRef(0);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder);

  const load = useCallback(async () => {
    if (
      !Number.isInteger(conversationId) ||
      conversationId <= 0 ||
      !focused.current ||
      inFlight.current
    )
      return;
    inFlight.current = true;
    try {
      const [result, header, typing] = await Promise.all([
        trpc.chat.messages.query({ conversationId, limit: 100 }),
        trpc.chat.header.query({ conversationId }),
        trpc.chat.typing.query({ conversationId }),
      ]);
      if (!focused.current) return;
      setMessages(result.messages as MessageView[]);
      setTitle(header.conversation?.title || "Conversa");
      setAvatarUrl(header.conversation?.avatarUrl ?? null);
      setSubtitle(header.peer?.online ? "online" : header.peer?.lastSeenLabel ?? "");
      setTypingNames(typing as string[]);
      setPeerId(header.peer?.id ?? null);
      if (header.peer?.id) {
        const status = await trpc.chat.blockStatus.query({ targetUserId: header.peer.id });
        if (focused.current) setBlockedByMe(status.blockedByMe);
      } else {
        setBlockedByMe(false);
      }
      setError("");
      const latestId = result.messages.reduce(
        (max: number, message: { id: number }) => Math.max(max, message.id),
        0
      );
      if (latestId > lastReadMessageId.current) {
        lastReadMessageId.current = latestId;
        void trpc.chat.markRead.mutate({ conversationId }).catch(() => {});
      }
    } catch (e: any) {
      if (focused.current)
        setError(e.message || "Não foi possível carregar mensagens.");
    } finally {
      inFlight.current = false;
      if (focused.current) setLoading(false);
    }
  }, [conversationId]);

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      void load();
      const id = setInterval(() => void load(), 4000);
      return () => {
        focused.current = false;
        clearInterval(id);
      };
    }, [load])
  );

  useEffect(() => {
    const query = searchTerm.trim();
    if (!showSearch || query.length < 2) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let active = true;
    setSearching(true);
    const timer = setTimeout(() => {
      void trpc.chat.searchMessages.query({ conversationId, query })
        .then((results: any[]) => { if (active) setSearchResults(results); })
        .catch((e: any) => { if (active) setError(e.message || "Não foi possível buscar mensagens."); })
        .finally(() => { if (active) setSearching(false); });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [conversationId, searchTerm, showSearch]);

  const send = async () => {
    const text = body.trim();
    if (!text || sending) return;
    setSending(true);
    setError("");
    try {
      await trpc.chat.send.mutate({ conversationId, body: text, kind: "text" });
      setBody("");
      await load();
    } catch (e: any) {
      setError(e.message || "Não foi possível enviar.");
    } finally {
      setSending(false);
    }
  };

  const startRecording = async () => {
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setError("Permita o acesso ao microfone para gravar uma mensagem de voz.");
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setError("");
    } catch (e: any) {
      setError(e.message || "Não foi possível iniciar a gravação.");
    }
  };

  const stopAndSendRecording = async () => {
    if (!recorderState.isRecording || uploadingAudio) return;
    const durationSec = Math.max(1, Math.round(recorderState.durationMillis / 1000));
    setUploadingAudio(true);
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      const uri = recorder.uri;
      if (!uri) throw new Error("A gravação não foi salva.");
      const info = await FileSystem.getInfoAsync(uri);
      if (!info.exists || !info.size) throw new Error("Não foi possível ler a gravação.");
      if (info.size > 25 * 1024 * 1024) throw new Error("O áudio passou do limite de 25 MB.");
      const fileName = `voice-${Date.now()}.m4a`;
      const mimeType = "audio/mp4";
      const upload = await trpc.files.presign.mutate({ conversationId, fileName, mimeType, size: info.size });
      const form = new FormData();
      for (const [key, value] of Object.entries(upload.uploadFields)) form.append(key, String(value));
      form.append("file", { uri, name: fileName, type: mimeType } as any);
      const response = await fetch(upload.uploadUrl, { method: "POST", body: form });
      if (!response.ok) {
        const responseBody = await response.text().catch(() => "");
        const detail = /<Message>([^<]+)<\/Message>/i.exec(responseBody)?.[1];
        throw new Error(detail || `Falha ao enviar áudio ao armazenamento (HTTP ${response.status}).`);
      }
      await trpc.chat.send.mutate({
        conversationId,
        kind: "audio",
        attachmentKey: upload.key,
        attachmentName: fileName,
        attachmentMime: mimeType,
        attachmentSize: info.size,
        durationSec,
      });
      await load();
      setError("");
    } catch (e: any) {
      setError(e.message || "Não foi possível enviar o áudio.");
    } finally {
      setUploadingAudio(false);
    }
  };

  const toggleBlock = () => {
    if (!peerId) return;
    Alert.alert(blockedByMe ? "Desbloquear pessoa" : "Bloquear pessoa", blockedByMe ? "Esta pessoa poderá voltar a falar com você." : "Esta pessoa não poderá continuar falando com você nesta conversa.", [
      { text: "Cancelar", style: "cancel" },
      { text: blockedByMe ? "Desbloquear" : "Bloquear", style: blockedByMe ? "default" : "destructive", onPress: () => {
        const action = blockedByMe ? trpc.chat.unblockUser : trpc.chat.blockUser;
        void action.mutate({ targetUserId: peerId }).then(() => setBlockedByMe(!blockedByMe)).catch((e: any) => setError(e.message || "Não foi possível atualizar o bloqueio."));
      } },
    ]);
  };

  const report = (reason: "spam" | "harassment" | "other") => {
    if (!peerId) return;
    void trpc.chat.reportUser.mutate({ targetUserId: peerId, conversationId, reason })
      .then(() => Alert.alert("Denúncia enviada", "A equipe do Chatinova poderá analisar este relato."))
      .catch((e: any) => setError(e.message || "Não foi possível enviar a denúncia."));
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View
        style={{
          paddingTop: 52,
          paddingHorizontal: 18,
          paddingBottom: 14,
          flexDirection: "row",
          alignItems: "center",
          borderBottomColor: "#193553",
          borderBottomWidth: 1,
        }}
      >
        <Pressable onPress={() => router.back()} accessibilityRole="button">
          <Text style={{ color: colors.cyan, fontSize: 16, marginRight: 18 }}>
            ‹ Voltar
          </Text>
        </Pressable>
        <Avatar name={title} avatarUrl={avatarUrl} size={40} />
        <Text
          numberOfLines={1}
          style={{
            color: colors.text,
            fontSize: 19,
            fontWeight: "700",
            flex: 1,
            minWidth: 0,
            marginLeft: 12,
          }}
        >
          {title}
        </Text>
        <Pressable onPress={() => { setShowSearch(value => !value); setSearchTerm(""); }} accessibilityRole="button" accessibilityLabel="Buscar mensagens">
          <Text style={{ color: colors.cyan, fontWeight: "700", marginLeft: 8 }}>Buscar</Text>
        </Pressable>
      </View>
      {showSearch ? (
        <View style={{ paddingHorizontal: 16, paddingTop: 10 }}>
          <Field placeholder="Buscar no histórico (mín. 2 caracteres)" value={searchTerm} onChangeText={setSearchTerm} />
          {searchTerm.trim().length >= 2 ? <Text style={{ color: colors.muted, fontSize: 11, paddingTop: 5 }}>{searching ? "Buscando…" : `${searchResults.length} resultados`}</Text> : null}
        </View>
      ) : null}
      {typingNames.length > 0 || subtitle ? (
        <Text style={{ color: typingNames.length ? colors.cyan : colors.muted, paddingHorizontal: 76, paddingBottom: 8, fontSize: 12 }}>
          {typingNames.length ? `${typingNames.slice(0, 2).join(", ")} digitando…` : subtitle}
        </Text>
      ) : null}
      {peerId ? (
        <View style={{ flexDirection: "row", gap: 16, paddingHorizontal: 18, paddingBottom: 10 }}>
          <Pressable onPress={toggleBlock} accessibilityRole="button"><Text style={{ color: "#FF9E9E", fontSize: 12, fontWeight: "700" }}>{blockedByMe ? "Desbloquear" : "Bloquear"}</Text></Pressable>
          <Pressable onPress={() => Alert.alert("Denunciar pessoa", "Escolha um motivo para a denúncia.", [
            { text: "Spam", onPress: () => report("spam") },
            { text: "Abuso ou assédio", onPress: () => report("harassment") },
            { text: "Outro", onPress: () => report("other") },
            { text: "Cancelar", style: "cancel" },
          ])} accessibilityRole="button"><Text style={{ color: "#FFD37A", fontSize: 12, fontWeight: "700" }}>Denunciar</Text></Pressable>
        </View>
      ) : null}
      {loading ? (
        <ActivityIndicator color={colors.cyan} style={{ flex: 1 }} />
      ) : (
        <FlatList
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 15 }}
          data={(showSearch && searchTerm.trim().length >= 2 ? searchResults : messages) as MessageView[]}
          keyExtractor={item => String(item.id)}
          ListEmptyComponent={
            <Text
              style={{
                color: colors.muted,
                textAlign: "center",
                marginTop: 30,
              }}
            >
              {showSearch && searchTerm.trim().length >= 2 ? searching ? "Buscando mensagens…" : "Nenhuma mensagem encontrada." : "Ainda não há mensagens."}
            </Text>
          }
          renderItem={({ item }) => {
            const text = item.deleted
              ? "Mensagem apagada"
              : item.body ||
                (item.kind === "system" ? "Atualização da conversa" : "");
            return (
              <View
                style={{
                  alignSelf: item.mine ? "flex-end" : "flex-start",
                  backgroundColor: item.mine ? "#164D68" : colors.panel,
                  borderRadius: 15,
                  padding: 12,
                  maxWidth: "84%",
                  marginBottom: 9,
                }}
              >
                {item.kind === "audio" && !item.deleted ? (
                  <AudioMessage messageId={item.id} durationSec={item.durationSec} />
                ) : (
                  <Text style={{ color: colors.text, fontSize: 15, lineHeight: 21 }}>{text}</Text>
                )}
                {item.kind !== "system" && item.mine && item.readByPeer !== null ? (
                  <Text style={{ color: item.readByPeer ? colors.cyan : colors.muted, fontSize: 10, textAlign: "right", marginTop: 4 }}>
                    {item.readByPeer ? "✓✓ Lida" : "✓ Enviada"}
                  </Text>
                ) : null}
              </View>
            );
          }}
        />
      )}
      <View
        style={{ padding: 14, borderTopColor: "#193553", borderTopWidth: 1 }}
      >
        {error ? (
          <Text style={{ color: "#FF8A8A", marginBottom: 6 }}>{error}</Text>
        ) : null}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
          <Field
            placeholder="Escreva uma mensagem"
            value={body}
            onChangeText={value => {
              setBody(value);
              const now = Date.now();
              if (value.trim() && now - lastTypingPing.current > 1800) {
                lastTypingPing.current = now;
                void trpc.chat.ping.mutate({ conversationId }).catch(() => {});
              }
            }}
            multiline
            maxLength={4000}
            style={{
              flex: 1,
              color: colors.text,
              backgroundColor: colors.panel,
              borderColor: "#254260",
              borderWidth: 1,
              borderRadius: 13,
              paddingHorizontal: 14,
              paddingVertical: 11,
              maxHeight: 110,
            }}
          />
          <Pressable
            onPress={() => recorderState.isRecording ? void stopAndSendRecording() : void startRecording()}
            disabled={uploadingAudio}
            accessibilityRole="button"
            accessibilityLabel={recorderState.isRecording ? "Parar e enviar gravação" : "Gravar áudio"}
            style={{ paddingHorizontal: 10, paddingVertical: 11, borderRadius: 12, backgroundColor: recorderState.isRecording ? "#7F2638" : "#164D68", opacity: uploadingAudio ? 0.5 : 1 }}
          >
            <Text style={{ color: colors.text, fontWeight: "700", fontSize: 12 }}>{uploadingAudio ? "Enviando…" : recorderState.isRecording ? `Parar ${Math.round(recorderState.durationMillis / 1000)}s` : "Áudio"}</Text>
          </Pressable>
          <Button
            title={sending ? "…" : "Enviar"}
            onPress={send}
            disabled={!body.trim() || sending}
          />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
