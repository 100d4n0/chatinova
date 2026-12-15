import React from "react";
import { ActivityIndicator, View } from "react-native";
import { colors } from "../components/ui";

/**
 * A rota "/" é neutra: o layout raiz decide entre login e conversas assim que
 * a sessão salva é lida, evitando o redirecionamento duplo que causava flicker.
 */
export default function Index() {
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center" }}>
      <ActivityIndicator color={colors.cyan} />
    </View>
  );
}
