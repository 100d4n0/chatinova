import React from "react";
import { Pressable, ScrollView, Text } from "react-native";
import { router } from "expo-router";
import { Page, colors } from "../components/ui";
import { ServerForm } from "../components/ServerForm";
import { getApiConfig } from "../lib/config";
import { clearPendingOtp } from "../lib/api";
import { useSession } from "./_layout";

export default function SettingsScreen() {
  const { setToken } = useSession();

  return (
    <Page>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 32 }}>
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Voltar"
          hitSlop={12}
          style={{ paddingVertical: 8, marginBottom: 18, alignSelf: "flex-start" }}
        >
          <Text style={{ color: colors.cyan, fontSize: 16 }}>‹ Voltar</Text>
        </Pressable>

        <Pressable onPress={() => router.push("/bots")} style={{ paddingVertical: 14, marginBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.line }} accessibilityRole="button"><Text style={{ color: colors.text, fontSize: 16, fontWeight: "600" }}>Gerenciar bots e autoatendimento</Text><Text style={{ color: colors.muted, marginTop: 4 }}>Comandos, horários e moderação automática</Text></Pressable>

        <ServerForm
          title="Servidor"
          description="Ao trocar de servidor a sessão atual é encerrada. Se o admin definir outra URL global, o app a aplica na próxima abertura quando ainda conseguir alcançar este servidor."
          submitLabel="Salvar e sair"
          initialValue={getApiConfig().url ?? ""}
          onConfigured={() => {
            void (async () => {
              await clearPendingOtp();
              await setToken(null);
              router.replace("/login");
            })();
          }}
        />
      </ScrollView>
    </Page>
  );
}
