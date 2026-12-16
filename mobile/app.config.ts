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
    version: process.env.EXPO_APP_VERSION ?? "0.8.19",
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
      versionCode: Number(process.env.EXPO_ANDROID_VERSION_CODE ?? "206"),
      adaptiveIcon: {
        foregroundImage: "./assets/adaptive-icon.png",
        backgroundColor: "#008069",
      },
      softwareKeyboardLayoutMode: "resize",
      predictiveBackGestureEnabled: false,
      permissions: [
        "INTERNET",
        "ACCESS_NETWORK_STATE",
        "CAMERA",
        "RECORD_AUDIO",
        "ACCESS_COARSE_LOCATION",
        "ACCESS_FINE_LOCATION",
        "READ_EXTERNAL_STORAGE",
        "WRITE_EXTERNAL_STORAGE",
        "READ_MEDIA_IMAGES",
        "READ_MEDIA_VIDEO",
        "READ_MEDIA_AUDIO",
        "READ_MEDIA_VISUAL_USER_SELECTED",
      ],
    },
    experiments: {
      typedRoutes: true,
    },
  };
};
