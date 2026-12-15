import React, { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, Text, View } from "react-native";
import { router } from "expo-router";
import { Button, ErrorText, Field, Page, colors } from "../components/ui";
import { api, clearPendingOtp, readPendingOtp, writePendingOtp } from "../lib/api";
import { apiHost } from "../lib/config";
import { toAppError } from "../lib/errors";
import { useSession } from "./_layout";

type Stage = "phone" | "code";

export default function LoginScreen() {
  const { setToken } = useSession();
  const [stage, setStage] = useState<Stage>("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void readPendingOtp().then(pending => {
      if (!active || !pending) return;
      setPhone(pending.phone);
      setStage("code");
      setCooldown(Math.max(0, Math.ceil((pending.cooldownUntil - Date.now()) / 1000)));
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown(value => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const requestCode = async () => {
    const value = phone.trim();
    if (!value) {
      setError("Informe seu número com DDD. Para outros países, use + e o código do país.");
      return;
    }
    setBusy(true);
    setError("");
    await writePendingOtp(value);
    try {
      const result = await api.requestOtp(value);
      setPhone(value);
      setCode("");
      setStage("code");
      setCooldown(result.retryAfterSeconds || 0);
      await writePendingOtp(value, Date.now() + (result.retryAfterSeconds || 0) * 1000);
    } catch (e) {
      await clearPendingOtp();
      setError(toAppError(e).message);
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async () => {
    if (!/^\d{6}$/.test(code)) {
      setError("Digite o código de 6 dígitos recebido por SMS.");
      return;
    }
    if (name.trim() && name.trim().length < 2) {
      setError("O nome precisa ter pelo menos 2 caracteres.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await api.verifyOtp(phone, code, name.trim() || undefined);
      await clearPendingOtp();
      await setToken(result.token);
    } catch (e) {
      setError(toAppError(e).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <Text style={{ color: colors.cyan, fontSize: 25, fontWeight: "800", marginBottom: 20 }}>
          NexoChat
        </Text>
        <Text style={{ color: colors.text, fontSize: 30, fontWeight: "800", marginBottom: 8 }}>
          {stage === "phone" ? "Boas-vindas" : "Confira seu SMS"}
        </Text>
        <Text style={{ color: colors.muted, fontSize: 16, lineHeight: 23, marginBottom: 26 }}>
          {stage === "phone"
            ? "Brasil: informe DDD e número. Para outros países, use + e o código."
            : `Enviamos um código para ${phone}.`}
        </Text>

        {stage === "phone" ? (
          <>
            <Field
              label="Número de telefone"
              placeholder="(11) 99999-0000"
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              textContentType="telephoneNumber"
              editable={!busy}
              onSubmitEditing={() => void requestCode()}
            />
            <ErrorText>{error}</ErrorText>
            <Button title={busy ? "Enviando…" : "Enviar código por SMS"} onPress={() => void requestCode()} disabled={busy || !phone.trim()} loading={busy} />
          </>
        ) : (
          <>
            <Field
              label="Nome para aparecer (opcional)"
              placeholder="Seu nome"
              value={name}
              onChangeText={setName}
              autoCapitalize="words"
              maxLength={80}
              editable={!busy}
            />
            <Field
              label="Código de 6 dígitos"
              placeholder="Código recebido por SMS"
              value={code}
              onChangeText={value => setCode(value.replace(/\D/g, "").slice(0, 6))}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              maxLength={6}
              editable={!busy}
              onSubmitEditing={() => void verifyCode()}
            />
            <ErrorText>{error}</ErrorText>
            <Button title={busy ? "Verificando…" : "Verificar código"} onPress={() => void verifyCode()} disabled={busy || code.length !== 6} loading={busy} />
            <Button
              title={cooldown > 0 ? `Reenviar código em ${cooldown}s` : "Reenviar código"}
              onPress={() => void requestCode()}
              disabled={busy || cooldown > 0}
              quiet
            />
            <View style={{ flexDirection: "row", justifyContent: "center", marginTop: 18 }}>
              <Text style={{ color: colors.muted }}>Número incorreto? </Text>
              <Pressable
                accessibilityRole="button"
                onClick={() => {
                  setStage("phone");
                  void clearPendingOtp();
                  setCode("");
                  setName("");
                  setCooldown(0);
                  setError("");
                }}
              >
                <Text style={{ color: colors.cyan, fontWeight: "700" }}>Alterar telefone</Text>
              </Pressable>
            </View>
          </>
        )}

        <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 28 }}>
          O cadastro é criado automaticamente no primeiro acesso confirmado. Esta versão oferece conversas por texto.
        </Text>
        <Pressable accessibilityRole="button" onPress={() => router.push("/settings")} hitSlop={8} style={{ alignSelf: "center", marginTop: 22 }}>
          <Text style={{ color: colors.muted, fontSize: 12 }}>Servidor: <Text style={{ color: colors.cyan }}>{apiHost() || "não configurado"}</Text></Text>
        </Pressable>
      </KeyboardAvoidingView>
    </Page>
  );
}
