import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  Text,
  View,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, ErrorText, Field, colors } from "../../components/ui";
import { api } from "../../lib/api";
import type { ConversationHeader, MessageView } from "../../lib/contract";
import { toAppError } from "../../lib/errors";
import { formatTime } from "../../lib/format";
import { usePolling } from "../../lib/use-polling";

const POLL_INTERVAL = 4_000;
const QUICK_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🔥", "🎉", "🙏"];

const ATTACHMENT_LABEL: Record<MessageView["kind"], string> = {
  text: "",
  image: "[Imagem]",
  video: "[Vídeo]",
  audio: "[Áudio]",
  file: "[Arquivo]",
  system: "",
};

function messageText(item: MessageView): string {
  if (item.deleted) return "Mensagem apagada";
  if (item.body && item.body.trim()) return item.body;
  return ATTACHMENT_LABEL[item.kind] || "Mensagem sem conteúdo";
}

function subtitleOf(header: ConversationHeader | null): string {
  if (!header) return "";
  const conversation = header.conversation;
  if (conversation.kind === "direct" && header.peer) {
    return header.peer.online ? "online" : header.peer.lastSeenLabel || "offline";
  }
  const count = conversation.memberCount;
  return `${count} ${count === 1 ? "membro" : "membros"}`;
}

