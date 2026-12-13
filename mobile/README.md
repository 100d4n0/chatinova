# NexoChat Mobile (Android)

Cliente Android nativo em Expo + React Native + TypeScript + Expo Router, sem WebView.

Cobre autenticação por telefone com código OTP, lista de conversas com busca de pessoas, leitura e envio de mensagens de texto, com histórico paginado. Chamadas, anexos, notificações e criptografia continuam exclusivos da versão web.

## Gerar um APK

```bash
cd mobile
pnpm install
pnpm build:apk --configure-on-device                   # APK que pede o servidor na 1ª abertura
pnpm build:apk https://chat.seudominio.com/api/trpc    # APK já apontando para o servidor
```

O script gera um **APK de release** com o JavaScript embutido — abre e funciona sem o Metro. O arquivo sai em `build-apk/NexoChat.apk`, com SHA-256 impresso ao final. Para um build de desenvolvimento (que exige `pnpm start` rodando), use `pnpm build:apk:debug`.

Também é possível informar a URL em `mobile/.env` (`EXPO_PUBLIC_API_URL`) e rodar apenas `pnpm build:apk`.

## Atualizações automáticas pelo GitHub

O app usa `expo-updates` quando é compilado com um projeto EAS configurado. Ao abrir, ele verifica a versão JavaScript publicada pelo workflow `.github/workflows/mobile-ota.yml`, baixa a atualização e reinicia o app automaticamente. O workflow roda após commits em `main` ou `fix/android-app` e publica a atualização na branch EAS `production`.

Para ativar o fluxo uma única vez, crie um projeto no Expo/EAS e adicione os secrets `EXPO_TOKEN` e `EXPO_PROJECT_ID` no repositório GitHub. O APK que será distribuído precisa ser compilado depois com `EXPO_PUBLIC_EAS_PROJECT_ID` igual ao ID do projeto, por exemplo: `EXPO_PUBLIC_EAS_PROJECT_ID=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx pnpm build:apk --configure-on-device`. Depois disso, alterações JavaScript, telas e regras do app serão distribuídas pelos commits sem gerar outro APK.

Alterações nativas — permissões Android, módulos Expo, versão do React Native, ícone, splash ou configurações do manifesto — continuam exigindo um novo APK. O workflow valida o TypeScript antes de publicar e não publica se o projeto estiver sem os secrets EAS.

### Pré-requisitos

- Node.js 20 ou superior e pnpm 10.18 (via Corepack).
- JDK 17 ou superior.
- Android SDK com pelo menos uma plataforma instalada, `ANDROID_HOME` configurado e licenças aceitas.
- Conexão de internet na primeira compilação (Gradle e dependências são baixados).

A primeira compilação demora bastante; as seguintes reaproveitam o cache do Gradle.

### Compilar em Linux ARM64

O plugin do React Native só reconhece Linux x86_64 ao montar o caminho do compilador Hermes. Em máquinas ARM64 (servidores ARM, containers `aarch64`), o script detecta a arquitetura e troca `hermesc/%OS-BIN%/hermesc` por `hermesc/linux64-bin/hermesc` no `android/app/build.gradle` logo após o prebuild. O binário x86_64 do pacote `hermes-compiler` precisa conseguir rodar por emulação (por exemplo, `qemu-user` ou FEX registrado no `binfmt_misc`); sem isso, a etapa de gerar o bundle falha com erro de formato executável.

### Assinatura

O template do Expo assina o release com a chave de debug. Isso serve para testes e distribuição interna por `adb install` ou link direto, mas **não** para publicar na Play Store. Para isso, crie um keystore próprio e configure `signingConfigs` em `android/app/build.gradle` (ou use EAS Build).

## Primeira abertura e troca de servidor

O endereço da API termina em `/api/trpc` e fica salvo no `expo-secure-store` do aparelho:

- se o APK foi gerado com `EXPO_PUBLIC_API_URL`, o app já abre conectado;
- se foi gerado com `--configure-on-device`, mostra a tela "Conectar ao servidor" na primeira abertura;
- a tela de login tem o atalho **Servidor: dominio.com** para conferir ou trocar o endereço (trocar encerra a sessão atual).

A validação rejeita endereço sem `/api/trpc`, placeholder `example.com` e HTTP em builds de produção fora de localhost. O plugin `expo-build-properties` libera tráfego HTTP apenas quando a URL configurada no build é `http://`, para testes em rede local.

## Autenticação e sessão

- `auth.requestOtp` solicita um código de 6 dígitos por SMS; `auth.verifyOtp` confirma o número e cria a conta automaticamente no primeiro acesso.
- O nome exibido é opcional no primeiro acesso e pode ser definido depois no perfil. Não há cadastro separado, e-mail ou senha nesta versão.
- O token fica no `expo-secure-store` e segue no header `x-nexo-token`.
- Respostas `UNAUTHORIZED` em qualquer chamada limpam o token e voltam ao login automaticamente.
- Erros de rede são traduzidos para "Sem conexão com o servidor…" em vez de "Failed to fetch".

## Sincronização

O backend não expõe WebSocket; o app usa polling com `useFocusEffect`:

- conversas: 5 s;
- conversa aberta: 4 s;
- o polling pausa quando a tela perde foco ou o app vai para segundo plano, e atualiza ao voltar.

## Estrutura

```
src/app/_layout.tsx       sessão, guarda de rotas e configuração de servidor
src/app/login.tsx         telefone, solicitação e verificação do OTP
src/app/register.tsx      redirecionamento para o login (cadastro automático)
src/app/conversations.tsx lista, busca e abertura de conversas
src/app/chat/[id].tsx     mensagens, envio otimista e histórico paginado
src/app/settings.tsx      troca de servidor
src/components/ui.tsx     componentes base (safe area, campos, botões)
src/lib/contract.ts       contrato tipado do tRPC (espelha server/routers.ts)
src/lib/api.ts            cliente tRPC, token e normalização de erros
src/lib/config.ts         validação da URL da API
src/lib/use-polling.ts    polling consciente de foco e segundo plano
```

### Contrato de tipos

`src/lib/contract.ts` declara as procedures usadas pelo app com `@trpc/server` e Zod, mas é importado apenas como tipo: o Metro remove o arquivo do bundle (por isso `@trpc/server` e `zod` estão em `devDependencies`). Ao criar ou alterar uma procedure em `server/routers.ts` que o app consome, atualize o contrato — `pnpm check` acusa inconsistências internas, mas a comparação com o servidor é manual.

## Desenvolvimento

```bash
pnpm start            # Expo + Metro
pnpm android          # compila e instala em um dispositivo/emulador
pnpm check            # tsc --noEmit
pnpm bundle:android   # gera o bundle JS sem APK (valida o Metro)
pnpm doctor           # checagem de dependências do Expo
```

`EXPO_PUBLIC_API_URL` é pública e vai para o bundle: não coloque senhas nem chaves nela.
