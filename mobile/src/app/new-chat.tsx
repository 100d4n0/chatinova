import React, { useEffect, useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";
import { router } from "expo-router";
import { Avatar } from "../components/Avatar";
import { ErrorText, Field, Page, colors } from "../components/ui";
import { trpc } from "../lib/api";

type Person = {
  id: number;
  name: string | null;
  username: string;
  avatarUrl: string | null;
  bio?: string | null;
  online?: boolean;
};

export default function NewChatScreen() {
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [searching, setSearching] = useState(false);
  const [startingId, setStartingId] = useState<number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const normalized = query.trim();
    if (normalized.length < 2) {
      setPeople([]);
      setSearching(false);
      return;
    }
    let active = true;
    setSearching(true);
    setError("");
    const timer = setTimeout(() => {
      void trpc.chat.searchUsers.query({ query: normalized })
        .then((results: Person[]) => { if (active) setPeople(results); })
        .catch((e: any) => { if (active) setError(e?.message || "Não foi possível buscar pessoas."); })
        .finally(() => { if (active) setSearching(false); });
    }, 350);
    return () => { active = false; clearTimeout(timer); };
  }, [query]);

  const openDirect = async (person: Person) => {
    if (startingId !== null) return;
    setStartingId(person.id);
    setError("");
    try {
      const result = await trpc.chat.startDirect.mutate({ peerId: person.id });
      router.replace({ pathname: "/chat/[id]", params: { id: String(result.conversationId) } });
    } catch (e: any) {
      setError(e?.message || "Não foi possível iniciar a conversa.");
      setStartingId(null);
    }
  };

  return (
    <Page style={{ paddingTop: 28 }}>
      <Pressable onPress={() => router.back()} accessibilityRole="button" style={{ alignSelf: "flex-start", paddingVertical: 8, marginBottom: 12 }}>
        <Text style={{ color: colors.cyan, fontWeight: "700" }}>‹ Voltar</Text>
      </Pressable>
      <Text style={{ color: colors.text, fontSize: 28, fontWeight: "800", marginBottom: 6 }}>Nova conversa</Text>
      <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 19, marginBottom: 16 }}>
        Busque pelo telefone verificado ou pelo @ da pessoa. Só conversas diretas contam como contato.
      </Text>
      <Field
        value={query}
        onChangeText={setQuery}
        placeholder="Telefone ou @usuário"
        keyboardType="default"
        autoCapitalize="none"
        returnKeyType="search"
        accessibilityLabel="Buscar pessoas por telefone ou nome de usuário"
      />
      <ErrorText>{error}</ErrorText>
      {searching ? <Text style={{ color: colors.muted, marginBottom: 10 }}>Buscando…</Text> : null}
      <FlatList
        keyboardShouldPersistTaps="handled"
        data={people}
        keyExtractor={item => String(item.id)}
        ListEmptyComponent={query.trim().length >= 2 && !searching ? (
          <Text style={{ color: colors.muted, marginTop: 18 }}>Nenhuma pessoa encontrada. Confira o número com DDD.</Text>
        ) : undefined}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => void openDirect(item)}
            disabled={startingId !== null}
            accessibilityRole="button"
            style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 13, marginBottom: 9, borderRadius: 14, borderWidth: 1, borderColor: "#193553", backgroundColor: colors.panel, opacity: startingId === item.id ? 0.55 : 1 }}
          >
            <Avatar name={item.name ?? item.username} username={item.username} avatarUrl={item.avatarUrl} size={44} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={{ color: colors.text, fontWeight: "700", fontSize: 15 }}>{item.name || item.username}</Text>
              <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12, marginTop: 3 }}>{item.username.startsWith("+") ? item.username : `@${item.username}`}</Text>
            </View>
            <Text style={{ color: colors.cyan, fontWeight: "700", fontSize: 12 }}>{startingId === item.id ? "Abrindo…" : "Conversar"}</Text>
          </Pressable>
        )}
      />
    </Page>
  );
}
