import React, { useCallback, useRef, useState } from "react";
import {
  ActivityIndicator,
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
import { trpc } from "../../lib/api";

type MessageView = {
  id: number;
  body: string | null;
  mine: boolean;
  deleted: boolean;
  kind: string;
};

export default function ChatScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const conversationId = Number(params.id);
  const [messages, setMessages] = useState<MessageView[]>([]);
  const [title, setTitle] = useState("Conversa");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const focused = useRef(false);
  const inFlight = useRef(false);
  const lastReadMessageId = useRef(0);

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
      const [result, header] = await Promise.all([
        trpc.chat.messages.query({ conversationId, limit: 100 }),
        trpc.chat.header.query({ conversationId }),
      ]);
      if (!focused.current) return;
      setMessages(result.messages as MessageView[]);
      setTitle(header.conversation?.title || "Conversa");
      setAvatarUrl(header.conversation?.avatarUrl ?? null);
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
      </View>
      {loading ? (
        <ActivityIndicator color={colors.cyan} style={{ flex: 1 }} />
      ) : (
        <FlatList
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 15 }}
          data={messages}
          keyExtractor={item => String(item.id)}
          ListEmptyComponent={
            <Text
              style={{
                color: colors.muted,
                textAlign: "center",
                marginTop: 30,
              }}
            >
              Ainda não há mensagens.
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
                <Text
                  style={{ color: colors.text, fontSize: 15, lineHeight: 21 }}
                >
                  {text}
                </Text>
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
            onChangeText={setBody}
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
