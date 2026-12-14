import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  RefreshControl,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Page, colors } from "../components/ui";
import { Avatar } from "../components/Avatar";
import { StoriesTray } from "../components/StoriesTray";
import { trpc } from "../lib/api";
import { useSession } from "./_layout";

type PersonalFolder = { id: number; name: string };

export default function ConversationsScreen() {
  const { setToken } = useSession();
  const [items, setItems] = useState<any[]>([]);
  const [folders, setFolders] = useState<PersonalFolder[]>([]);
  const [folderFilter, setFolderFilter] = useState<"all" | "unfiled" | number>(
    "all"
  );
  const [folderName, setFolderName] = useState("");
  const [editingFolderId, setEditingFolderId] = useState<number | null>(null);
  const [movingConversationId, setMovingConversationId] = useState<
    number | null
  >(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const focused = useRef(false);
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    if (!focused.current || inFlight.current) return;
    inFlight.current = true;
    try {
      const [data, folderData] = await Promise.all([
        trpc.chat.conversations.query(),
        trpc.chat.personalFolders.query(),
      ]);
      if (focused.current) {
        setItems(data as any[]);
        setFolders(folderData as PersonalFolder[]);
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

  const visibleItems = useMemo(
    () =>
      items.filter(item => {
        if (folderFilter === "unfiled") return item.folderId == null;
        if (typeof folderFilter === "number")
          return item.folderId === folderFilter;
        return true;
      }),
    [items, folderFilter]
  );

  const saveFolder = async () => {
    const name = folderName.trim();
    if (!name) return;
    try {
      if (editingFolderId === null)
        await trpc.chat.createPersonalFolder.mutate({ name });
      else
        await trpc.chat.renamePersonalFolder.mutate({
          folderId: editingFolderId,
          name,
        });
      setFolderName("");
      setEditingFolderId(null);
      await load();
    } catch (e: any) {
      Alert.alert(
        "Pastas pessoais",
        e.message || "Não foi possível salvar a pasta."
      );
    }
  };

  const removeFolder = (folderId: number) => {
    Alert.alert(
      "Excluir pasta",
      "As conversas permanecerão e ficarão sem pasta.",
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Excluir",
          style: "destructive",
          onPress: () => {
            void trpc.chat.deletePersonalFolder
              .mutate({ folderId })
              .then(() => {
                setFolderFilter("all");
                void load();
              })
              .catch((e: any) =>
                Alert.alert(
                  "Pastas pessoais",
                  e.message || "Não foi possível excluir a pasta."
                )
              );
          },
        },
      ]
    );
  };

  const setFolder = async (conversationId: number, folderId: number | null) => {
    try {
      await trpc.chat.setConversationPersonalFolder.mutate({
        conversationId,
        folderId,
      });
      setMovingConversationId(null);
      await load();
    } catch (e: any) {
      Alert.alert(
        "Pastas pessoais",
        e.message || "Não foi possível mover a conversa."
      );
    }
  };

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
        style={{
          backgroundColor: "#164D68",
          borderRadius: 13,
          padding: 14,
          marginBottom: 14,
          alignItems: "center",
        }}
      >
        <Text style={{ color: colors.text, fontWeight: "700" }}>
          ＋ Nova conversa por telefone ou @
        </Text>
      </Pressable>
      <Pressable
        onPress={() => router.push("/new-group")}
        accessibilityRole="button"
        style={{
          backgroundColor: colors.panel,
          borderColor: colors.line,
          borderWidth: 1,
          borderRadius: 13,
          padding: 13,
          marginBottom: 14,
          alignItems: "center",
        }}
      >
        <Text style={{ color: colors.cyan, fontWeight: "700" }}>
          Criar grupo/canal ou entrar com convite
        </Text>
      </Pressable>
      <StoriesTray />
      <View style={{ marginBottom: 10 }}>
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          <TextInput
            value={folderName}
            onChangeText={setFolderName}
            placeholder={
              editingFolderId === null ? "Nova pasta pessoal" : "Renomear pasta"
            }
            placeholderTextColor={colors.muted}
            maxLength={48}
            style={{
              flex: 1,
              color: colors.text,
              backgroundColor: colors.panel,
              borderColor: colors.line,
              borderWidth: 1,
              borderRadius: 10,
              paddingHorizontal: 12,
              paddingVertical: 8,
            }}
            accessibilityLabel="Nome da pasta pessoal"
          />
          <Pressable
            onPress={() => void saveFolder()}
            accessibilityRole="button"
            disabled={!folderName.trim()}
            style={{
              padding: 10,
              backgroundColor: "#164D68",
              borderRadius: 10,
              opacity: folderName.trim() ? 1 : 0.5,
            }}
          >
            <Text style={{ color: colors.text, fontWeight: "700" }}>
              {editingFolderId === null ? "Criar" : "Salvar"}
            </Text>
          </Pressable>
        </View>
        <FlatList
          horizontal
          data={[
            { id: "all", name: "Todas" },
            { id: "unfiled", name: "Sem pasta" },
            ...folders,
          ]}
          keyExtractor={folder => String(folder.id)}
          showsHorizontalScrollIndicator={false}
          style={{ marginTop: 8 }}
          renderItem={({ item: folder }) => {
            const selected = folderFilter === folder.id;
            return (
              <Pressable
                onPress={() =>
                  setFolderFilter(folder.id as "all" | "unfiled" | number)
                }
                onLongPress={() => {
                  if (typeof folder.id !== "number") return;
                  Alert.alert(folder.name, "Gerenciar pasta", [
                    {
                      text: "Renomear",
                      onPress: () => {
                        setEditingFolderId(folder.id as number);
                        setFolderName(folder.name);
                      },
                    },
                    {
                      text: "Excluir",
                      style: "destructive",
                      onPress: () => removeFolder(folder.id as number),
                    },
                    { text: "Cancelar", style: "cancel" },
                  ]);
                }}
                style={{
                  marginRight: 7,
                  marginBottom: 2,
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: selected ? colors.cyan : colors.line,
                  backgroundColor: selected ? "#164D68" : colors.panel,
                }}
                accessibilityRole="button"
                accessibilityLabel={`${folder.name}${typeof folder.id === "number" ? ". Pressione e segure para gerenciar" : ""}`}
              >
                <Text
                  style={{
                    color: selected ? colors.text : colors.muted,
                    fontSize: 12,
                  }}
                >
                  {folder.name}
                </Text>
              </Pressable>
            );
          }}
        />
      </View>
      <FlatList
        data={visibleItems}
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
            <View
              style={{
                backgroundColor: colors.panel,
                borderColor: "#193553",
                borderWidth: 1,
                borderRadius: 16,
                padding: 14,
                marginBottom: 11,
              }}
            >
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: "/chat/[id]",
                    params: { id: String(id) },
                  })
                }
                accessibilityRole="button"
                accessibilityLabel={`Abrir conversa ${title}`}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                  }}
                >
                  <Avatar
                    name={item.peer?.name ?? title}
                    username={item.peer?.username}
                    avatarUrl={item.avatarUrl ?? item.peer?.avatarUrl}
                    size={48}
                  />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      numberOfLines={1}
                      style={{
                        color: colors.text,
                        fontWeight: "700",
                        fontSize: 16,
                      }}
                    >
                      {title}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={{
                        color: item.peer?.online ? "#62D6A4" : colors.muted,
                        marginTop: 5,
                      }}
                    >
                      {item.kind === "direct" && item.peer?.online
                        ? "online"
                        : item.kind === "direct"
                          ? item.peer?.lastSeenLabel || preview
                          : preview}
                    </Text>
                    {item.kind === "direct" && item.peer?.online && preview ? (
                      <Text
                        numberOfLines={1}
                        style={{
                          color: colors.muted,
                          marginTop: 2,
                          fontSize: 12,
                        }}
                      >
                        {preview}
                      </Text>
                    ) : null}
                  </View>
                </View>
              </Pressable>
              <Pressable
                onPress={() => setMovingConversationId(id)}
                accessibilityRole="button"
                accessibilityLabel={`Escolher pasta para ${title}`}
                style={{
                  alignSelf: "flex-start",
                  marginTop: 9,
                  paddingVertical: 4,
                  paddingHorizontal: 8,
                  borderRadius: 8,
                  backgroundColor: "#10253A",
                }}
              >
                <Text style={{ color: colors.cyan, fontSize: 12 }}>
                  ▱ {item.folderName ?? "Sem pasta"} · Alterar
                </Text>
              </Pressable>
            </View>
          );
        }}
      />
      <Modal
        transparent
        visible={movingConversationId !== null}
        animationType="fade"
        onRequestClose={() => setMovingConversationId(null)}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            padding: 24,
            backgroundColor: "rgba(0,0,0,0.65)",
          }}
        >
          <View
            style={{
              maxHeight: "75%",
              backgroundColor: colors.panel,
              borderColor: colors.line,
              borderWidth: 1,
              borderRadius: 18,
              padding: 16,
            }}
          >
            <Text
              style={{
                color: colors.text,
                fontSize: 17,
                fontWeight: "700",
                marginBottom: 12,
              }}
            >
              Mover para pasta
            </Text>
            <ScrollView>
              {[{ id: null, name: "Sem pasta" }, ...folders].map(folder => (
                <Pressable
                  key={folder.id === null ? "none" : folder.id}
                  onPress={() => {
                    if (movingConversationId !== null)
                      void setFolder(movingConversationId, folder.id);
                  }}
                  accessibilityRole="button"
                  style={{
                    paddingVertical: 13,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.line,
                  }}
                >
                  <Text style={{ color: colors.text }}>{folder.name}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <Pressable
              onPress={() => setMovingConversationId(null)}
              accessibilityRole="button"
              style={{ alignSelf: "flex-end", paddingTop: 13 }}
            >
              <Text style={{ color: colors.cyan, fontWeight: "700" }}>
                Cancelar
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </Page>
  );
}
