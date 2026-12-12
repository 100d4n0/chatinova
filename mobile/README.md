# NexoChat Mobile (primeira etapa)

Cliente Android nativo em Expo + React Native + TypeScript + Expo Router. A interface usa exclusivamente componentes React Native; não há WebView. Esta etapa cobre cadastro/login, lista de conversas, leitura e envio de texto. Chamadas nativas, grupos avançados, administração, notificações, criptografia e anexos não fazem parte deste MVP e ficam para etapas futuras.

## Requisitos e execução

Use Node.js compatível com a versão Expo e pnpm. Na pasta do monorepo:

```sh
cp mobile/.env.example mobile/.env
# Edite EXPO_PUBLIC_API_URL para apontar ao backend alcançável pelo dispositivo.
pnpm --dir mobile install
pnpm --dir mobile start
```

Para abrir no Android, execute `pnpm --dir mobile android` ou abra o projeto pelo Expo Go/dev client, conforme o SDK instalado. A URL deve incluir o endpoint tRPC completo (`/api/trpc`) e ser acessível pelo telefone/emulador. Não existe endpoint de ambiente local embutido no código; `.env.example` é apenas placeholder. Não coloque credenciais ou segredos em variáveis `EXPO_PUBLIC_*`.

Validação de tipos: `pnpm --dir mobile check`. Exportação do bundle JavaScript Android (não gera APK/AAB): `pnpm --dir mobile exec expo export --platform android`.

## Autenticação e sincronização

Login usa `auth.login` e cadastro `auth.register`; a sessão token fica em `expo-secure-store` e segue como header `x-nexo-token` no tRPC (e em uploads futuros). O código de recuperação fornecido no cadastro aparece somente no alerta de confirmação e não é persistido. Conversas atualizam aproximadamente a cada 5 s; mensagens a cada 2 s, pois o backend atual não fornece WebSocket. Esta implementação não envia anexos.

A API é configurada por `EXPO_PUBLIC_API_URL`. Os tipos do router foram mantidos manuais/minimais no app para evitar importar dependências Node/Drizzle do servidor no bundle nativo.
