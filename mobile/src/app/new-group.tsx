import React, { useState } from "react";
import { Alert, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { Page, colors } from "../components/ui";
import { trpc } from "../lib/api";

export default function NewGroupScreen() {
  const [kind, setKind] = useState<"group" | "channel">("group");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [busy, setBusy] = useState(false);

  const create = async () => {
    if (title.trim().length < 2) {
      Alert.alert("Nome curto", "Digite pelo menos 2 caracteres para o nome.");
      return;
    }
    setBusy(true);
    try {
      const input = { title: title.trim(), description: description.trim() || null };
      const result = kind === "group"
        ? await trpc.chat.createGroup.mutate(input)
        : await trpc.chat.createChannel.mutate(input);
      router.replace({ pathname: "/chat/[id]", params: { id: String(result.conversationId) } });
    } catch (e: any) {
      Alert.alert("Não foi possível criar", e?.message || "Tente novamente.");
    } finally {
      setBusy(false);
    }
  };

  const join = async () => {
    const code = inviteCode.trim();
    if (code.length < 4) return Alert.alert("Código inválido", "Digite o código de convite recebido.");
    setBusy(true);
    try {
      const result = await trpc.chat.join.mutate({ code });
      if (result.status === "pending") {
        Alert.alert("Solicitação enviada", "Um administrador precisa aprovar sua entrada no grupo.");
        return;
      }
      router.replace({ pathname: "/chat/[id]", params: { id: String(result.conversationId) } });
    } catch (e: any) {
      Alert.alert("Não foi possível entrar", e?.message || "Confira o código e tente novamente.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page style={{ paddingTop: 24 }}>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Pressable onPress={() => router.back()} style={{ marginBottom: 14 }}><Text style={{ color: colors.cyan }}>‹ Voltar</Text></Pressable>
        <Text style={{ color: colors.text, fontSize: 26, fontWeight: "800", marginBottom: 18 }}>Grupos e canais</Text>
        <View style={{ flexDirection: "row", gap: 10, marginBottom: 16 }}>
          {(["group", "channel"] as const).map(value => (
            <Pressable key={value} onPress={() => setKind(value)} style={{ flex: 1, padding: 12, borderRadius: 12, backgroundColor: kind === value ? "#164D68" : colors.panel, alignItems: "center" }}>
              <Text style={{ color: colors.text, fontWeight: "700" }}>{value === "group" ? "Criar grupo" : "Criar canal"}</Text>
            </Pressable>
          ))}
        </View>
        <TextInput value={title} onChangeText={setTitle} placeholder={kind === "group" ? "Nome do grupo" : "Nome do canal"} placeholderTextColor={colors.muted} maxLength={120} style={{ color: colors.text, backgroundColor: colors.panel, borderRadius: 12, padding: 14, marginBottom: 10 }} />
        <TextInput value={description} onChangeText={setDescription} placeholder="Descrição (opcional)" placeholderTextColor={colors.muted} multiline maxLength={500} style={{ minHeight: 82, color: colors.text, backgroundColor: colors.panel, borderRadius: 12, padding: 14, marginBottom: 12, textAlignVertical: "top" }} />
        <Pressable disabled={busy} onPress={() => void create()} style={{ backgroundColor: colors.cyan, padding: 14, borderRadius: 12, alignItems: "center", opacity: busy ? 0.6 : 1 }}>
          <Text style={{ color: "#041521", fontWeight: "800" }}>{busy ? "Aguarde…" : kind === "group" ? "Criar grupo" : "Criar canal"}</Text>
        </Pressable>
        <View style={{ height: 1, backgroundColor: colors.line, marginVertical: 24 }} />
        <Text style={{ color: colors.text, fontWeight: "800", fontSize: 18, marginBottom: 8 }}>Entrar com convite</Text>
        <Text style={{ color: colors.muted, marginBottom: 10 }}>Cole o código compartilhado por quem administra o grupo ou canal.</Text>
        <TextInput value={inviteCode} onChangeText={setInviteCode} placeholder="Código de convite" placeholderTextColor={colors.muted} autoCapitalize="none" style={{ color: colors.text, backgroundColor: colors.panel, borderRadius: 12, padding: 14, marginBottom: 10 }} />
        <Pressable disabled={busy} onPress={() => void join()} style={{ backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.line, padding: 14, borderRadius: 12, alignItems: "center" }}>
          <Text style={{ color: colors.cyan, fontWeight: "800" }}>{busy ? "Aguarde…" : "Entrar"}</Text>
        </Pressable>
      </ScrollView>
    </Page>
  );
}
