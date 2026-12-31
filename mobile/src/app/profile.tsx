import React, { useEffect, useState } from "react";
import {
  Alert,
  Image,
  Pressable,
  Platform,
  ScrollView,
  Switch,
  Text,
  View,
} from "react-native";
import { router } from "expo-router";
import Constants from "expo-constants";
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system/legacy";
import { Button, ErrorText, Field, Page, colors } from "../components/ui";
import { trpc, uploadWithToken } from "../lib/api";
import { getApiHttpUrl } from "../lib/config";

const MOBILE_VERSION = Constants.expoConfig?.version ?? "0.8.72";

type ProfileAccount = {
  role: "admin" | "user";
  name: string | null;
  username: string;
  phone: string | null;
  bio: string | null;
  avatarUrl: string | null;
  hidePhoneFromNonContacts: boolean;
};

function isPhoneFallback(account: ProfileAccount) {
  const generatedName = `Usuário ${account.username.slice(1, 7)}`;
  return (
    !account.name ||
    account.name === account.phone ||
    account.name === generatedName
  );
}

export default function ProfileScreen() {
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [phone, setPhone] = useState("");
  const [bio, setBio] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [hidePhoneFromNonContacts, setHidePhoneFromNonContacts] =
    useState(false);
  const [selectedPhoto, setSelectedPhoto] =
    useState<ImagePicker.ImagePickerAsset | null>(null);
  const [loading, setLoading] = useState(true);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [revokingSessions, setRevokingSessions] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    trpc.auth.me
      .query()
      .then((account: ProfileAccount | null) => {
        if (!active || !account) return;
        setName(isPhoneFallback(account) ? "" : (account.name ?? ""));
        setUsername(account.username ?? "");
        setIsAdmin(account.role === "admin");
        setPhone(account.phone ?? "");
        setBio(account.bio ?? "");
        setAvatarUrl(account.avatarUrl ?? null);
        setHidePhoneFromNonContacts(account.hidePhoneFromNonContacts);
      })
      .catch((e: any) => {
        if (active)
          setError(e?.message || "Não foi possível carregar o perfil.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const choosePhoto = async () => {
    setError("");
    setPicking(true);
    try {
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setError(
          "Permita o acesso às fotos para escolher uma imagem de perfil."
        );
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });
      if (!result.canceled) setSelectedPhoto(result.assets[0] ?? null);
    } catch (e: any) {
      setError(e?.message || "Não foi possível abrir suas fotos.");
    } finally {
      setPicking(false);
    }
  };

  const uploadPhoto = async (photo: ImagePicker.ImagePickerAsset) => {
    const mimeType = photo.mimeType?.startsWith("image/")
      ? photo.mimeType
      : "image/jpeg";
    const fileResponse = await fetch(photo.uri);
    const fileBlob = await fileResponse.blob();
    const size = Math.floor(fileBlob.size || photo.fileSize || 0);
    if (size <= 0) throw new Error("Não foi possível ler o arquivo da foto.");
    if (size > 4 * 1024 * 1024)
      throw new Error("A foto precisa ter até 4 MB. Escolha uma imagem menor.");

    const response = await uploadWithToken(
      getApiHttpUrl("/api/avatars/upload"),
      fileBlob,
      mimeType,
      "POST",
    );
    if (!response.ok) {
      if (response.status === 413)
        throw new Error("A foto pode ter até 4 MB. Escolha uma imagem menor.");
      const result = await response.json().catch(() => ({}));
      throw new Error(result?.error || "Falha no envio da foto.");
    }
    const result = await response.json();
    if (typeof result.publicUrl !== "string")
      throw new Error("O servidor não confirmou o envio da foto.");
    return result.publicUrl;
  };

  const saveProfile = async () => {
    const cleanName = name.trim();
    const cleanUsername = username.trim().replace(/^@+/, "").toLowerCase();
    if (cleanName.length === 1) {
      setError("O nome precisa ter pelo menos 2 caracteres.");
      return;
    }
    if (cleanName.length > 80) {
      setError("O nome pode ter até 80 caracteres.");
      return;
    }
    if (cleanUsername.length < 3 || cleanUsername.length > 24) {
      setError("O @ precisa ter entre 3 e 24 caracteres.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const nextAvatarUrl = selectedPhoto
        ? await uploadPhoto(selectedPhoto)
        : avatarUrl;
      await trpc.auth.updateProfile.mutate({
        ...(cleanName ? { name: cleanName } : {}),
        username: cleanUsername,
        bio: bio.trim() || null,
        avatarUrl: nextAvatarUrl,
        hidePhoneFromNonContacts,
      });
      Alert.alert("Perfil salvo", "Suas informações foram atualizadas.");
      if (router.canGoBack()) router.back();
      else router.replace("/conversations");
    } catch (e: any) {
      setError(e?.message || "Não foi possível salvar o perfil.");
    } finally {
      setSaving(false);
    }
  };

  const exportData = async () => {
    setExporting(true);
    let fileUri: string | null = null;
    try {
      const permission =
        await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
      if (!permission.granted || !permission.directoryUri) {
        Alert.alert(
          "Exportação cancelada",
          "Nenhuma pasta foi escolhida; seus dados não foram solicitados nem exportados."
        );
        return;
      }

      const data = await trpc.auth.exportData.mutate();
      const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
      const filename = `chatinova-exportacao-${timestamp}.json`;
      fileUri = await FileSystem.StorageAccessFramework.createFileAsync(
        permission.directoryUri,
        filename,
        "application/json"
      );
      await FileSystem.writeAsStringAsync(fileUri, JSON.stringify(data, null, 2), {
        encoding: FileSystem.EncodingType.UTF8,
      });
      Alert.alert(
        "Exportação concluída",
        "O arquivo JSON foi salvo na pasta escolhida."
      );
    } catch (e: any) {
      if (fileUri) {
        await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(
          () => undefined
        );
      }
      Alert.alert(
        "Não foi possível exportar",
        e?.message || "Ocorreu um erro ao solicitar ou salvar seus dados."
      );
    } finally {
      setExporting(false);
    }
  };

  const confirmDataExport = () => {
    Alert.alert(
      "Exportar seus dados?",
      "Esta é uma exportação pontual dos dados disponíveis, sem anexos. Ela não serve como backup nem permite restaurar sua conta. Você escolherá uma pasta; só depois disso os dados serão solicitados ao servidor.",
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Escolher pasta",
          onPress: () => void exportData(),
        },
      ]
    );
  };

  const endOtherSessions = () => {
    Alert.alert(
      "Encerrar sessões de outros aparelhos?",
      "Os outros celulares e navegadores precisarão entrar novamente com o código SMS deste número. Este aparelho continuará conectado.",
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Encerrar sessões",
          style: "destructive",
          onPress: () => {
            setRevokingSessions(true);
            setError("");
            void trpc.auth.logoutOtherSessions.mutate()
              .then(() => Alert.alert("Concluído", "As sessões dos outros aparelhos foram encerradas."))
              .catch((e: any) => setError(e?.message || "Não foi possível encerrar as outras sessões."))
              .finally(() => setRevokingSessions(false));
          },
        },
      ],
    );
  };

  const previewUri = selectedPhoto?.uri || avatarUrl || undefined;

  return (
    <Page style={{ paddingTop: 28 }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 32 }}
      >
        <Pressable
          onPress={() =>
            router.canGoBack()
              ? router.back()
              : router.replace("/conversations")
          }
          accessibilityRole="button"
          style={{
            alignSelf: "flex-start",
            paddingVertical: 8,
            marginBottom: 12,
          }}
        >
          <Text style={{ color: colors.cyan, fontWeight: "700" }}>
            ‹ Voltar
          </Text>
        </Pressable>
        <Text
          style={{
            color: colors.text,
            fontSize: 28,
            fontWeight: "800",
            marginBottom: 6,
          }}
        >
          Meu perfil
        </Text>
        <Text
          style={{
            color: colors.muted,
            fontSize: 14,
            lineHeight: 20,
            marginBottom: 22,
          }}
        >
          Atualize como as outras pessoas veem você no Chatinova.
        </Text>
        <Text style={{ color: colors.muted, fontFamily: "monospace", fontSize: 11, marginBottom: 18 }}>
          Mobile v{MOBILE_VERSION}
        </Text>

        <Pressable
          onPress={() => router.push("/bots")}
          accessibilityRole="button"
          accessibilityLabel="Gerenciar bots e autoatendimento"
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            backgroundColor: colors.panel,
            borderColor: colors.line,
            borderWidth: 1,
            borderRadius: 14,
            paddingHorizontal: 15,
            paddingVertical: 14,
            marginBottom: 22,
          }}
        >
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={{ color: colors.text, fontSize: 15, fontWeight: "700" }}>
              Bots e autoatendimento
            </Text>
            <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 4 }}>
              Comandos, horários, fluxos e moderação automática
            </Text>
          </View>
          <Text style={{ color: colors.cyan, fontSize: 22 }}>›</Text>
        </Pressable>

        {isAdmin ? (
          <Pressable
            onPress={() => router.push({ pathname: "/web", params: { path: "admin" } })}
            accessibilityRole="button"
            accessibilityLabel="Abrir painel administrativo"
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              backgroundColor: "rgba(76,201,240,0.1)",
              borderColor: colors.cyan,
              borderWidth: 1,
              borderRadius: 14,
              paddingHorizontal: 15,
              paddingVertical: 14,
              marginBottom: 22,
            }}
          >
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={{ color: colors.text, fontSize: 15, fontWeight: "700" }}>
                Painel administrativo
              </Text>
              <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 4 }}>
                Saúde, serviços, denúncias e atualizações
              </Text>
            </View>
            <Text style={{ color: colors.cyan, fontSize: 22 }}>›</Text>
          </Pressable>
        ) : null}

        <View style={{ alignItems: "center", marginBottom: 24 }}>
          <Pressable
            onPress={() => void choosePhoto()}
            disabled={picking || saving}
            accessibilityRole="button"
            accessibilityLabel="Escolher foto de perfil"
            style={{ alignItems: "center", opacity: picking ? 0.65 : 1 }}
          >
            {previewUri ? (
              <Image
                source={{ uri: previewUri }}
                style={{
                  width: 92,
                  height: 92,
                  borderRadius: 46,
                  backgroundColor: colors.panel,
                  borderWidth: 2,
                  borderColor: colors.cyan,
                }}
              />
            ) : (
              <View
                style={{
                  width: 92,
                  height: 92,
                  borderRadius: 46,
                  backgroundColor: colors.panel,
                  borderWidth: 2,
                  borderColor: colors.line,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text
                  style={{
                    color: colors.cyan,
                    fontSize: 28,
                    fontWeight: "700",
                  }}
                >
                  {name.trim().slice(0, 1).toUpperCase() || "+"}
                </Text>
              </View>
            )}
            <Text
              style={{ color: colors.cyan, fontWeight: "700", marginTop: 10 }}
            >
              {picking ? "Abrindo fotos…" : "Alterar foto"}
            </Text>
          </Pressable>
          <Text style={{ color: colors.muted, fontSize: 12, marginTop: 5 }}>
            JPG, PNG ou WebP · até 4 MB
          </Text>
        </View>

        <Text style={{ color: colors.muted, fontSize: 12, marginBottom: 7 }}>
          NOME DE EXIBIÇÃO
        </Text>
        <Field
          placeholder="Seu nome"
          value={name}
          onChangeText={value => {
            setName(value);
            setError("");
          }}
          autoCapitalize="words"
          maxLength={80}
          editable={!saving && !loading}
          accessibilityLabel="Nome de exibição"
        />
        <Text
          style={{
            color: colors.muted,
            fontSize: 12,
            lineHeight: 17,
            marginTop: -6,
            marginBottom: 16,
          }}
        >
          Se não informar um nome, seu telefone é usado como identificação até
          você escolher um.
        </Text>

        <Text style={{ color: colors.muted, fontSize: 12, marginBottom: 7 }}>
          @ PÚBLICO
        </Text>
        <Field
          placeholder="seu.nome ou telefone verificado"
          value={username}
          onChangeText={value => {
            setUsername(value.replace(/^@+/, ""));
            setError("");
          }}
          autoCapitalize="none"
          maxLength={24}
          editable={!saving && !loading}
          accessibilityLabel="Nome de usuário público"
        />
        <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: -6, marginBottom: 16 }}>
          Este @ pode ser encontrado por outras pessoas. Se mantiver seu telefone verificado como @, ele continuará visível conforme sua configuração de privacidade.
        </Text>

        <Text style={{ color: colors.muted, fontSize: 12, marginBottom: 7 }}>
          RECADO
        </Text>
        <Field
          placeholder="Escreva um recado"
          value={bio}
          onChangeText={setBio}
          maxLength={160}
          multiline
          numberOfLines={3}
          textAlignVertical="top"
          editable={!saving && !loading}
          accessibilityLabel="Recado do perfil"
          style={{ minHeight: 88, paddingTop: 12 }}
        />
        <Text
          style={{
            color: colors.muted,
            fontSize: 11,
            textAlign: "right",
            marginTop: -7,
            marginBottom: 12,
          }}
        >
          {bio.length}/160
        </Text>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingVertical: 14,
            borderTopWidth: 1,
            borderBottomWidth: 1,
            borderColor: colors.line,
            marginBottom: 16,
          }}
        >
          <View style={{ flex: 1, paddingRight: 14 }}>
            <Text
              style={{ color: colors.text, fontSize: 14, fontWeight: "700" }}
            >
              Ocultar meu telefone
            </Text>
            <Text
              style={{
                color: colors.muted,
                fontSize: 12,
                lineHeight: 17,
                marginTop: 4,
              }}
            >
              Quem não tem conversa direta com você verá “Pessoa do Chatinova”
              quando o telefone for seu nome. Estar no mesmo grupo não conta
              como contato.
            </Text>
          </View>
          <Switch
            value={hidePhoneFromNonContacts}
            onValueChange={setHidePhoneFromNonContacts}
            disabled={saving || loading}
            trackColor={{ false: colors.line, true: colors.cyan }}
            accessibilityLabel="Ocultar telefone de quem não tem conversa direta"
          />
        </View>
        {phone ? (
          <View style={{ marginTop: 2, marginBottom: 12 }}>
            <Text
              style={{ color: colors.muted, fontSize: 12, marginBottom: 5 }}
            >
              TELEFONE VERIFICADO
            </Text>
            <Text style={{ color: colors.text, fontSize: 15 }}>{phone}</Text>
          </View>
        ) : null}

        <View style={{ borderTopWidth: 1, borderColor: colors.line, paddingTop: 14, marginTop: 4, marginBottom: 12 }}>
          <Text style={{ color: colors.text, fontWeight: "700", fontSize: 15, marginBottom: 5 }}>Segurança da conta</Text>
          <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 17, marginBottom: 7 }}>
            Ao entrar com este mesmo número em um aparelho novo, desconecte as sessões antigas. Sem acesso ao número verificado, é necessário definir outro método seguro de verificação.
          </Text>
          <Button
            title={revokingSessions ? "Encerrando sessões…" : "Encerrar sessões de outros aparelhos"}
            onPress={endOtherSessions}
            disabled={loading || saving || revokingSessions}
            quiet
          />
        </View>

        {Platform.OS === "android" ? (
          <View style={{ borderTopWidth: 1, borderColor: colors.line, paddingTop: 14, marginTop: 4, marginBottom: 12 }}>
            <Text style={{ color: colors.text, fontWeight: "700", fontSize: 15, marginBottom: 5 }}>
              Exportar dados
            </Text>
            <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 17, marginBottom: 10 }}>
              Salve uma exportação pontual da sua conta em JSON. Não inclui mensagens ocultas, apagadas, expiradas, eventos de sistema nem anexos; não é um backup restaurável.
            </Text>
            <Button
              title={exporting ? "Exportando…" : "Exportar meus dados"}
              onPress={confirmDataExport}
              disabled={loading || saving || exporting}
              quiet
            />
          </View>
        ) : null}

        <ErrorText>{error}</ErrorText>
        <Button
          title={
            loading
              ? "Carregando perfil…"
              : saving
                ? "Salvando…"
                : "Salvar perfil"
          }
          onPress={() => void saveProfile()}
          disabled={loading || saving || exporting}
        />
      </ScrollView>
    </Page>
  );
}
