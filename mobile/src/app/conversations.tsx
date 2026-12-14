import React, { useCallback, useRef, useState } from "react";
import { FlatList, Pressable, Text, View, RefreshControl } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Page, colors } from "../components/ui";
import { Avatar } from "../components/Avatar";
import { StoriesTray } from "../components/StoriesTray";
import { trpc } from "../lib/api";
import { useSession } from "./_layout";

export default function ConversationsScreen() {
  const { setToken } = useSession();
  const [items, setItems] = useState<any[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const focused = useRef(false);
  const inFlight = useRef(false);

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
      void load();
      const id = setInterval(() => void load(), 5000);
      return () => {
        focused.current = false;
        clearInterval(id);
      };
    }, [load])
  );

  const logout = async () => {
    try {
      await trpc.auth.logout.mutate();
    } catch {}
    await setToken(null);
    router.replace("/login");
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
      {error ? (
        <Text style={{ color: "#FF8A8A", marginBottom: 12 }}>{error}</Text>
      ) : null}
      <Pressable
        onPress={() => router.push("/new-chat")}
        accessibilityRole="button"
        style={{ backgroundColor: "#164D68", borderRadius: 13, padding: 14, marginBottom: 14, alignItems: "center" }}
      >
        <Text style={{ color: colors.text, fontWeight: "700" }}>＋ Nova conversa por telefone ou @</Text>
      </Pressable>
      <Pressable
        onPress={() => router.push("/new-group")}
        accessibilityRole="button"
        style={{ backgroundColor: colors.panel, borderColor: colors.line, borderWidth: 1, borderRadius: 13, padding: 13, marginBottom: 14, alignItems: "center" }}
      >
        <Text style={{ color: colors.cyan, fontWeight: "700" }}>Criar grupo/canal ou entrar com convite</Text>
      </Pressable>
      <StoriesTray />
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
                  <Text numberOfLines={1} style={{ color: item.peer?.online ? "#62D6A4" : colors.muted, marginTop: 5 }}>
                    {item.kind === "direct" && item.peer?.online ? "online" : item.kind === "direct" ? item.peer?.lastSeenLabel || preview : preview}
                  </Text>
                  {item.kind === "direct" && item.peer?.online && preview ? (
                    <Text numberOfLines={1} style={{ color: colors.muted, marginTop: 2, fontSize: 12 }}>{preview}</Text>
                  ) : null}
                </View>
              </View>
            </Pressable>
          );
        }}
      />
    </Page>
  );
}