export default function ChatScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const conversationId = Number(params.id);
  const validId = Number.isInteger(conversationId) && conversationId > 0;
  const insets = useSafeAreaInsets();

  const [messages, setMessages] = useState<MessageView[]>([]);
  const [header, setHeader] = useState<ConversationHeader | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(validId);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [reactionMessageId, setReactionMessageId] = useState<number | null>(null);

  const inFlight = useRef(false);
  const lastReadMessageId = useRef(0);
  const messagesRef = useRef<MessageView[]>([]);
  messagesRef.current = messages;

  const load = useCallback(async () => {
    if (!validId || inFlight.current) return;
    inFlight.current = true;
    try {
      const [page, conversationHeader] = await Promise.all([
        api.messages(conversationId),
        api.header(conversationId),
      ]);
      setMessages(page.messages);
      setHasMore(page.hasMore);
      setHeader(conversationHeader);
      setError("");
      const latestId = page.messages.reduce((max, message) => Math.max(max, message.id), 0);
      if (latestId > lastReadMessageId.current) {
        lastReadMessageId.current = latestId;
        void api.markRead(conversationId).catch(() => {});
      }
    } catch (e) {
      setError(toAppError(e).message);
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, [conversationId, validId]);

  usePolling(load, POLL_INTERVAL);

  const loadOlder = async () => {
    const oldest = messagesRef.current[0];
    if (!oldest || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await api.messages(conversationId, oldest.id);
      setMessages(current => {
        const known = new Set(current.map(message => message.id));
        return [...page.messages.filter(message => !known.has(message.id)), ...current];
      });
      setHasMore(page.hasMore);
    } catch (e) {
      setError(toAppError(e).message);
    } finally {
      setLoadingOlder(false);
    }
  };

  const send = async () => {
    const text = body.trim();
    if (!text || sending || !validId) return;
    setSending(true);
    setError("");
    try {
      const sent = await api.send(conversationId, text);
      setBody("");
      setMessages(current => [...current, sent]);
      lastReadMessageId.current = Math.max(lastReadMessageId.current, sent.id);
    } catch (e) {
      setError(toAppError(e).message);
    } finally {
      setSending(false);
    }
  };

  const react = async (messageId: number, emoji: string) => {
    try {
      await api.react(messageId, emoji);
      const refreshed = await api.messages(conversationId);
      setMessages(refreshed.messages);
      setReactionMessageId(null);
    } catch (e) {
      setError(toAppError(e).message);
    }
  };

  // A lista é invertida (mais nova embaixo), então o array precisa vir do mais novo ao mais antigo.
  const inverted = useMemo(() => [...messages].reverse(), [messages]);
  const title = header?.conversation.title || "Conversa";
  const subtitle = subtitleOf(header);

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: "#071A33" }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <View
        style={{
          paddingTop: insets.top + 12,
          paddingHorizontal: 16,
          paddingBottom: 12,
          flexDirection: "row",
          alignItems: "center",
          backgroundColor: "#0A2344",
        }}
      >
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Voltar para as conversas"
          hitSlop={12}
          style={{ paddingVertical: 4, paddingRight: 14 }}
        >
          <Text style={{ color: "#FFFFFF", fontSize: 28, lineHeight: 30 }}>‹</Text>
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 18, fontWeight: "800" }} numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={{ color: colors.cyan, fontSize: 12, marginTop: 2 }} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>

      {!validId ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
          <Text style={{ color: colors.danger, fontSize: 16, textAlign: "center" }}>
            Conversa inválida. Volte e escolha uma conversa da lista.
          </Text>
        </View>
      ) : loading ? (
        <ActivityIndicator color={colors.cyan} style={{ flex: 1 }} />
      ) : (
        <FlatList
          inverted
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 14, flexGrow: 1 }}
          data={inverted}
          keyExtractor={item => String(item.id)}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <View style={{ flex: 1, justifyContent: "center", alignItems: "center", paddingVertical: 40 }}>
              <Text style={{ color: colors.muted, textAlign: "center" }}>
                Ainda não há mensagens. Envie a primeira.
              </Text>
            </View>
          }
          ListFooterComponent={
            hasMore ? (
              <Pressable
                onPress={() => void loadOlder()}
                disabled={loadingOlder}
                accessibilityRole="button"
                accessibilityLabel="Carregar mensagens anteriores"
                accessibilityState={{ busy: loadingOlder, disabled: loadingOlder }}
                style={{ alignItems: "center", paddingVertical: 12 }}
              >
                {loadingOlder ? (
                  <ActivityIndicator color={colors.cyan} />
                ) : (
                  <Text style={{ color: colors.cyan, fontWeight: "600" }}>Carregar mensagens anteriores</Text>
                )}
              </Pressable>
            ) : undefined
          }
          renderItem={({ item }) => {
            if (item.kind === "system") {
              return (
                <Text style={{ color: colors.muted, fontSize: 12, textAlign: "center", marginVertical: 8 }}>
                  {messageText(item)}
                </Text>
              );
            }
            const text = messageText(item);
            const time = formatTime(item.createdAt);
            const sender = item.mine ? "Você" : item.senderName || "Participante";
            const meta = [time, item.edited ? "editada" : "", item.pinned ? "fixada" : ""]
              .filter(Boolean)
              .join(" · ");
            return (
              <Pressable
                accessible
                accessibilityLabel={`${sender}: ${text}. ${meta}`}
                onLongPress={() => setReactionMessageId(item.id)}
                style={{
                  alignSelf: item.mine ? "flex-end" : "flex-start",
                  backgroundColor: item.mine ? "#164D68" : colors.panel,
                  borderColor: item.mine ? "#2A7A99" : colors.line,
                  borderWidth: 1,
                  borderRadius: 14,
                  paddingHorizontal: 13,
                  paddingVertical: 8,
                  maxWidth: "84%",
                  marginBottom: 8,
                  opacity: item.deleted ? 0.7 : 1,
                }}
              >
                {!item.mine && item.senderName ? (
                  <Text style={{ color: colors.cyan, fontSize: 12, fontWeight: "700", marginBottom: 3 }} numberOfLines={1}>
                    {item.senderName}
                  </Text>
                ) : null}
                {item.replyTo ? (
                  <View
                    style={{
                      borderLeftColor: colors.cyan,
                      borderLeftWidth: 2,
                      paddingLeft: 8,
                      marginBottom: 6,
                    }}
                  >
                    <Text style={{ color: colors.muted, fontSize: 12 }} numberOfLines={2}>
                      {item.replyTo.senderName ? `${item.replyTo.senderName}: ` : ""}
                      {item.replyTo.body}
                    </Text>
                  </View>
                ) : null}
                <Text
                  style={{
                    color: item.deleted ? colors.muted : colors.text,
                    fontSize: 15,
                    lineHeight: 21,
                    fontStyle: item.deleted ? "italic" : "normal",
                  }}
                >
                  {text}
                </Text>
                <Text style={{ color: colors.muted, fontSize: 11, marginTop: 4, textAlign: "right" }}>{meta}</Text>
                {item.reactions.length ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 5 }}>
                    {item.reactions.map(reaction => (
                      <Pressable key={reaction.emoji} onPress={() => void react(item.id, reaction.emoji)} style={{ backgroundColor: reaction.mine ? "#1E638B" : colors.raised, borderRadius: 12, paddingHorizontal: 7, paddingVertical: 3, marginRight: 4, marginTop: 2 }}>
                        <Text style={{ color: colors.text, fontSize: 12 }}>{reaction.emoji} {reaction.count}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </Pressable>
            );
          }}
        />
      )}

      {validId ? (
        <View
          style={{
            paddingHorizontal: 14,
            paddingTop: 10,
            paddingBottom: Math.max(insets.bottom, 12),
            backgroundColor: "#0A2344",
          }}
        >
          <ErrorText>{error}</ErrorText>
          {reactionMessageId ? (
            <View style={{ backgroundColor: colors.panel, borderRadius: 18, paddingHorizontal: 8, paddingVertical: 7, marginBottom: 8, flexDirection: "row", justifyContent: "space-around" }}>
              {QUICK_EMOJIS.map(emoji => (
                <Pressable key={emoji} onPress={() => void react(reactionMessageId, emoji)} accessibilityLabel={`Reagir com ${emoji}`} hitSlop={8}>
                  <Text style={{ fontSize: 22 }}>{emoji}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <View style={{ flexDirection: "row", alignItems: "flex-end" }}>
            <Pressable onPress={() => setEmojiOpen(value => !value)} accessibilityRole="button" accessibilityLabel="Inserir emoji" style={{ width: 40, height: 48, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ fontSize: 23 }}>☺</Text>
            </Pressable>
            <Field
              placeholder="Escreva uma mensagem"
              accessibilityLabel="Mensagem"
              value={body}
              onChangeText={setBody}
              multiline
              maxLength={4000}
              style={{ flex: 1, marginBottom: 0 }}
              inputStyle={{ maxHeight: 110 }}
            />
            <Button
              title="Enviar"
              onPress={() => void send()}
              disabled={!body.trim()}
              loading={sending}
              accessibilityHint="Envia a mensagem para a conversa"
              style={{ marginTop: 0, marginLeft: 8, minHeight: 48, paddingHorizontal: 16, borderRadius: 24 }}
            />
          </View>
          {emojiOpen ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", backgroundColor: colors.panel, borderRadius: 14, padding: 10, marginTop: 8 }}>
              {QUICK_EMOJIS.concat(["✅", "✨", "💙", "👏", "🤝", "💡", "🚀", "😎"]).map(emoji => (
                <Pressable key={emoji} onPress={() => { setBody(value => `${value}${emoji}`); setEmojiOpen(false); }} style={{ width: "12.5%", alignItems: "center", paddingVertical: 7 }}>
                  <Text style={{ fontSize: 22 }}>{emoji}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}
