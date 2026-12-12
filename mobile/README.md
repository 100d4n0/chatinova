# NexoChat Mobile (cliente Android nativo)

Cliente Android nativo em Expo + React Native + TypeScript + Expo Router. A interface usa componentes React Native, sem WebView. O MVP cobre cadastro/login, lista de conversas, leitura e envio de mensagens de texto. Chamadas, recursos avançados de grupo, notificações, criptografia e anexos ainda não estão integrados neste cliente.

## Gerar um APK de teste no Ubuntu/Debian

O repositório inclui `scripts/build-android-apk.sh`. O APK é compilado no computador em que você executar o script; não há APK atualizado incluído neste pacote.

### Pré-requisitos

- Ubuntu/Debian de 64 bits, Node.js 20 ou superior e Corepack/pnpm 10.18.0.
- JDK 17 ou superior.
- Android Studio com Android SDK instalado, ao menos uma plataforma SDK Android e as licenças aceitas no SDK Manager.
- Espaço livre para dependências e para o Gradle/Android SDK baixarem componentes durante a primeira compilação.

No Android Studio, abra **SDK Manager**, instale o SDK recomendado pelo projeto/Expo e aceite as licenças. Configure `ANDROID_HOME` (ou `ANDROID_SDK_ROOT`) para o diretório do SDK. Exemplo comum no Linux: `export ANDROID_HOME="$HOME/Android/Sdk"`.

### Configurar e compilar

A URL deve ser HTTPS e acessível pelo telefone/emulador; inclua o endpoint tRPC completo `/api/trpc`.

```bash
cd mobile
cp .env.example .env
# Edite .env e troque api.example.com pela URL real da API
chmod +x scripts/build-android-apk.sh
./scripts/build-android-apk.sh
```

Também é possível passar a URL diretamente, sem gravá-la em `.env`:

```bash
./scripts/build-android-apk.sh "https://chat.seudominio.com/api/trpc"
```

O script instala exatamente as dependências do lockfile, gera os arquivos nativos Android com Expo Prebuild e executa `gradlew assembleDebug`. O resultado fica em `build-apk/NexoChat-debug.apk`. A primeira compilação pode demorar e baixar componentes do Android SDK/Gradle. O comando `prebuild --clean` recria a pasta `android/`; faça backup de alterações nativas manuais antes de executar novamente.

Para instalar em um aparelho conectado com depuração USB habilitada, use `adb install -r build-apk/NexoChat-debug.apk`. O pacote é de debug/teste; não serve como versão assinada para publicação na Play Store.

## Desenvolvimento e validações

Na pasta `mobile/`, instale as dependências com `pnpm install` e inicie o Expo com `pnpm start`. Para validar tipos, execute `pnpm check`. A exportação `pnpm exec expo export --platform android` gera o bundle JavaScript, não um APK.

`EXPO_PUBLIC_API_URL` é uma configuração pública que será incorporada ao aplicativo; não coloque senhas, tokens ou outros segredos nessa variável. O arquivo `.env.example` contém somente um endereço de exemplo.

## Autenticação e sincronização

Login usa `auth.login` e cadastro `auth.register`; a sessão fica em `expo-secure-store` e segue como header `x-nexo-token` no tRPC. O código de recuperação informado no cadastro aparece apenas no alerta de confirmação e não é persistido. Conversas atualizam aproximadamente a cada 5 s e mensagens a cada 2 s, pois o backend atual não fornece WebSocket. Esta implementação não envia anexos.

Os tipos do router são mantidos manuais/minimais no app para evitar importar dependências Node/Drizzle do servidor no bundle nativo.
