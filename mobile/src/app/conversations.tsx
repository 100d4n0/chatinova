import React, { useCallback, useRef, useState } from "react";
import { FlatList, Pressable, Text, View, RefreshControl } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Page, colors } from "../components/ui";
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
      if (focused.current) setError(e.message || "Falha ao carregar conversas.");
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
        <Pressable onPress={() => void logout()} accessibilityRole="button">
          <Text style={{ color: colors.cyan, fontWeight: "700" }}>Sair</Text>
        </Pressable>
      </View>

      <Pressable
        onPress={() => router.push("/contacts")}
        accessibilityRole="button"
        accessibilityLabel="Abrir contatos para encontrar contas Chatinova"
        style={{
          backgroundColor: "#164D68",
          borderRadius: 13,
          padding: 14,
          marginBottom: 14,
          alignItems: "center",
        }}
      >
        <Text style={{ color: colors.text, fontWeight: "700" }}>Contatos</Text>
      </Pressable>

      {error ? <Text style={{ color: "#FF8A8A", marginBottom: 12 }}>{error}</Text> : null}
      <FlatList
        data={items}
        keyExtractor={(item, index) => String(item.id ?? item.conversationId ?? index)}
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
            {error ? "Verifique a conexão com a API e tente novamente." : "Nenhuma conversa por enquanto. Abra Contatos para encontrar alguém."}
          </Text>
        }
        renderItem={({ item }) => {
          const id = Number(item.id);
          const title = item.title ?? "Conversa";
          const preview = item.lastMessage?.preview ?? "Abra para ver as mensagens";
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
              <Text style={{ color: colors.text, fontWeight: "700", fontSize: 16 }}>{title}</Text>
              <Text numberOfLines={1} style={{ color: colors.muted, marginTop: 5 }}>{preview}</Text>
            </Pressable>
          );
        }}
      />
    </Page>
  );
}
