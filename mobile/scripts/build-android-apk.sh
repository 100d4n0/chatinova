#!/usr/bin/env bash
#
# Gera um APK Android instalável do NexoChat.
#
# Padrão: build de release (JavaScript embutido no APK, funciona sem o Metro).
# Use --debug para um build de desenvolvimento que exige `expo start` rodando.
#
set -Eeuo pipefail

APP_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
BUILD_KIND="release"
API_ARG=""
CONFIGURE_ON_DEVICE="false"

fail() {
  printf 'ERRO: %s\n' "$*" >&2
  exit 1
}

for arg in "$@"; do
  case "$arg" in
    --debug) BUILD_KIND="debug" ;;
    --release) BUILD_KIND="release" ;;
    --configure-on-device) CONFIGURE_ON_DEVICE="true" ;;
    -h|--help)
      printf 'Uso: %s [URL_DA_API] [--debug|--release] [--configure-on-device]\n' "$0"
      printf 'A URL deve terminar em /api/trpc, por exemplo https://chat.seudominio.com/api/trpc.\n'
      printf 'Com --configure-on-device o APK não traz servidor padrão e pede o endereço na primeira abertura.\n'
      exit 0
      ;;
    -*) fail "Opção desconhecida: $arg" ;;
    *)
      [[ -z "$API_ARG" ]] || fail "Informe apenas uma URL da API."
      API_ARG="$arg"
      ;;
  esac
done

if [[ "$BUILD_KIND" == "release" ]]; then
  APK_SOURCE="$APP_DIR/android/app/build/outputs/apk/release/app-release.apk"
  APK_OUTPUT="$APP_DIR/build-apk/NexoChat.apk"
else
  APK_SOURCE="$APP_DIR/android/app/build/outputs/apk/debug/app-debug.apk"
  APK_OUTPUT="$APP_DIR/build-apk/NexoChat-debug.apk"
fi

# --- URL da API -------------------------------------------------------------
api_url="${API_ARG:-${EXPO_PUBLIC_API_URL:-}}"
if [[ -z "$api_url" && -f "$APP_DIR/.env" ]]; then
  api_line="$(grep -E '^[[:space:]]*EXPO_PUBLIC_API_URL[[:space:]]*=' "$APP_DIR/.env" | tail -n 1 || true)"
  api_url="${api_line#*=}"
  api_url="$(printf '%s' "$api_url" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//" -e 's/[[:space:]]*#.*$//')"
fi

