import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  Text,
  View,
} from "react-native";
import { router } from "expo-router";
import { Avatar, Badge, Button, ErrorText, Field, Page, colors } from "../components/ui";
import { api } from "../lib/api";
import type { ConversationSummary, PublicUser } from "../lib/contract";
import { toAppError } from "../lib/errors";
import { firstName, formatListDate } from "../lib/format";
import { usePolling } from "../lib/use-polling";
import { useSession } from "./_layout";

const POLL_INTERVAL = 5_000;

export default function ConversationsScreen() {
  const { setToken } = useSession();
  const [items, setItems] = useState<ConversationSummary[]>([]);
  const [people, setPeople] = useState<PublicUser[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [openingId, setOpeningId] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [greeting, setGreeting] = useState("");

  const inFlight = useRef(false);
  const searchGeneration = useRef(0);

  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const data = await api.conversations();
      setItems(data);
      setError("");
    } catch (e) {
      setError(toAppError(e).message);
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, []);

  usePolling(load, POLL_INTERVAL);

  useEffect(() => {
    let active = true;
    api
      .me()
      .then(user => {
        if (active && user) setGreeting(firstName(user.name, user.username));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Busca com debounce e descarte de respostas antigas.
  useEffect(() => {
    const generation = ++searchGeneration.current;
    const query = search.trim();
    if (!query) {
      setPeople([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const matches = await api.searchUsers(query);
        if (searchGeneration.current === generation) setPeople(matches);
      } catch (e) {
        if (searchGeneration.current === generation) setError(toAppError(e).message);
      } finally {
        if (searchGeneration.current === generation) setSearching(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  const logout = () => {
    Alert.alert("Sair da conta", "Deseja encerrar a sessão neste aparelho?", [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Sair",
        style: "destructive",
        onPress: () => {
          void (async () => {
            try {
              await api.logout();
            } catch {
              // Mesmo sem rede, a sessão local é removida.
            }
            await setToken(null);
            router.replace("/login");
          })();
        },
      },
    ]);
  };

  const startChat = async (person: PublicUser) => {
    if (openingId !== null) return;
    setOpeningId(person.id);
    setError("");
    try {
      const result = await api.startDirect(person.id);
      router.push({ pathname: "/chat/[id]", params: { id: String(result.conversationId) } });
    } catch (e) {
      setError(toAppError(e).message);
    } finally {
      setOpeningId(null);
    }
  };

  const openConversation = (item: ConversationSummary) => {
    router.push({ pathname: "/chat/[id]", params: { id: String(item.id) } });
  };

  const searchActive = search.trim().length > 0;

  return (
    <Page>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 14 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.cyan, fontSize: 13, fontWeight: "700", letterSpacing: 2 }}>NEXOCHAT</Text>
          <Text style={{ color: colors.text, fontSize: 27, fontWeight: "800", marginTop: 4 }}>
            {greeting ? `Olá, ${greeting}` : "Conversas"}
          </Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Sair da conta" onPress={logout} hitSlop={10}>
          <Text style={{ color: colors.cyan, fontWeight: "700" }}>Sair</Text>
        </Pressable>
      </View>

      <Field
        label="Buscar pessoas"
        placeholder="@usuario ou telefone"
        value={search}
        onChangeText={setSearch}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        accessibilityLabel="Buscar pessoas por nome de usuário ou telefone"
      />

      {error ? (
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <View style={{ flex: 1 }}>
            <ErrorText>{error}</ErrorText>
          </View>
          <Button title="Tentar" quiet onPress={() => void load()} style={{ marginTop: 0, minHeight: 40, paddingHorizontal: 14 }} />
        </View>
      ) : null}

      {searchActive ? (
        <View style={{ marginBottom: 12 }}>
          <Text style={{ color: colors.cyan, fontWeight: "700", marginBottom: 8 }}>Pessoas encontradas</Text>
          {searching ? (
            <Text style={{ color: colors.muted, paddingVertical: 8 }}>Buscando…</Text>
          ) : people.length ? (
            people.map(person => (
              <Pressable
                key={person.id}
                onPress={() => void startChat(person)}
                disabled={openingId !== null}
                accessibilityRole="button"
                accessibilityLabel={`Conversar com ${person.name || person.username}, @${person.username}`}
                accessibilityState={{ disabled: openingId !== null, busy: openingId === person.id }}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  backgroundColor: colors.panel,
                  borderColor: colors.line,
                  borderWidth: 1,
                  borderRadius: 14,
                  padding: 12,
                  marginBottom: 7,
                  opacity: openingId !== null && openingId !== person.id ? 0.6 : 1,
                }}
              >
                <Avatar name={person.name || person.username} size={40} />
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={{ color: colors.text, fontWeight: "700" }} numberOfLines={1}>
                    {person.name || person.username}
                  </Text>
                  <Text style={{ color: colors.muted, marginTop: 2 }} numberOfLines={1}>
                    @{person.username}
                    {person.online ? " · online" : person.lastSeenLabel ? ` · ${person.lastSeenLabel}` : ""}
                  </Text>
                </View>
                {openingId === person.id ? <ActivityIndicator color={colors.cyan} /> : null}
              </Pressable>
            ))
          ) : (
            <Text style={{ color: colors.muted, paddingVertical: 8 }}>
              Nenhuma pessoa encontrada. Digite o @username completo ou ao menos 8 dígitos do telefone.
            </Text>
          )}
        </View>
      ) : null}

      {loading ? (
        <ActivityIndicator color={colors.cyan} style={{ marginTop: 32 }} />
      ) : (
        <FlatList
          style={{ flex: 1 }}
          data={items}
          keyExtractor={item => String(item.id)}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: 24 }}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.cyan} colors={[colors.cyan]} />
          }
          ListEmptyComponent={
            <Text style={{ color: colors.muted, marginTop: 24, lineHeight: 21 }}>
              {error
                ? "Não foi possível carregar suas conversas. Puxe a lista para tentar novamente."
                : "Nenhuma conversa por enquanto. Busque um colega pelo @username para começar."}
            </Text>
          }
          renderItem={({ item }) => {
            const preview = item.lastMessage
              ? `${item.lastMessage.senderId === null ? "" : `${firstName(item.lastMessage.senderName, "Alguém")}: `}${item.lastMessage.preview}`
              : "Abra para ver as mensagens";
            return (
              <Pressable
                onPress={() => openConversation(item)}
                accessibilityRole="button"
                accessibilityLabel={`${item.title}, ${preview}`}
                accessibilityHint={item.unread > 0 ? `${item.unread} mensagens não lidas` : "Abre a conversa"}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  backgroundColor: pressed ? colors.raised : colors.panel,
                  borderColor: colors.line,
                  borderWidth: 1,
                  borderRadius: 16,
                  padding: 14,
                  marginBottom: 10,
                })}
              >
                <Avatar name={item.title} size={46} />
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <View style={{ flexDirection: "row", alignItems: "center" }}>
                    <Text style={{ color: colors.text, fontWeight: "700", fontSize: 16, flex: 1 }} numberOfLines={1}>
                      {item.title}
                    </Text>
                    <Text style={{ color: colors.muted, fontSize: 12, marginLeft: 8 }}>
                      {formatListDate(item.lastMessageAt)}
                    </Text>
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", marginTop: 4 }}>
                    <Text
                      numberOfLines={1}
                      style={{ color: item.unread > 0 ? colors.text : colors.muted, flex: 1, fontSize: 14 }}
                    >
                      {preview}
                    </Text>
                    <View style={{ marginLeft: 8 }}>
                      <Badge value={item.unread} />
                    </View>
                  </View>
                  {item.kind !== "direct" ? (
                    <Text style={{ color: colors.muted, fontSize: 12, marginTop: 3 }}>
                      {item.kind === "channel" ? "Canal" : "Grupo"} · {item.memberCount}{" "}
                      {item.memberCount === 1 ? "membro" : "membros"}
                      {item.muted ? " · silenciada" : ""}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            );
          }}
        />
      )}
    </Page>
  );
}
