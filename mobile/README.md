# NexoChat Mobile (cliente Android nativo)

Cliente Android em Expo + React Native + TypeScript + Expo Router. As telas nativas continuam disponíveis para cadastro, login e conversas básicas. O botão **Versão Web**, na lista de conversas, abre a interface web dentro do app sem substituir essas telas.

A WebView exige uma URL HTTPS da interface web e permite navegar somente no domínio configurado. A sessão do app é compartilhada com a interface web e permanece protegida no armazenamento seguro do Android. Na WebView, câmera, microfone e localização são solicitados quando a interface web pede esses recursos; as telas nativas mantêm seus próprios fluxos de permissão.

## Gerar um APK de teste no Ubuntu/Debian

O repositório inclui `scripts/build-android-apk.sh`. O APK é compilado no computador em que você executar o script; não há APK atualizado incluído neste pacote.

### Pré-requisitos

- Ubuntu/Debian de 64 bits, Node.js 20 ou superior e Corepack/pnpm 10.18.0.
- JDK 17 ou superior.
- Android Studio com Android SDK instalado, ao menos uma plataforma SDK Android e as licenças aceitas no SDK Manager.
- Espaço livre para dependências e para o Gradle/Android SDK baixarem componentes durante a primeira compilação.

No Android Studio, abra **SDK Manager**, instale o SDK recomendado pelo projeto/Expo e aceite as licenças. Configure `ANDROID_HOME` (ou `ANDROID_SDK_ROOT`) para o diretório do SDK. Exemplo comum no Linux: `export ANDROID_HOME="$HOME/Android/Sdk"`.

### Configurar e compilar

A URL da API deve ser HTTPS e acessível pelo telefone/emulador; inclua o endpoint tRPC completo `/api/trpc`. `EXPO_PUBLIC_WEB_UI_URL` é opcional. Se não for definida, o app abre a interface web na origem da URL da API.

```bash
cd mobile
cp .env.example .env
# Edite .env e informe a URL real da API.
# Opcional: EXPO_PUBLIC_WEB_UI_URL=https://chat.seudominio.com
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

`EXPO_PUBLIC_API_URL` e `EXPO_PUBLIC_WEB_UI_URL` são configurações públicas incorporadas ao aplicativo; não coloque senhas, tokens ou outros segredos nessas variáveis. O arquivo `.env.example` contém somente endereços de exemplo.

## Atualizações

Atualizações da interface web podem ser publicadas no servidor e aparecem na WebView quando ela é aberta novamente, sem substituir as telas nativas. Alterações no código nativo, nas permissões ou nas dependências do app exigem gerar e instalar uma nova versão Android. Este repositório não configura atualização OTA.

## Autenticação e sincronização

Login usa `auth.login` e cadastro `auth.register`; a sessão fica em `expo-secure-store` e segue como header `x-nexo-token` no tRPC. O código de recuperação informado no cadastro aparece apenas no alerta de confirmação e não é persistido. Conversas atualizam aproximadamente a cada 5 s e mensagens a cada 2 s, pois o backend atual não fornece WebSocket. Esta implementação não envia anexos.

Os tipos do router são mantidos manuais/minimais no app para evitar importar dependências Node/Drizzle do servidor no bundle nativo.