if [[ -n "$api_url" ]]; then
  [[ "$api_url" != *example.com* ]] || fail "A URL de exemplo ainda é um placeholder; use o endereço público real do servidor."
  [[ "$api_url" =~ ^https?://[^/?#[:space:]]+(/[^?#[:space:]]*)?$ ]] || fail "URL inválida: $api_url"
  api_url="${api_url%/}"
  [[ "$api_url" == */api/trpc ]] || fail "A URL precisa terminar em /api/trpc. Exemplo: https://chat.seudominio.com/api/trpc"
  export EXPO_PUBLIC_API_URL="$api_url"
elif [[ "$CONFIGURE_ON_DEVICE" != "true" ]]; then
  fail "Informe a URL real da API (ou use --configure-on-device para pedir o endereço na primeira abertura do app)."
fi

if [[ "$api_url" == http://* && "$BUILD_KIND" == "release" ]]; then
  printf 'AVISO: o APK de release aponta para HTTP (%s). Para uso fora da rede local, prefira HTTPS.\n' "$api_url" >&2
fi

# --- Pré-requisitos ---------------------------------------------------------
command -v node >/dev/null 2>&1 || fail "Node.js 20 ou superior não foi encontrado."
node_major="$(node -p 'Number(process.versions.node.split(".")[0])')"
(( node_major >= 20 )) || fail "Node.js 20 ou superior é necessário; versão encontrada: $(node --version)."

command -v java >/dev/null 2>&1 || fail "JDK 17 ou superior não foi encontrado. Instale um JDK e configure JAVA_HOME."
java_major="$(java -version 2>&1 | sed -n 's/.*version "\([0-9][0-9]*\).*/\1/p' | head -n 1)"
[[ -n "$java_major" ]] || fail "Não foi possível detectar a versão do Java."
(( java_major >= 17 )) || fail "JDK 17 ou superior é necessário; versão encontrada: $java_major."

sdk_root="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"
[[ -d "$sdk_root" ]] || fail "Android SDK não encontrado em '$sdk_root'. Instale pelo Android Studio e defina ANDROID_HOME."
[[ -d "$sdk_root/platforms" ]] || fail "Nenhuma plataforma Android instalada em '$sdk_root/platforms'. Abra o SDK Manager e instale uma plataforma."
export ANDROID_HOME="$sdk_root"
export ANDROID_SDK_ROOT="$sdk_root"

if command -v corepack >/dev/null 2>&1; then
  package_manager=(corepack pnpm)
elif command -v pnpm >/dev/null 2>&1; then
  package_manager=(pnpm)
else
  fail "pnpm não foi encontrado. Instale o Corepack (incluído no Node.js) ou o pnpm 10.18.0."
fi

printf 'API: %s\n' "${EXPO_PUBLIC_API_URL:-configuração no aparelho}"
printf 'Variante: %s\n\n' "$BUILD_KIND"

printf '1/4 Instalando dependências pelo lockfile...\n'
cd "$APP_DIR"
"${package_manager[@]}" install --frozen-lockfile

printf '\n2/4 Gerando o projeto Android (expo prebuild)...\n'
"${package_manager[@]}" exec expo prebuild --platform android --clean --no-install

# O plugin do React Native só reconhece Linux x86_64 ao montar o caminho do Hermes.
# Em Linux ARM64 o pacote hermes-compiler traz o binário x86_64, que roda por
# emulação (FEX/binfmt) em máquinas como as da Manus. Fixamos a pasta linux64-bin
# para que o Gradle não tente "detectar" o sistema operacional.
case "$(uname -m)" in
  aarch64|arm64)
    gradle_app="$APP_DIR/android/app/build.gradle"
    if [[ -f "$gradle_app" ]] && grep -q 'hermesc/%OS-BIN%/hermesc' "$gradle_app"; then
      sed -i 's|hermesc/%OS-BIN%/hermesc|hermesc/linux64-bin/hermesc|' "$gradle_app"
      printf 'Ajuste ARM64: Hermes configurado para hermesc/linux64-bin.\n'
    fi
    ;;
esac

printf '\n3/4 Compilando o APK (%s)...\n' "$BUILD_KIND"
(
  cd "$APP_DIR/android"
  if [[ "$BUILD_KIND" == "release" ]]; then
    ./gradlew --no-daemon assembleRelease
  else
    ./gradlew --no-daemon assembleDebug
  fi
)

[[ -f "$APK_SOURCE" ]] || fail "A compilação terminou sem encontrar o APK esperado em '$APK_SOURCE'."

printf '\n4/4 Validando e copiando o APK...\n'
if [[ "$BUILD_KIND" == "release" ]]; then
  # Sem `grep -q`: ele encerraria o `unzip` cedo e, com pipefail, o SIGPIPE
  # derrubaria a verificação mesmo com o bundle presente.
  unzip -l "$APK_SOURCE" | grep 'assets/index.android.bundle' >/dev/null \
    || fail "O APK não contém o bundle JavaScript; ele não abriria sem o Metro. Verifique o build de release."
fi

mkdir -p "$(dirname -- "$APK_OUTPUT")"
cp "$APK_SOURCE" "$APK_OUTPUT"
size="$(du -h "$APK_OUTPUT" | cut -f1)"
sha="$(sha256sum "$APK_OUTPUT" | cut -d' ' -f1)"

printf '\nAPK pronto: %s (%s)\nSHA-256: %s\n' "$APK_OUTPUT" "$size" "$sha"
if [[ "$BUILD_KIND" == "release" ]]; then
  printf '\nEste APK já inclui o JavaScript e abre sem o Metro. A assinatura é a chave de debug:\n'
  printf 'serve para testes e distribuição interna, mas não para publicar na Play Store.\n'
else
  printf '\nAPK de debug: requer `pnpm start` (Metro) acessível pelo aparelho.\n'
fi
printf 'Instale com: adb install -r "%s"\n' "$APK_OUTPUT"
