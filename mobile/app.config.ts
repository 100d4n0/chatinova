import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * Configuração do Expo calculada no momento do build.
 *
 * - A URL da API é lida de EXPO_PUBLIC_API_URL para decidir se o APK precisa de
 *   tráfego HTTP liberado (apenas cenários locais) ou HTTPS obrigatório.
 * - Ícones e splash ficam em ./assets e são versionados no repositório.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const apiUrl = (process.env.EXPO_PUBLIC_API_URL ?? "").trim();
  // HTTP só é liberado no manifesto quando o APK não traz servidor fixo (configuração
  // no aparelho) ou quando o build aponta explicitamente para um servidor HTTP local.
  // Builds com URL HTTPS mantêm o bloqueio de tráfego em texto claro.
  const usesCleartextTraffic = !apiUrl || /^http:\/\//i.test(apiUrl);

  return {
    ...config,
    name: "NexoChat",
    slug: "nexochat-mobile",
    scheme: "nexochat",
    version: process.env.EXPO_APP_VERSION ?? "0.5.0",
    orientation: "portrait",
    userInterfaceStyle: "light",
    icon: "./assets/icon.png",
    plugins: [
      "expo-router",
      "expo-secure-store",
      [
        "expo-splash-screen",
        {
          image: "./assets/splash-icon.png",
          imageWidth: 180,
          resizeMode: "contain",
          backgroundColor: "#008069",
        },
      ],
      [
        "expo-build-properties",
        {
          android: {
            usesCleartextTraffic,
          },
        },
      ],
    ],
    android: {
      package: "com.nexochat.mobile",
      versionCode: Number(process.env.EXPO_ANDROID_VERSION_CODE ?? "5"),
      adaptiveIcon: {
        foregroundImage: "./assets/adaptive-icon.png",
        backgroundColor: "#008069",
      },
      softwareKeyboardLayoutMode: "resize",
      predictiveBackGestureEnabled: false,
      permissions: ["INTERNET", "ACCESS_NETWORK_STATE"],
      blockedPermissions: [
        "android.permission.READ_EXTERNAL_STORAGE",
        "android.permission.WRITE_EXTERNAL_STORAGE",
      ],
    },
    experiments: {
      typedRoutes: true,
    },
  };
};
