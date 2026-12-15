import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { Page, colors } from "../components/ui";
import { Avatar } from "../components/Avatar";
import { StoriesTray } from "../components/StoriesTray";
import { clearPendingOtp, trpc } from "../lib/api";
import { PUSH_TOKEN_KEY, useSession } from "./_layout";

type Folder = { id: number; name: string; conversationIds: number[] };

const chip = {
  borderColor: colors.line,
  borderWidth: 1,
  borderRadius: 999,
  paddingHorizontal: 12,
  paddingVertical: 7,
  marginRight: 8,
};

export default function ConversationsScreen() {
  const { setToken } = useSession();
  const [items, setItems] = useState<any[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [activeFolderId, setActiveFolderId] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [folderDraft, setFolderDraft] = useState("");
  const [movingItem, setMovingItem] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const focused = useRef(false);
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    if (!focused.current || inFlight.current) return;
    inFlight.current = true;
    try {
      const [data, folderData] = await Promise.all([
        trpc.chat.conversations.query(),
        trpc.folders.list.query(),
      ]);
      if (focused.current) {
        setItems(data as any[]);
        setFolders((folderData as Folder[]) ?? []);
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

  const activeFolder = folders.find(folder => folder.id === activeFolderId) ?? null;
  const visibleItems = useMemo(
    () =>
      activeFolder
        ? items.filter(item => activeFolder.conversationIds.includes(Number(item.id)))
        : items,
    [activeFolder, items]
  );

  const logout = async () => {
    const pushToken = await SecureStore.getItemAsync(PUSH_TOKEN_KEY).catch(() => null);
    if (pushToken) {
      await trpc.notifications.unregisterPushDevice.mutate({ token: pushToken }).catch(() => {});
      await SecureStore.deleteItemAsync(PUSH_TOKEN_KEY).catch(() => {});
    }
    try {
      await trpc.auth.logout.mutate();
    } catch {}
    await clearPendingOtp();
    await setToken(null);
    router.replace("/login");
  };

  const createFolder = async () => {
    const name = folderDraft.trim();
    if (!name || busy) return;
    setBusy(true);
    try {
      await trpc.folders.create.mutate({ name });
      setFolderDraft("");
      setCreating(false);
      await load();
    } catch (e: any) {
      setError(e.message || "Não foi possível criar a pasta.");
    } finally {
      setBusy(false);
    }
  };

  const moveToFolder = async (item: any, folderId: number | null) => {
    if (busy) return;
    setBusy(true);
    try {
      await trpc.folders.moveConversation.mutate({
        conversationId: Number(item.id),
        folderId,
      });
      setMovingItem(null);
      await load();
    } catch (e: any) {
      setError(e.message || "Não foi possível mover a conversa.");
    } finally {
      setBusy(false);
    }
  };

  const folderOf = (conversationId: number) =>
    folders.find(folder => folder.conversationIds.includes(conversationId)) ?? null;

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
            onPress={() => router.push("/web")}
            accessibilityRole="button"
            accessibilityLabel="Abrir a versão Web completa"
          >
            <Text style={{ color: colors.cyan, fontWeight: "700" }}>Versão Web</Text>
          </Pressable>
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
        onPress={() => router.push("/contacts")}
        accessibilityRole="button"
        accessibilityLabel="Buscar contatos e contas do Chatinova"
        style={{ backgroundColor: colors.panel, borderColor: colors.line, borderWidth: 1, borderRadius: 13, padding: 13, marginBottom: 14, alignItems: "center" }}
      >
        <Text style={{ color: colors.cyan, fontWeight: "700" }}>Buscar contatos e contas</Text>
      </Pressable>
      <Pressable
        onPress={() => router.push("/new-group")}
        accessibilityRole="button"
        style={{ backgroundColor: colors.panel, borderColor: colors.line, borderWidth: 1, borderRadius: 13, padding: 13, marginBottom: 14, alignItems: "center" }}
      >
        <Text style={{ color: colors.cyan, fontWeight: "700" }}>Criar grupo/canal ou entrar com convite</Text>
      </Pressable>
      <StoriesTray />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0, marginBottom: 12 }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Mostrar todas as conversas"
          onPress={() => setActiveFolderId(null)}
          style={[
            chip,
            activeFolderId === null
              ? { backgroundColor: "#164D68", borderColor: colors.cyan }
              : { backgroundColor: colors.panel },
          ]}
        >
          <Text style={{ color: activeFolderId === null ? colors.text : colors.muted, fontWeight: "700" }}>
            Todas
          </Text>
        </Pressable>
        {folders.map(folder => (
          <Pressable
            key={folder.id}
            accessibilityRole="button"
            accessibilityLabel={`Pasta ${folder.name}, ${folder.conversationIds.length} conversas`}
            onPress={() => setActiveFolderId(folder.id)}
            style={[
              chip,
              activeFolderId === folder.id
                ? { backgroundColor: "#164D68", borderColor: colors.cyan }
                : { backgroundColor: colors.panel },
            ]}
          >
            <Text style={{ color: activeFolderId === folder.id ? colors.text : colors.muted, fontWeight: "700" }}>
              {folder.name} ({folder.conversationIds.length})
            </Text>
          </Pressable>
        ))}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Criar pasta"
          onPress={() => {
            setError("");
            setCreating(true);
          }}
          style={[chip, { backgroundColor: "transparent", borderStyle: "dashed" }]}
        >
          <Text style={{ color: colors.cyan, fontWeight: "700" }}>＋ Pasta</Text>
        </Pressable>
      </ScrollView>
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
              : activeFolder
                ? "Nenhuma conversa nesta pasta. Segure uma conversa para movê-la."
                : "Nenhuma conversa por enquanto."}
          </Text>
        }
        renderItem={({ item }) => {
          const id = Number(item.id);
          const title = item.title ?? "Conversa";
          const preview =
            item.lastMessage?.preview ?? "Abra para ver as mensagens";
          const folder = folderOf(id);
          return (
            <Pressable
              onPress={() =>
                router.push({
                  pathname: "/chat/[id]",
                  params: { id: String(id) },
                })
              }
              onLongPress={() => {
                setError("");
                setMovingItem(item);
              }}
              accessibilityRole="button"
              accessibilityLabel={`${title}${folder ? `, pasta ${folder.name}` : ""}`}
              accessibilityHint="Segure para mover a conversa para uma pasta"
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
                  {folder ? (
                    <Text numberOfLines={1} style={{ color: colors.cyan, marginTop: 3, fontSize: 12 }}>
                      Pasta: {folder.name}
                    </Text>
                  ) : null}
                  {item.kind === "direct" && item.peer?.online && preview ? (
                    <Text numberOfLines={1} style={{ color: colors.muted, marginTop: 2, fontSize: 12 }}>{preview}</Text>
                  ) : null}
                </View>
              </View>
            </Pressable>
          );
        }}
      />

      <Modal
        visible={creating}
        transparent
        animationType="fade"
        onRequestClose={() => setCreating(false)}
      >
        <View style={{ flex: 1, backgroundColor: "#000A", justifyContent: "center", padding: 22 }}>
          <View style={{ backgroundColor: colors.panel, borderRadius: 16, padding: 18 }}>
            <Text style={{ color: colors.text, fontSize: 18, fontWeight: "800", marginBottom: 12 }}>
              Nova pasta
            </Text>
            <TextInput
              value={folderDraft}
              onChangeText={setFolderDraft}
              placeholder="Nome da pasta"
              placeholderTextColor={colors.muted}
              maxLength={40}
              autoFocus
              style={{ color: colors.text, backgroundColor: colors.bg, borderColor: colors.line, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, marginBottom: 12 }}
            />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setCreating(false)}
                style={{ flex: 1, padding: 13, borderRadius: 12, borderWidth: 1, borderColor: colors.line, alignItems: "center" }}
              >
                <Text style={{ color: colors.muted, fontWeight: "700" }}>Cancelar</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={busy || !folderDraft.trim()}
                onPress={() => void createFolder()}
                style={{ flex: 1, padding: 13, borderRadius: 12, backgroundColor: colors.cyan, alignItems: "center", opacity: busy || !folderDraft.trim() ? 0.55 : 1 }}
              >
                <Text style={{ color: colors.bg, fontWeight: "800" }}>Criar</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={movingItem !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setMovingItem(null)}
      >
        <View style={{ flex: 1, backgroundColor: "#000A", justifyContent: "center", padding: 22 }}>
          <View style={{ backgroundColor: colors.panel, borderRadius: 16, padding: 18 }}>
            <Text style={{ color: colors.text, fontSize: 18, fontWeight: "800", marginBottom: 4 }}>
              Mover conversa
            </Text>
            <Text numberOfLines={1} style={{ color: colors.muted, marginBottom: 12 }}>
              {movingItem?.title ?? "Conversa"}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => void moveToFolder(movingItem, null)}
              style={{ padding: 13, borderRadius: 12, borderWidth: 1, borderColor: colors.line, marginBottom: 8 }}
            >
              <Text style={{ color: colors.text, fontWeight: "700" }}>Sem pasta</Text>
            </Pressable>
            {folders.map(folder => (
              <Pressable
                key={folder.id}
                accessibilityRole="button"
                onPress={() => void moveToFolder(movingItem, folder.id)}
                style={{ padding: 13, borderRadius: 12, borderWidth: 1, borderColor: colors.line, marginBottom: 8 }}
              >
                <Text style={{ color: colors.text, fontWeight: "700" }}>{folder.name}</Text>
              </Pressable>
            ))}
            {folders.length === 0 ? (
              <Text style={{ color: colors.muted, marginBottom: 8 }}>
                Crie uma pasta primeiro usando o chip “＋ Pasta”.
              </Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={() => setMovingItem(null)}
              style={{ padding: 13, borderRadius: 12, alignItems: "center" }}
            >
              <Text style={{ color: colors.muted, fontWeight: "700" }}>Cancelar</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </Page>
  );
}
