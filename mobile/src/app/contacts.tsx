import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  Text,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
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

type CallHistoryItem = {
  id: string;
  mode: "audio" | "video";
  status: "ringing" | "accepted" | "declined" | "ended" | "missed";
  direction: "incoming" | "outgoing";
  createdAt: string | Date;
};

type DirectConversation = {
  id: number | string;
  kind: string;
  title?: string | null;
  avatarUrl?: string | null;
  peer?: {
    id?: number | string | null;
    name?: string | null;
    username?: string | null;
    avatarUrl?: string | null;
    online?: boolean;
    lastSeenLabel?: string | null;
  } | null;
};

function ContactAvatar({ name, uri, size = 46 }: { name: string; uri?: string | null; size?: number }) {
  const imageStyle = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View style={[imageStyle, { backgroundColor: "#164D68", alignItems: "center", justifyContent: "center", overflow: "hidden" }]}>
      {uri ? (
        <Image source={{ uri }} style={imageStyle} />
      ) : (
        <Text style={{ color: colors.text, fontWeight: "800", fontSize: size * 0.42 }}>
          {name.trim().charAt(0).toLocaleUpperCase("pt-BR") || "?"}
        </Text>
      )}
    </View>
  );
}

function openConversation(id: number | string) {
  router.push({ pathname: "/chat/[id]", params: { id: String(id) } });
}

function personLabel(username: string) {
  return username.startsWith("+") ? username : `@${username}`;
}

function canSearchContactTerm(value: string) {
  const term = value.trim();
  if (term.startsWith("@")) return term.slice(1).length >= 3;
  if (/^[+\d\s().-]+$/.test(term)) return term.replace(/\D/g, "").length >= 8;
  return term.length >= 3;
}

