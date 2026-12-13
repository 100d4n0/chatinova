import React, { useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, Share, Text, View } from "react-native";
import { Link, router } from "expo-router";
import { Button, ErrorText, Field, Page, colors } from "../components/ui";
import { api } from "../lib/api";
import { apiHost, getApiConfig } from "../lib/config";
import { toAppError } from "../lib/errors";
import { useSession } from "./_layout";

type Mode = "login" | "recover";

export default function LoginScreen() {
  const { setToken } = useSession();
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError("");
    setPassword("");
    setNewPassword("");
  };

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (mode === "login") {
        const result = await api.login(email.trim(), password);
        await setToken(result.token);
      } else {
        const result = await api.recover(email.trim(), recoveryCode.trim(), newPassword);
        setPassword("");
        setNewPassword("");
        setRecoveryCode("");
        setMode("login");
        Alert.alert(
          "Senha alterada",
          "Guarde o novo código de recuperação. Ele substituiu o anterior.",
          [
            { text: "Salvar", onPress: () => void Share.share({ message: `Código de recuperação NexoChat: ${result.recoveryCode}` }) },
            { text: "Entendi", style: "cancel" },
          ]
        );
      }
    } catch (e) {
      setError(toAppError(e).message);
    } finally {
      setBusy(false);
    }
  };

  const canSubmit =
    mode === "login"
      ? email.trim().length > 3 && password.length > 0
      : email.trim().length > 3 && recoveryCode.trim().length >= 4 && newPassword.length >= 8;

  return (
    <Page>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 32 }}>
          <Text style={{ color: colors.cyan, fontSize: 15, fontWeight: "700", letterSpacing: 2, marginBottom: 20 }}>
            NEXOCHAT
          </Text>
          <Text style={{ color: colors.text, fontSize: 32, fontWeight: "800", marginBottom: 8 }}>
            {mode === "login" ? "Boas-vindas" : "Recuperar acesso"}
          </Text>
          <Text style={{ color: colors.muted, fontSize: 16, lineHeight: 23, marginBottom: 26 }}>
            {mode === "login"
              ? "Entre para continuar suas conversas."
              : "Informe o e-mail, o código de recuperação e a nova senha."}
          </Text>

          <Field
            label="E-mail"
            placeholder="voce@empresa.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            textContentType="emailAddress"
            returnKeyType="next"
            value={email}
            onChangeText={setEmail}
          />

          {mode === "login" ? (
            <Field
              label="Senha"
              placeholder="Sua senha"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={() => void submit()}
            />
          ) : (
            <>
              <Field
                label="Código de recuperação"
                placeholder="Código recebido no cadastro"
                value={recoveryCode}
                onChangeText={setRecoveryCode}
                autoCapitalize="none"
                autoCorrect={false}
              />
              <Field
                label="Nova senha"
                placeholder="Mínimo de 8 caracteres, com letra e número"
                value={newPassword}
                onChangeText={setNewPassword}
                secureTextEntry
                autoComplete="new-password"
                textContentType="newPassword"
                hint="Use pelo menos 8 caracteres, com uma letra e um número."
              />
            </>
          )}

          <ErrorText>{error}</ErrorText>

          <Button
            title={mode === "login" ? "Entrar" : "Redefinir senha"}
            onPress={() => void submit()}
            disabled={!canSubmit}
            loading={busy}
            accessibilityHint={
              mode === "login" ? "Autentica com o e-mail e a senha informados" : "Define uma nova senha para a conta"
            }
          />

          <View style={{ alignItems: "center", marginTop: 18 }}>
            <Pressable
              accessibilityRole="button"
              onPress={() => switchMode(mode === "login" ? "recover" : "login")}
              hitSlop={8}
            >
              <Text style={{ color: colors.cyan, fontWeight: "600" }}>
                {mode === "login" ? "Esqueci minha senha" : "Voltar para o login"}
              </Text>
            </Pressable>
          </View>

          {mode === "login" ? (
            <View style={{ flexDirection: "row", justifyContent: "center", marginTop: 24, flexWrap: "wrap" }}>
              <Text style={{ color: colors.muted }}>Ainda não tem conta? </Text>
              <Link href="/register" style={{ color: colors.cyan, fontWeight: "700" }}>
                Criar conta
              </Link>
            </View>
          ) : null}

          <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 28 }}>
            Esta versão oferece conversas por texto. Chamadas e envio de arquivos continuam disponíveis na versão web.
          </Text>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Configurar servidor"
            accessibilityHint={`Servidor atual: ${apiHost() || "não configurado"}`}
            onPress={() => router.push("/settings")}
            hitSlop={8}
            style={{ alignSelf: "center", marginTop: 22 }}
          >
            <Text style={{ color: colors.muted, fontSize: 12 }}>
              Servidor: <Text style={{ color: colors.cyan }}>{apiHost() || "não configurado"}</Text>
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </Page>
  );
}
