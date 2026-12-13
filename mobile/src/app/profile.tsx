import React, { useEffect, useState } from "react";
import {
  Alert,
  Image,
  Pressable,
  ScrollView,
  Switch,
  Text,
  View,
} from "react-native";
import { router } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { Button, ErrorText, Field, Page, colors } from "../components/ui";
import { trpc } from "../lib/api";

type ProfileAccount = {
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
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    trpc.auth.me
      .query()
      .then((account: ProfileAccount | null) => {
        if (!active || !account) return;
        setName(isPhoneFallback(account) ? "" : (account.name ?? ""));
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
    const size = Math.floor(photo.fileSize ?? fileBlob.size);
    if (size <= 0) throw new Error("Não foi possível ler o arquivo da foto.");
    if (size > 4 * 1024 * 1024)
      throw new Error("A foto precisa ter até 4 MB. Escolha uma imagem menor.");

    const extension = mimeType.split("/")[1]?.replace("jpeg", "jpg") || "jpg";
    const fileName = photo.fileName || `avatar-${Date.now()}.${extension}`;
    const upload = await trpc.auth.presignAvatar.mutate({
      fileName,
      mimeType,
      size,
    });
    const form = new FormData();
    for (const [key, value] of Object.entries(
      upload.uploadFields as Record<string, string>
    ))
      form.append(key, value);
    form.append("file", {
      uri: photo.uri,
      name: fileName,
      type: mimeType,
    } as unknown as Blob);
    const response = await fetch(upload.uploadUrl, {
      method: "POST",
      body: form,
    });
    if (!response.ok) throw new Error("Falha no envio da foto.");
    return upload.publicUrl as string;
  };

  const saveProfile = async () => {
    const cleanName = name.trim();
    if (cleanName.length === 1) {
      setError("O nome precisa ter pelo menos 2 caracteres.");
      return;
    }
    if (cleanName.length > 80) {
      setError("O nome pode ter até 80 caracteres.");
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
          disabled={loading || saving}
        />
      </ScrollView>
    </Page>
  );
}