export default function ContactsScreen() {
  const [conversations, setConversations] = useState<DirectConversation[]>([]);
  const [contactsLoading, setContactsLoading] = useState(true);
  const [contactsError, setContactsError] = useState("");
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [startingId, setStartingId] = useState<number | null>(null);
  const [callHistory, setCallHistory] = useState<Record<string, CallHistoryItem[]>>({});
  const focused = useRef(false);

  const loadContacts = useCallback(async () => {
    if (!focused.current) return;
    setContactsLoading(true);
    try {
      const result = (await trpc.chat.conversations.query()) as DirectConversation[];
      if (focused.current) {
        const direct = result.filter(item => item.kind === "direct");
        setConversations(direct);
        setCallHistory({});
        setContactsError("");
        const histories = await Promise.all(direct.map(async item => {
          try {
            const history = await trpc.chat.callHistory.query({ conversationId: Number(item.id), limit: 5 }) as CallHistoryItem[];
            return [String(item.id), history] as const;
          } catch {
            return [String(item.id), []] as const;
          }
        }));
        if (focused.current) setCallHistory(Object.fromEntries(histories));
      }
    } catch (error: any) {
      if (focused.current) {
        setContactsError(error?.message || "Não foi possível carregar os contatos.");
      }
    } finally {
      if (focused.current) setContactsLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      void loadContacts();
      return () => {
        focused.current = false;
      };
    }, [loadContacts])
  );

  useEffect(() => {
    const normalized = query.trim();
    if (!canSearchContactTerm(normalized)) {
      setPeople([]);
      setSearching(false);
      setSearchError("");
      return;
    }

    let active = true;
    setPeople([]);
    setSearching(true);
    setSearchError("");
    const timer = setTimeout(() => {
      void trpc.chat.searchUsers
        .query({ query: normalized })
        .then((results: Person[]) => {
          if (active) setPeople(results);
        })
        .catch((error: any) => {
          if (active) setSearchError(error?.message || "Não foi possível buscar contas.");
        })
        .finally(() => {
          if (active) setSearching(false);
        });
    }, 350);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);

  const conversationByPeerId = useMemo(() => {
    const map = new Map<string, DirectConversation>();
    for (const conversation of conversations) {
      if (conversation.peer?.id != null) {
        map.set(String(conversation.peer.id), conversation);
      }
    }
    return map;
  }, [conversations]);

  const openPerson = async (person: Person) => {
    const existing = conversationByPeerId.get(String(person.id));
    if (existing) {
      openConversation(existing.id);
      return;
    }
    if (startingId !== null) return;

    setStartingId(person.id);
    setSearchError("");
    try {
      const result = await trpc.chat.startDirect.mutate({ peerId: person.id });
      router.replace({
        pathname: "/chat/[id]",
        params: { id: String(result.conversationId) },
      });
    } catch (error: any) {
      setSearchError(error?.message || "Não foi possível iniciar a conversa.");
      setStartingId(null);
    }
  };

  return (
    <Page style={{ paddingTop: 28 }}>
      <Pressable
        onPress={() => router.back()}
        accessibilityRole="button"
        style={{ alignSelf: "flex-start", paddingVertical: 8, marginBottom: 12 }}
      >
        <Text style={{ color: colors.cyan, fontWeight: "700" }}>‹ Voltar</Text>
      </Pressable>
      <Text style={{ color: colors.text, fontSize: 28, fontWeight: "800", marginBottom: 6 }}>
        Contatos
      </Text>
      <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 19, marginBottom: 16 }}>
        Suas conversas diretas e contas Chatinova encontradas pelo @ ou telefone completo.
      </Text>
      <Field
        value={query}
        onChangeText={setQuery}
        placeholder="Buscar por telefone ou @usuário"
        keyboardType="default"
        autoCapitalize="none"
        returnKeyType="search"
        accessibilityLabel="Buscar contas Chatinova por telefone completo ou nome de usuário"
      />
      {query.trim() && !canSearchContactTerm(query) ? (
        <Text style={{ color: colors.muted, fontSize: 12, marginTop: 7, marginBottom: 5 }}>
          Digite pelo menos 3 caracteres do @usuário ou o telefone completo com DDD.
        </Text>
      ) : null}
      <ErrorText>{searchError}</ErrorText>

      <FlatList
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        data={conversations}
        keyExtractor={item => String(item.id)}
        ListHeaderComponent={
          <View>
            {canSearchContactTerm(query) ? (
              <View style={{ marginBottom: 18 }}>
                <Text style={{ color: colors.text, fontSize: 17, fontWeight: "800", marginBottom: 10 }}>
                  Resultados da busca
                </Text>
                {searching ? (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 9, paddingVertical: 8 }}>
                    <ActivityIndicator color={colors.cyan} size="small" />
                    <Text style={{ color: colors.muted }}>Buscando contas…</Text>
                  </View>
                ) : searchError ? null : people.length === 0 ? (
                  <Text style={{ color: colors.muted, marginBottom: 6 }}>
                    Nenhuma conta encontrada. Confira o @ ou o número completo com DDD.
                  </Text>
                ) : (
                  people.map(person => {
                    const existing = conversationByPeerId.get(String(person.id));
                    const opening = startingId === person.id;
                    return (
                      <Pressable
                        key={person.id}
                        onPress={() => void openPerson(person)}
                        disabled={startingId !== null}
                        accessibilityRole="button"
                        accessibilityLabel={`${person.name || person.username}, ${existing ? "abrir conversa existente" : "iniciar conversa"}`}
                        style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 13, marginBottom: 9, borderRadius: 14, borderWidth: 1, borderColor: "#193553", backgroundColor: colors.panel, opacity: opening ? 0.55 : 1 }}
                      >
                        <ContactAvatar name={person.name ?? person.username} uri={person.avatarUrl} size={44} />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text numberOfLines={1} style={{ color: colors.text, fontWeight: "700", fontSize: 15 }}>
                            {person.name || person.username}
                          </Text>
                          <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12, marginTop: 3 }}>
                            {personLabel(person.username)}
                          </Text>
                        </View>
                        <Text style={{ color: colors.cyan, fontWeight: "700", fontSize: 12 }}>
                          {opening ? "Abrindo…" : existing ? "Abrir conversa" : "Conversar"}
                        </Text>
                      </Pressable>
                    );
                  })
                )}
              </View>
            ) : null}
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <Text style={{ color: colors.text, fontSize: 17, fontWeight: "800" }}>Conversas diretas</Text>
              <Pressable
                onPress={() => void loadContacts()}
                accessibilityRole="button"
                accessibilityLabel="Atualizar contatos"
                disabled={contactsLoading}
                style={{ paddingVertical: 5, paddingHorizontal: 8 }}
              >
                <Text style={{ color: colors.cyan, fontWeight: "700", fontSize: 12 }}>
                  {contactsLoading ? "Atualizando…" : "Atualizar"}
                </Text>
              </Pressable>
            </View>
            {contactsError ? (
              <View style={{ marginBottom: 12 }}>
                <ErrorText>{contactsError}</ErrorText>
                <Pressable onPress={() => void loadContacts()} accessibilityRole="button">
                  <Text style={{ color: colors.cyan, fontWeight: "700" }}>Tentar novamente</Text>
                </Pressable>
              </View>
            ) : null}
            {contactsLoading && conversations.length === 0 ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 9, paddingVertical: 12 }}>
                <ActivityIndicator color={colors.cyan} size="small" />
                <Text style={{ color: colors.muted }}>Carregando contatos…</Text>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          !contactsLoading && !contactsError ? (
            <Text style={{ color: colors.muted, marginTop: 4, marginBottom: 18 }}>
              Você ainda não tem conversas diretas. Busque uma conta pelo @ ou telefone completo.
            </Text>
          ) : undefined
        }
        renderItem={({ item }) => {
          const title = item.title || item.peer?.name || item.peer?.username || "Contato";
          return (
            <View style={{ marginBottom: 9, borderRadius: 14, borderWidth: 1, borderColor: "#193553", backgroundColor: colors.panel, overflow: "hidden" }}>
              <Pressable
                onPress={() => openConversation(item.id)}
                accessibilityRole="button"
                accessibilityLabel={`Abrir conversa com ${title}`}
                style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14 }}
              >
                <ContactAvatar name={item.peer?.name ?? title} uri={item.avatarUrl ?? item.peer?.avatarUrl} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={{ color: colors.text, fontWeight: "700", fontSize: 15 }}>
                    {title}
                  </Text>
                  <Text numberOfLines={1} style={{ color: item.peer?.online ? "#62D6A4" : colors.muted, fontSize: 12, marginTop: 3 }}>
                    {item.peer?.online ? "online" : item.peer?.username ? personLabel(item.peer.username) : item.peer?.lastSeenLabel || "Conversa direta"}
                  </Text>
                </View>
                <Text style={{ color: colors.cyan, fontWeight: "700", fontSize: 12 }}>Abrir</Text>
              </Pressable>
              <View style={{ borderTopWidth: 1, borderTopColor: "#193553", paddingHorizontal: 14, paddingVertical: 9 }}>
                <Text style={{ color: colors.muted, fontSize: 10, fontWeight: "800", textTransform: "uppercase", letterSpacing: 0.7, marginBottom: 6 }}>Histórico de ligações</Text>
                {(callHistory[String(item.id)] ?? []).length > 0 ? callHistory[String(item.id)].map(call => {
                  const missed = call.status === "ringing" || call.status === "missed";
                  const result = missed ? "Não atendida" : call.status === "declined" ? "Recusada" : "Encerrada";
                  return (
                    <View key={call.id} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 3 }}>
                      <Text style={{ color: missed ? "#FDA4AF" : colors.cyan, fontSize: 13, width: 23 }}>{call.direction === "incoming" ? "↙" : "↗"}</Text>
                      <Text style={{ color: colors.text, fontSize: 11, flex: 1 }}>{call.mode === "video" ? "Vídeo" : "Áudio"} · {result}</Text>
                      <Text style={{ color: colors.muted, fontSize: 10 }}>{new Date(call.createdAt).toLocaleDateString("pt-BR")}</Text>
                    </View>
                  );
                }) : <Text style={{ color: colors.muted, fontSize: 11 }}>Nenhuma ligação registrada com este contato.</Text>}
              </View>
            </View>
          );
        }}
      />
    </Page>
  );
}
