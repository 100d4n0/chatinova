import React, { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Pressable, Text, View, RefreshControl } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Field, Page, colors } from "../components/ui";
import { Avatar } from "../components/Avatar";
import { trpc } from "../lib/api";
import { useSession } from "./_layout";

type Person = {
  id: number;
  name: string | null;
  username: string;
  avatarUrl: string | null;
  bio: string | null;
};

export default function ConversationsScreen() {
  const { setToken } = useSession();
  const [items, setItems] = useState<any[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [search, setSearch] = useState("");
  const [screenFocused, setScreenFocused] = useState(false);
  const [searching, setSearching] = useState(false);
  const [openingId, setOpeningId] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const focused = useRef(false);
  const inFlight = useRef(false);
  const searchGeneration = useRef(0);

  const load = useCallback(async () => {
    if (!focused.current || inFlight.current) return;
    inFlight.current = true;
    try {
      const data = await trpc.chat.conversations.query();
      if (focused.current) {
        setItems(data as any[]);
        setError("");
      }
    } catch (e: any) {
      if (focused.current)
        setError(e.message || "Falha ao carregar conversas.");
    } finally {
      inFlight.current = false;
      if (focused.current) setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      setScreenFocused(true);
      void load();
      const id = setInterval(() => void load(), 5000);
      return () => {
        focused.current = false;
        setScreenFocused(false);
        clearInterval(id);
      };
    }, [load])
  );

  useEffect(() => {
    const generation = ++searchGeneration.current;
    const query = search.trim();
    if (!screenFocused || !query) {
      setPeople([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const matches = await trpc.chat.searchUsers.query({ query });
        if (searchGeneration.current === generation)
          setPeople(matches as Person[]);
      } catch (e: any) {
        if (searchGeneration.current === generation)
          setError(e.message || "Não foi possível buscar pessoas.");
      } finally {
        if (searchGeneration.current === generation) setSearching(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [search, screenFocused]);

  const logout = async () => {
    try {
      await trpc.auth.logout.mutate();
    } catch {}
    await setToken(null);
    router.replace("/login");
  };

  const startChat = async (person: Person) => {
    if (openingId !== null) return;
    setOpeningId(person.id);
    setError("");
    try {
      const result = await trpc.chat.startDirect.mutate({ peerId: person.id });
      router.push({
        pathname: "/chat/[id]",
        params: { id: String(result.conversationId) },
      });
    } catch (e: any) {
      setError(e.message || "Não foi possível iniciar a conversa.");
    } finally {
      setOpeningId(null);
    }
  };

  return (
    <Page style={{ paddingTop: 32 }}>
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 15,
        }}
      >
        <View>
          <Text
            style={{
              color: colors.cyan,
              fontSize: 13,
              fontWeight: "700",
              letterSpacing: 2,
            }}
          >
            NEXOCHAT
          </Text>
          <Text
            style={{
              color: colors.text,
              fontSize: 27,
              fontWeight: "800",
              marginTop: 5,
            }}
          >
            Conversas
          </Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
          <Pressable
            onPress={() => router.push("/profile")}
            accessibilityRole="button"
            accessibilityLabel="Abrir meu perfil"
          >
            <Text style={{ color: colors.cyan, fontWeight: "700" }}>
              Meu perfil
            </Text>
          </Pressable>
          <Pressable onPress={() => void logout()} accessibilityRole="button">
            <Text style={{ color: colors.cyan, fontWeight: "700" }}>Sair</Text>
          </Pressable>
        </View>
      </View>
      <Field
        placeholder="Buscar por @usuário ou telefone"
        value={search}
        onChangeText={setSearch}
        autoCapitalize="none"
        accessibilityLabel="Buscar pessoas por nome de usuário ou telefone"
      />
      {search.trim() ? (
        <View style={{ marginBottom: 12 }}>
          <Text
            style={{ color: colors.cyan, fontWeight: "700", marginBottom: 8 }}
          >
            Pessoas encontradas
          </Text>
          {searching ? (
            <Text style={{ color: colors.muted, paddingVertical: 8 }}>
              Buscando…
            </Text>
          ) : people.length ? (
            people.map(person => (
              <Pressable
                key={person.id}
                onPress={() => void startChat(person)}
                disabled={openingId !== null}
                accessibilityRole="button"
                style={{
                  backgroundColor: colors.panel,
                  borderColor: "#193553",
                  borderWidth: 1,
                  borderRadius: 14,
                  padding: 13,
                  marginBottom: 7,
                  opacity: openingId === person.id ? 0.6 : 1,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                  <Avatar name={person.name} username={person.username} avatarUrl={person.avatarUrl} size={44} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={1} style={{ color: colors.text, fontWeight: "700" }}>
                      {person.name || person.username}
                    </Text>
                    <Text numberOfLines={2} style={{ color: colors.muted, marginTop: 3 }}>
                      @{person.username}
                      {person.bio ? ` · ${person.bio}` : ""}
                    </Text>
                  </View>
                </View>
              </Pressable>
            ))
          ) : (
            <Text style={{ color: colors.muted, paddingVertical: 8 }}>
              Nenhuma pessoa encontrada. Digite um username completo ou pelo
              menos 8 dígitos do telefone.
            </Text>
          )}
        </View>
      ) : null}
      {error ? (
        <Text style={{ color: "#FF8A8A", marginBottom: 12 }}>{error}</Text>
      ) : null}
      <FlatList
        data={items}
        keyExtractor={(item, index) =>
          String(item.id ?? item.conversationId ?? index)
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.cyan}
            onRefresh={() => {
              setRefreshing(true);
              void load();
            }}
          />
        }
        ListEmptyComponent={
          <Text style={{ color: colors.muted, marginTop: 24 }}>
            {error
              ? "Verifique a conexão com a API e tente novamente."
              : "Nenhuma conversa por enquanto."}
          </Text>
        }
        renderItem={({ item }) => {
          const id = Number(item.id);
          const title = item.title ?? "Conversa";
          const preview =
            item.lastMessage?.preview ?? "Abra para ver as mensagens";
          return (
            <Pressable
              onPress={() =>
                router.push({
                  pathname: "/chat/[id]",
                  params: { id: String(id) },
                })
              }
              accessibilityRole="button"
              style={{
                backgroundColor: colors.panel,
                borderColor: "#193553",
                borderWidth: 1,
                borderRadius: 16,
                padding: 16,
                marginBottom: 11,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <Avatar
                  name={item.peer?.name ?? title}
                  username={item.peer?.username}
                  avatarUrl={item.avatarUrl ?? item.peer?.avatarUrl}
                  size={48}
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={{ color: colors.text, fontWeight: "700", fontSize: 16 }}>
                    {title}
                  </Text>
                  <Text numberOfLines={1} style={{ color: colors.muted, marginTop: 5 }}>
                    {preview}
                  </Text>
                </View>
              </View>
            </Pressable>
          );
        }}
      />
    </Page>
  );
}
