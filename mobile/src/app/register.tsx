import React, { useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, ScrollView, Share, Text, View } from "react-native";
import { Link } from "expo-router";
import { Button, ErrorText, Field, Page, colors } from "../components/ui";
import { api } from "../lib/api";
import { toAppError } from "../lib/errors";
import { useSession } from "./_layout";

const USERNAME = /^[a-z0-9._]{3,24}$/;

function validate(input: {
  name: string;
  username: string;
  phone: string;
  email: string;
  password: string;
}): string | null {
  if (input.name.trim().length < 2) return "Informe seu nome completo.";
  if (!USERNAME.test(input.username)) {
    return "O nome de usuário deve ter de 3 a 24 caracteres, usando apenas letras, números, ponto ou sublinhado.";
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(input.email)) return "Informe um e-mail válido.";
  if (input.phone && !/^[+0-9() .-]{8,24}$/.test(input.phone)) {
    return "Informe o telefone com código do país ou deixe o campo vazio.";
  }
  if (input.password.length < 8) return "A senha precisa ter pelo menos 8 caracteres.";
  if (!/[a-zA-Z]/.test(input.password) || !/[0-9]/.test(input.password)) {
    return "A senha precisa ter pelo menos uma letra e um número.";
  }
  return null;
}

export default function RegisterScreen() {
  const { setToken } = useSession();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (busy) return;
    const input = {
      name: name.trim(),
      username: username.trim().toLowerCase(),
      phone: phone.trim(),
      email: email.trim().toLowerCase(),
      password,
    };
    const problem = validate(input);
    if (problem) {
      setError(problem);
      return;
    }

    setBusy(true);
    setError("");
    try {
      const result = await api.register({
        ...input,
        ...(input.phone ? { phone: input.phone } : {}),
      });
      await setToken(result.token);
      Alert.alert(
        "Guarde seu código de recuperação",
        `${result.recoveryCode}\n\nEle é exibido apenas agora e será necessário se você esquecer a senha.`,
        [
          {
            text: "Salvar código",
            onPress: () =>
              void Share.share({
                message: `Código de recuperação NexoChat para ${input.email}: ${result.recoveryCode}`,
              }),
          },
          { text: "Entendi", style: "cancel" },
        ],
        { cancelable: false }
      );
    } catch (e) {
      setError(toAppError(e).message);
    } finally {
      setBusy(false);
    }
  };

  const canSubmit = Boolean(name.trim() && username.trim() && email.trim() && password);

  return (
    <Page style={{ paddingTop: 24 }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 40 }}>
          <Text style={{ color: colors.cyan, fontWeight: "700", letterSpacing: 2, marginBottom: 14 }}>NEXOCHAT</Text>
          <Text style={{ color: colors.text, fontSize: 29, fontWeight: "800", marginBottom: 8 }}>Criar conta</Text>
          <Text style={{ color: colors.muted, lineHeight: 21, marginBottom: 22 }}>
            Seu código de recuperação será exibido uma única vez após o cadastro.
          </Text>

          <Field
            label="Nome"
            placeholder="Seu nome"
            value={name}
            onChangeText={setName}
            autoCapitalize="words"
            autoComplete="name"
            textContentType="name"
          />
          <Field
            label="Nome de usuário"
            placeholder="ex.: maria.silva"
            value={username}
            onChangeText={value => setUsername(value.toLowerCase())}
            autoCapitalize="none"
            autoCorrect={false}
            hint="De 3 a 24 caracteres: letras, números, ponto ou sublinhado."
          />
          <Field
            label="Telefone (opcional)"
            placeholder="+55 11 99999-0000"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
          />
          <Field
            label="E-mail"
            placeholder="voce@empresa.com"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            textContentType="emailAddress"
          />
          <Field
            label="Senha"
            placeholder="Mínimo de 8 caracteres"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="new-password"
            textContentType="newPassword"
            hint="Use pelo menos uma letra e um número."
          />

          <ErrorText>{error}</ErrorText>

          <Button
            title="Criar conta"
            onPress={() => void submit()}
            disabled={!canSubmit}
            loading={busy}
            accessibilityHint="Cria a conta e entra automaticamente"
          />

          <View style={{ flexDirection: "row", justifyContent: "center", marginTop: 22, flexWrap: "wrap" }}>
            <Text style={{ color: colors.muted }}>Já tem conta? </Text>
            <Link href="/login" style={{ color: colors.cyan, fontWeight: "700" }}>
              Entrar
            </Link>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Page>
  );
}
