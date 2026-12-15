# NexoChat Mobile

Aplicativo Expo/React Native com autenticação por telefone/SMS, sessões armazenadas no `expo-secure-store` e interface nativa e Web. O app oferece conversas, contatos, grupos/canais, pastas, tópicos, stories, áudio, localização e ferramentas de segurança. Recursos avançados são ligados às procedures já expostas pelo backend tRPC; anexos de conversa usam presign e POST multipart, com validação de MIME e limite de 25 MB no cliente e no servidor.

## Configuração

Use Node e pnpm (`pnpm@10.18.0`). Na pasta `mobile/`, instale as dependências com `pnpm install`. Se a URL não for embutida no build, o app solicita o servidor no primeiro uso. Informe a URL completa terminada em `/api/trpc`, por exemplo `https://chat.seudominio.com/api/trpc`; o valor é guardado localmente no aparelho. Também é possível configurar `EXPO_PUBLIC_API_URL` antes do build. `EXPO_PUBLIC_WEB_UI_URL` é opcional e, quando vazia, a tela Web usa a origem do servidor configurado.

As URLs são configurações públicas incorporadas ao bundle: não coloque senhas, tokens ou segredos nelas. Builds de produção exigem HTTPS para hosts públicos; HTTP é aceito somente em desenvolvimento ou hosts locais/privados. O servidor e os endpoints usados precisam corresponder à versão da API implantada.

## Desenvolvimento e validação

```sh
cd mobile
pnpm install
pnpm start
pnpm check
pnpm test
pnpm export:android
```

`pnpm check` executa TypeScript. `pnpm export:android`/`pnpm bundle:android` geram o bundle JavaScript Android para validar a exportação do Expo, não um APK. `pnpm android` requer Android SDK e dispositivo/emulador.

## APK

O script `scripts/build-android-apk.sh` pode gerar APK no computador com JDK e Android SDK configurados (`ANDROID_HOME` ou `ANDROID_SDK_ROOT`):

```sh
./scripts/build-android-apk.sh
./scripts/build-android-apk.sh --debug
```

O APK de release fica em `build-apk/NexoChat.apk`; o de debug em `build-apk/NexoChat-debug.apk`. O primeiro build pode baixar ferramentas e dependências do Gradle. O APK de release desse script usa assinatura de debug e serve para testes/distribuição interna, não para publicação na Play Store. O script pode executar `expo prebuild --clean` e recriar `android/`, portanto alterações nativas manuais devem ser preservadas antes de executá-lo.

A configuração dinâmica `app.config.ts` é a fonte dos valores Android por ambiente: não a substitua por um `app.json` estático, pois isso eliminaria a decisão de tráfego HTTP baseada na URL do build. Permissões nativas adicionais dependem da configuração Expo e da versão do Android.

## Implementação e segurança

O token tRPC é enviado no header `x-nexo-token` e persistido apenas no SecureStore. O cliente recria o link quando a URL salva muda e limpa a sessão quando a API informa autenticação inválida. O login é por OTP; o cadastro da conta ocorre no servidor após a confirmação do telefone.

Uploads de mídia usam o procedimento `files.presign` e os campos multipart retornados pelo servidor; não troque isso por um endpoint de upload improvisado ou incompatível. O app limita imagens e áudio a 25 MB, enquanto a API verifica tamanho, MIME, membership e limites de requisição. A WebView aceita apenas HTTPS e navegação no mesmo origin configurado, e sincroniza alterações de sessão entre a interface Web e o SecureStore.

O contrato tipado principal fica em `src/lib/contract.ts`; os recursos adicionais da branch usam os procedimentos correspondentes via cliente tRPC centralizado em `src/lib/api.ts`. Mantenha os nomes e payloads alinhados a `server/routers.ts` e ao roteador de autenticação.
