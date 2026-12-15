import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from "react-native";
import { router } from "expo-router";
import { Avatar, Badge, Button, ErrorText, Field, Page, colors } from "../components/ui";
import { api, clearPendingOtp } from "../lib/api";
import type { ConversationSummary, PublicUser } from "../lib/contract";
import { toAppError } from "../lib/errors";
import { firstName, formatListDate } from "../lib/format";
import { usePolling } from "../lib/use-polling";
import { useSession } from "./_layout";

const POLL_INTERVAL = 5_000;
type Filter = "all" | "unread" | "group" | "channel";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "Todas" },
  { key: "unread", label: "Não lidas" },
  { key: "group", label: "Grupos" },
  { key: "channel", label: "Canais" },
];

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
  const [filter, setFilter] = useState<Filter>("all");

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
            await clearPendingOtp();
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
  const filteredItems = useMemo(
    () => items.filter(item => {
      if (filter === "unread") return item.unread > 0;
      if (filter === "group" || filter === "channel") return item.kind === filter;
      return true;
    }),
    [filter, items]
  );
  const unreadTotal = items.reduce((total, item) => total + item.unread, 0);

  return (
    <Page>
      <View style={{ marginHorizontal: -20, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 20, backgroundColor: "#0A2344" }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <View>
            <Text style={{ color: colors.cyan, fontSize: 12, fontWeight: "800", letterSpacing: 2 }}>NEXOCHAT</Text>
            <Text style={{ color: colors.text, fontSize: 27, fontWeight: "800", marginTop: 5 }}>
              {greeting ? `Olá, ${greeting}` : "Suas mensagens"}
            </Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Sair da conta" onPress={logout} hitSlop={10} style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 20, paddingHorizontal: 13, paddingVertical: 8 }}>
            <Text style={{ color: colors.muted, fontWeight: "700", fontSize: 12 }}>Sair</Text>
          </Pressable>
        </View>
        <View style={{ flexDirection: "row", marginTop: 18 }}>
          <View style={{ flex: 1 }}><Text style={{ color: colors.text, fontSize: 20, fontWeight: "800" }}>{items.length}</Text><Text style={{ color: colors.muted, fontSize: 12, marginTop: 2 }}>conversas</Text></View>
          <View style={{ flex: 1 }}><Text style={{ color: colors.cyan, fontSize: 20, fontWeight: "800" }}>{unreadTotal}</Text><Text style={{ color: colors.muted, fontSize: 12, marginTop: 2 }}>não lidas</Text></View>
          <View style={{ flex: 1 }}><Text style={{ color: colors.success, fontSize: 20, fontWeight: "800" }}>{items.filter(item => item.kind === "group").length}</Text><Text style={{ color: colors.muted, fontSize: 12, marginTop: 2 }}>grupos</Text></View>
        </View>
      </View>

      <Field
        label="Buscar"
        placeholder="Nome, @usuário ou telefone"
        value={search}
        onChangeText={setSearch}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        accessibilityLabel="Buscar pessoas por nome de usuário ou telefone"
      />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 14, gap: 8 }}>
        {FILTERS.map(option => {
          const selected = filter === option.key;
          const count = option.key === "unread" ? unreadTotal : option.key === "group" ? items.filter(item => item.kind === "group").length : option.key === "channel" ? items.filter(item => item.kind === "channel").length : items.length;
          return (
            <Pressable key={option.key} onPress={() => setFilter(option.key)} accessibilityRole="tab" accessibilityState={{ selected }} style={{ flexDirection: "row", alignItems: "center", borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9, backgroundColor: selected ? colors.cyan : colors.panel, borderWidth: 1, borderColor: selected ? colors.cyan : colors.line }}>
              <Text style={{ color: selected ? colors.bg : colors.muted, fontSize: 13, fontWeight: "800" }}>{option.label}</Text>
              <Text style={{ color: selected ? colors.bg : colors.cyan, fontSize: 12, fontWeight: "800", marginLeft: 6 }}>{count}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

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
                  borderBottomColor: colors.line,
                  borderBottomWidth: 1,
                  paddingVertical: 12,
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
          data={filteredItems}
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
                : filter === "unread"
                  ? "Tudo em dia. Não há mensagens não lidas."
                  : filter === "group"
                    ? "Seus grupos aparecerão aqui quando você participar de um."
                    : filter === "channel"
                      ? "Seus canais aparecerão aqui quando você seguir um."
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
                  borderBottomColor: colors.line,
                  borderBottomWidth: 1,
                  paddingVertical: 15,
                  paddingHorizontal: 12,
                  marginBottom: 6,
                  borderRadius: 14,
                })}
              >
                <Avatar name={item.title} size={52} />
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
