#!/usr/bin/env bash
set -Eeuo pipefail

APP_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
APK_SOURCE="$APP_DIR/android/app/build/outputs/apk/debug/app-debug.apk"
APK_OUTPUT="$APP_DIR/build-apk/NexoChat-debug.apk"

fail() {
  printf 'ERRO: %s\n' "$*" >&2
  exit 1
}

if [[ $# -gt 1 ]]; then
  printf 'Uso: %s [URL_DA_API]\n' "$0" >&2
  exit 2
fi

# Use o argumento, variável do shell ou a configuração simples em .env (sem executar o arquivo).
api_url="${EXPO_PUBLIC_API_URL:-}"
if [[ $# -eq 1 ]]; then
  api_url="$1"
elif [[ -z "$api_url" && -f "$APP_DIR/.env" ]]; then
  api_line="$(grep -E '^[[:space:]]*EXPO_PUBLIC_API_URL[[:space:]]*=' "$APP_DIR/.env" | tail -n 1 || true)"
  api_url="${api_line#*=}"
  api_url="$(printf '%s' "$api_url" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//" -e 's/[[:space:]]*#.*$//')"
fi
[[ -n "$api_url" ]] || fail "Informe a URL real da API: copie .env.example para .env e edite EXPO_PUBLIC_API_URL, ou passe-a como argumento."
[[ "$api_url" != *api.example.com* ]] || fail "A URL de exemplo ainda é um placeholder; use o endereço público real do seu servidor."
[[ "$api_url" =~ ^https?://[^/[:space:]?#]+(/[[:space:]^?#]*)?/api/trpc/?$ ]] || fail "URL inválida. Use, por exemplo: https://chat.seudominio.com/api/trpc"
export EXPO_PUBLIC_API_URL="$api_url"

command -v node >/dev/null 2>&1 || fail "Node.js 20 ou superior não foi encontrado."
node_major="$(node -p 'Number(process.versions.node.split(".")[0])')"
(( node_major >= 20 )) || fail "Node.js 20 ou superior é necessário; versão encontrada: $(node --version)."

command -v java >/dev/null 2>&1 || fail "JDK 17 ou superior não foi encontrado. Instale um JDK compatível e configure JAVA_HOME."
java_major="$(java -version 2>&1 | sed -n 's/.*version "\([0-9][0-9]*\).*/\1/p' | head -n 1)"
[[ -n "$java_major" ]] || fail "Não consegui detectar a versão do Java."
(( java_major >= 17 )) || fail "JDK 17 ou superior é necessário; versão encontrada: $java_major."

sdk_root="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"
[[ -d "$sdk_root" ]] || fail "Android SDK não encontrado em '$sdk_root'. Instale-o pelo Android Studio e defina ANDROID_HOME ou ANDROID_SDK_ROOT."
platform_dir="$(find "$sdk_root/platforms" -mindepth 1 -maxdepth 1 -type d -name 'android-*' -print -quit 2>/dev/null || true)"
[[ -n "$platform_dir" ]] || fail "Nenhuma plataforma Android instalada em '$sdk_root/platforms'. Instale a plataforma SDK exigida pelo Expo no SDK Manager do Android Studio."
export ANDROID_HOME="$sdk_root"
export ANDROID_SDK_ROOT="$sdk_root"

if command -v corepack >/dev/null 2>&1; then
  package_manager=(corepack pnpm)
elif command -v pnpm >/dev/null 2>&1; then
  package_manager=(pnpm)
else
  fail "pnpm não foi encontrado. Instale Corepack (incluído em versões recentes do Node.js) ou pnpm 10.18.0."
fi

printf 'API configurada: %s\n' "$EXPO_PUBLIC_API_URL"
printf 'Instalando dependências usando o lockfile do cliente...\n'
cd "$APP_DIR"
"${package_manager[@]}" install --frozen-lockfile

printf 'Gerando os arquivos nativos Android a partir da configuração Expo...\n'
"${package_manager[@]}" exec expo prebuild --platform android --clean --no-install

printf 'Compilando variante debug...\n'
(
  cd "$APP_DIR/android"
  ./gradlew --no-daemon assembleDebug
)

[[ -f "$APK_SOURCE" ]] || fail "A compilação terminou sem encontrar o APK esperado em '$APK_SOURCE'."
mkdir -p "$(dirname -- "$APK_OUTPUT")"
cp "$APK_SOURCE" "$APK_OUTPUT"
printf '\nAPK de teste criado em:\n%s\n' "$APK_OUTPUT"
printf 'Este é um APK debug para teste; não é um pacote assinado para publicação na Play Store.\n'
