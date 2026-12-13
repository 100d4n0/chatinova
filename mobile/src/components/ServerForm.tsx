import React, { useState } from "react";
import { Text, View } from "react-native";
import { Button, ErrorText, Field, colors } from "./ui";
import { getApiConfig, parseApiUrl, setApiConfig } from "../lib/config";
import { writeServerUrl } from "../lib/settings";

type Props = {
  /** Texto inicial: URL atual ou valor que falhou no build. */
  initialValue?: string;
  initialError?: string;
  title?: string;
  description?: string;
  submitLabel?: string;
  onConfigured: (url: string) => void;
};

/**
 * Endereço do servidor pode vir de EXPO_PUBLIC_API_URL no build ou ser informado
 * no aparelho. Assim o mesmo APK atende qualquer instalação do ChatInova.
 */
export function ServerForm({
  initialValue,
  initialError,
  title = "Conectar ao servidor",
  description = "Informe o endereço público do seu ChatInova. Ele precisa terminar em /api/trpc.",
  submitLabel = "Conectar",
  onConfigured,
}: Props) {
  const [value, setValue] = useState(initialValue ?? getApiConfig().url ?? "");
  const [error, setError] = useState(
    initialError ?? (getApiConfig().url ? "" : getApiConfig().error ?? "")
  );
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (busy) return;
    const parsed = parseApiUrl(value);
    if (!parsed.url) {
      setError(parsed.error ?? "Endereço inválido.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await writeServerUrl(parsed.url);
      setApiConfig(parsed);
      onConfigured(parsed.url);
    } catch {
      setError("Não foi possível salvar o endereço neste aparelho.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <Text style={{ color: colors.text, fontSize: 26, fontWeight: "800", marginBottom: 10 }}>{title}</Text>
      <Text style={{ color: colors.muted, fontSize: 15, lineHeight: 22, marginBottom: 22 }}>{description}</Text>
      <Field
        label="Endereço do servidor"
        placeholder="https://chat.seudominio.com/api/trpc"
        value={value}
        onChangeText={text => {
          setValue(text);
          if (error) setError("");
        }}
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="url"
        textContentType="URL"
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
        invalid={Boolean(error)}
        hint="Exemplo: https://chat.empresa.com/api/trpc"
      />
      <ErrorText>{error}</ErrorText>
      <Button
        title={submitLabel}
        onPress={() => void submit()}
        disabled={!value.trim()}
        loading={busy}
        accessibilityHint="Salva o endereço e conecta ao servidor"
      />
    </View>
  );
}
