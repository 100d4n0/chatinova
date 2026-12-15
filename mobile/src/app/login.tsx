import React, { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { api, clearPendingOtp, readPendingOtp, writePendingOtp } from "../lib/api";
import { toAppError } from "../lib/errors";
import { useSession } from "./_layout";
import { colors, Page } from "../components/ui";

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
    const timer = setTimeout(
      () => setCooldown(value => Math.max(0, value - 1)),
      1000
    );
    return () => clearTimeout(timer);
  }, [cooldown]);

  const requestCode = async () => {
    const value = phone.trim();
    if (!value) {
      setError(
        "Informe seu número com DDD. Para outros países, use + e o código do país."
      );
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

  const inputStyle = {
    minHeight: 44,
    flex: 1,
    color: colors.text,
    fontSize: 14,
    paddingVertical: 10,
  } as const;

  return (
    <Page style={{ paddingHorizontal: 0 }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: "center",
            paddingHorizontal: 20,
            paddingTop: 24,
            paddingBottom: 18,
          }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ width: "100%", maxWidth: 400, alignSelf: "center" }}>
            <View
              style={{
                padding: 22,
                borderRadius: 24,
                backgroundColor: "#0B1D33",
                borderWidth: 1,
                borderColor: "rgba(124,184,232,0.16)",
                shadowColor: "#000000",
                shadowOpacity: 0.2,
                shadowRadius: 20,
                shadowOffset: { width: 0, height: 12 },
                elevation: 5,
              }}
            >
              <View
                style={{
                  width: 44,
                  height: 44,
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 16,
                  backgroundColor: "rgba(38,198,218,0.17)",
                }}
              >
                <MaterialCommunityIcons
                  name="shield-check-outline"
                  size={21}
                  color="#A8F0F4"
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                />
              </View>
              <Text
                style={{
                  color: colors.text,
                  fontSize: 21,
                  fontWeight: "800",
                  marginTop: 16,
                }}
              >
                Acesse com seu telefone
              </Text>
              <Text
                style={{
                  color: colors.muted,
                  fontSize: 13,
                  lineHeight: 19,
                  marginTop: 5,
                }}
              >
                {stage === "phone"
                  ? "Informe seu número para receber um código de acesso por SMS."
                  : "Digite o código de 6 dígitos enviado por SMS."}
              </Text>

              <View
                accessibilityLabel={`Etapa ${stage === "phone" ? "1 de 2" : "2 de 2"}`}
                style={{
                  flexDirection: "row",
                  gap: 8,
                  marginTop: 19,
                  marginBottom: 20,
                }}
              >
                <View
                  style={{
                    flex: 1,
                    height: 5,
                    borderRadius: 4,
                    backgroundColor: "#47D5E2",
                  }}
                />
                <View
                  style={{
                    flex: 1,
                    height: 5,
                    borderRadius: 4,
                    backgroundColor:
                      stage === "code" ? "#47D5E2" : "rgba(143,170,196,0.2)",
                  }}
                />
              </View>

              {stage === "phone" ? (
                <>
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: 11,
                      letterSpacing: 0.7,
                      marginBottom: 7,
                    }}
                  >
                    NÚMERO DE TELEFONE
                  </Text>
                  <View
                    style={{
                      minHeight: 48,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                      paddingHorizontal: 12,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: "#2F8199",
                      backgroundColor: "#122A43",
                    }}
                  >
                    <MaterialCommunityIcons
                      name="message-text-outline"
                      size={17}
                      color={colors.muted}
                      accessibilityElementsHidden
                      importantForAccessibility="no"
                    />
                    <TextInput
                      accessibilityLabel="Número de telefone"
                      value={phone}
                      onChangeText={setPhone}
                      placeholder="(11) 99999-9999"
                      placeholderTextColor={colors.muted}
                      keyboardType="phone-pad"
                      textContentType="telephoneNumber"
                      autoComplete="tel"
                      editable={!busy}
                      returnKeyType="send"
                      onSubmitEditing={() => void requestCode()}
                      style={inputStyle}
                    />
                  </View>
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: 11,
                      lineHeight: 16,
                      marginTop: 8,
                    }}
                  >
                    Brasil: informe o DDD; o +55 será aplicado automaticamente.
                    Para outros países, comece com + e o código do país. Não
                    informaremos se o número já tem conta.
                  </Text>
                  <Text
                    style={{ color: colors.danger, fontSize: 12, marginTop: 8 }}
                  >
                    {error}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{
                      disabled: busy || !phone.trim(),
                      busy,
                    }}
                    onPress={() => void requestCode()}
                    disabled={busy || !phone.trim()}
                    style={({ pressed }) => ({
                      minHeight: 45,
                      alignItems: "center",
                      justifyContent: "center",
                      borderRadius: 14,
                      backgroundColor: "#078092",
                      opacity:
                        busy || !phone.trim() ? 0.55 : pressed ? 0.82 : 1,
                      marginTop: 16,
                    })}
                  >
                    <Text
                      style={{
                        color: "#062337",
                        fontSize: 13,
                        fontWeight: "700",
                      }}
                    >
                      {busy ? "Enviando código…" : "Enviar código por SMS"}
                    </Text>
                  </Pressable>
                </>
              ) : (
                <>
                  <Text
                    style={{ color: "#D6E6F5", fontSize: 12, marginBottom: 14 }}
                  >
                    Número informado:{" "}
                    <Text style={{ color: "#B9F2F5", fontWeight: "700" }}>
                      {phone.trim()}
                    </Text>
                  </Text>
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: 11,
                      letterSpacing: 0.7,
                      marginBottom: 6,
                    }}
                  >
                    NOME PARA APARECER (OPCIONAL)
                  </Text>
                  <TextInput
                    accessibilityLabel="Nome para aparecer (opcional)"
                    value={name}
                    onChangeText={setName}
                    placeholder="Seu nome"
                    placeholderTextColor={colors.muted}
                    autoComplete="name"
                    autoCapitalize="words"
                    maxLength={80}
                    editable={!busy}
                    style={{
                      minHeight: 42,
                      color: colors.text,
                      backgroundColor: "#122A43",
                      borderColor: colors.line,
                      borderWidth: 1,
                      borderRadius: 12,
                      paddingHorizontal: 12,
                      paddingVertical: 9,
                      fontSize: 13,
                      marginBottom: 5,
                    }}
                  />
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: 11,
                      lineHeight: 15,
                      marginBottom: 14,
                    }}
                  >
                    {name.trim().length === 1
                      ? "O nome precisa ter pelo menos 2 caracteres."
                      : "Se deixar em branco, seu telefone será exibido até você escolher um nome."}
                  </Text>
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: 11,
                      letterSpacing: 0.7,
                      marginBottom: 6,
                    }}
                  >
                    CÓDIGO DE VERIFICAÇÃO
                  </Text>
                  <TextInput
                    accessibilityLabel="Código de verificação de 6 dígitos"
                    value={code}
                    onChangeText={value =>
                      setCode(value.replace(/\D/g, "").slice(0, 6))
                    }
                    placeholder="0 0 0 0 0 0"
                    placeholderTextColor={colors.muted}
                    keyboardType="number-pad"
                    textContentType="oneTimeCode"
                    autoComplete="sms-otp"
                    maxLength={6}
                    editable={!busy}
                    returnKeyType="done"
                    onSubmitEditing={() => void verifyCode()}
                    style={{
                      minHeight: 48,
                      color: colors.text,
                      backgroundColor: "#122A43",
                      borderColor: "#38A7C0",
                      borderWidth: 1.5,
                      borderRadius: 12,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      fontSize: 18,
                      fontVariant: ["tabular-nums"],
                      letterSpacing: 5,
                      textAlign: "center",
                    }}
                  />
                  <Text
                    style={{ color: colors.muted, fontSize: 11, marginTop: 8 }}
                    accessibilityLiveRegion="polite"
                  >
                    {cooldown > 0
                      ? `Você poderá pedir outro código em ${cooldown} s.`
                      : "Se o SMS não chegou, você pode solicitar outro código."}
                  </Text>
                  <Text
                    style={{ color: colors.danger, fontSize: 12, marginTop: 7 }}
                  >
                    {error}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{
                      disabled: busy || code.length !== 6,
                      busy,
                    }}
                    onPress={() => void verifyCode()}
                    disabled={busy || code.length !== 6}
                    style={({ pressed }) => ({
                      minHeight: 45,
                      alignItems: "center",
                      justifyContent: "center",
                      borderRadius: 14,
                      backgroundColor: "#078092",
                      opacity:
                        busy || code.length !== 6 ? 0.55 : pressed ? 0.82 : 1,
                      marginTop: 9,
                    })}
                  >
                    <Text
                      style={{
                        color: "#062337",
                        fontSize: 13,
                        fontWeight: "700",
                      }}
                    >
                      {busy ? "Verificando…" : "Verificar código"}
                    </Text>
                  </Pressable>
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginTop: 12,
                    }}
                  >
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setStage("phone");
                        void clearPendingOtp();
                        setCode("");
                        setName("");
                        setCooldown(0);
                        setError("");
                      }}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        minHeight: 36,
                        paddingRight: 8,
                      }}
                    >
                      <MaterialCommunityIcons
                        name="arrow-left"
                        size={17}
                        color="#B9F2F5"
                      />
                      <Text
                        style={{
                          color: "#B9F2F5",
                          fontSize: 12,
                          fontWeight: "600",
                          marginLeft: 5,
                        }}
                      >
                        Alterar telefone
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{
                        disabled: busy || cooldown > 0,
                        busy,
                      }}
                      onPress={() => void requestCode()}
                      disabled={busy || cooldown > 0}
                      style={{
                        minHeight: 36,
                        justifyContent: "center",
                        paddingLeft: 8,
                      }}
                    >
                      <Text
                        style={{
                          color: colors.muted,
                          fontSize: 12,
                          opacity: busy || cooldown > 0 ? 0.5 : 1,
                        }}
                      >
                        {busy ? "Enviando…" : "Reenviar código"}
                      </Text>
                    </Pressable>
                  </View>
                </>
              )}
            </View>
            <Text
              style={{
                color: colors.muted,
                fontSize: 10.5,
                lineHeight: 16,
                textAlign: "center",
                marginTop: 17,
              }}
            >
              Ao continuar você concorda com o uso interno da sua empresa. As
              mensagens ficam no banco do projeto e os anexos em armazenamento
              privado.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Page>
  );
}
