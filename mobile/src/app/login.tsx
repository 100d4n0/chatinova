import React, { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Text, View } from "react-native";
import { Button, ErrorText, Field, Page, colors } from "../components/ui";
import { trpc } from "../lib/api";
import { useSession } from "./_layout";

type Stage = "phone" | "code";

export default function LoginScreen() {
  const { setToken } = useSession();
  const [stage, setStage] = useState<Stage>("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(
      () => setCooldown(seconds => Math.max(0, seconds - 1)),
      1000
    );
    return () => clearTimeout(timer);
  }, [cooldown]);

  const requestCode = async () => {
    const normalizedPhone = phone.trim();
    if (!normalizedPhone) {
      setError(
        "Informe seu número com DDD. Para outros países, use + e o código do país."
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await trpc.auth.requestOtp.mutate({
        phone: normalizedPhone,
      });
      if (!result.sent) throw new Error("Não foi possível enviar o código.");
      setPhone(normalizedPhone);
      setStage("code");
      setCode("");
      setCooldown(Math.max(0, result.retryAfterSeconds || 0));
    } catch (e: any) {
      setError(e?.message || "Não foi possível enviar o SMS. Tente novamente.");
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async () => {
    if (!/^\d{6}$/.test(code)) {
      setError("Digite o código de 6 dígitos recebido por SMS.");
      return;
    }
    if (displayName.trim() && displayName.trim().length < 2) {
      setError("O nome precisa ter pelo menos 2 caracteres.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await trpc.auth.verifyOtp.mutate({
        phone,
        code,
        ...(displayName.trim() ? { name: displayName.trim() } : {}),
      });
      await setToken(result.token);
    } catch (e: any) {
      setError(
        e?.message || "Não foi possível verificar o código. Tente novamente."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <Text
          style={{
            color: colors.cyan,
            fontSize: 15,
            fontWeight: "700",
            letterSpacing: 2,
            marginBottom: 18,
          }}
        >
          NEXOCHAT
        </Text>
        <Text
          style={{
            color: colors.text,
            fontSize: 32,
            fontWeight: "800",
            marginBottom: 8,
          }}
        >
          {stage === "phone" ? "Boas-vindas" : "Confira seu SMS"}
        </Text>
        <Text style={{ color: colors.muted, fontSize: 16, marginBottom: 28 }}>
          {stage === "phone"
            ? "Brasil: informe DDD e número; +55 é automático. Outros países: use + e o código."
            : `Enviamos um código para ${phone}.`}
        </Text>
        {stage === "phone" ? (
          <>
            <Field
              placeholder="Telefone com DDD ou +código do país"
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              textContentType="telephoneNumber"
              editable={!busy}
            />
            <ErrorText>{error}</ErrorText>
            <Button
              title={busy ? "Enviando…" : "Enviar código por SMS"}
              onPress={requestCode}
              disabled={busy || !phone.trim()}
            />
          </>
        ) : (
          <>
            <Field
              placeholder="Nome para aparecer (opcional)"
              value={displayName}
              onChangeText={setDisplayName}
              autoCapitalize="words"
              maxLength={80}
              editable={!busy}
            />
            <Text
              style={{
                color: colors.muted,
                fontSize: 12,
                lineHeight: 17,
                marginTop: -7,
                marginBottom: 8,
              }}
            >
              Se deixar em branco, seu telefone será exibido até você escolher
              um nome.
            </Text>
            <Field
              placeholder="Código de 6 dígitos"
              value={code}
              onChangeText={value =>
                setCode(value.replace(/\D/g, "").slice(0, 6))
              }
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              maxLength={6}
              editable={!busy}
            />
            <ErrorText>{error}</ErrorText>
            <Button
              title={busy ? "Verificando…" : "Verificar código"}
              onPress={verifyCode}
              disabled={busy || code.length !== 6}
            />
            <Button
              title={
                cooldown > 0
                  ? `Reenviar código em ${cooldown}s`
                  : "Reenviar código"
              }
              onPress={requestCode}
              disabled={busy || cooldown > 0}
              quiet
            />
            <View
              style={{
                flexDirection: "row",
                justifyContent: "center",
                marginTop: 18,
              }}
            >
              <Text style={{ color: colors.muted }}>Número incorreto? </Text>
              <Text
                accessibilityRole="button"
                onPress={() => {
                  setStage("phone");
                  setCode("");
                  setDisplayName("");
                  setCooldown(0);
                  setError("");
                }}
                style={{ color: colors.cyan, fontWeight: "700" }}
              >
                Alterar telefone
              </Text>
            </View>
          </>
        )}
        <Text
          style={{
            color: colors.muted,
            fontSize: 12,
            lineHeight: 18,
            marginTop: 30,
          }}
        >
          Este primeiro app oferece conversas por texto. Chamadas nativas e
          recursos avançados virão em uma próxima etapa.
        </Text>
      </KeyboardAvoidingView>
    </Page>
  );
}
