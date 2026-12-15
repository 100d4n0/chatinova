# Arquitetura — Nexo Chat

## Visão geral

Nexo Chat é um mensageiro para empresas de SaaS: conversas diretas, grupos e canais de transmissão, com painel administrativo. O produto inclui uma aplicação web responsiva (mobile-first), instalável como PWA, e um cliente Android nativo separado. O mesmo código web atende desktop em duas/três colunas e celular em uma coluna com navegação por telas.

Stack do template `web-db-user`:

- **Frontend**: React 19 + Vite + Tailwind CSS 4, componentes Radix/shadcn em `client/src/components/ui`, roteamento com `wouter`, estado de servidor com React Query via tRPC.
- **Backend**: Express + tRPC v11 (`server/routers.ts`), contexto por requisição com sessão de aplicação.
- **Banco**: MySQL gerenciado + Drizzle ORM (`drizzle/schema.ts`, consultas em `server/db.ts` e módulos `server/chat/*`).
- **Arquivos**: MinIO auto-hospedado, compatível com S3, integrado pelo AWS SDK v3 e URLs assinadas. O serviço usa volume Docker persistente e não publica sua porta na Internet; o Caddy encaminha o bucket em path-style no domínio do chat. Anexos ficam em `private/chat/...`; Stories em `private/stories/...`, com leitura restrita ao autor ou a contatos diretos. No deployment normal, uploads/downloads usam S3/MinIO e Caddy; somente `NODE_ENV=development` usa `/tmp` e rotas autenticadas no backend para contornar a ausência desse proxy no Preview. O storage local do Preview é efêmero e não é caminho de produção. Só `public/avatars/...` permite leitura anônima. Uploads/downloads não dependem de serviços externos.
- **IA**: `invokeLLM` da plataforma (`server/_core/llm.ts`) para resumo de conversas e sugestões de resposta.
- **PWA**: manifest da plataforma (`platform_default`) + service worker próprio para shell offline e cache leve.
- **Android nativo**: app independente em `mobile/`, com Expo/React Native, TypeScript e Expo Router. Usa `expo-secure-store` para o token de sessão e o endereço do servidor (configurável no aparelho ou embutido no build via `EXPO_PUBLIC_API_URL`) e chama o backend existente em `/api/trpc` com `x-nexo-token`; polling consciente de foco e segundo plano atualiza conversas e mensagens. A interface usa componentes nativos, sem WebView; cobre login, cadastro, recuperação por código, lista de conversas, busca por username/telefone e mensagens de texto com histórico paginado. O contrato tipado fica em `mobile/src/lib/contract.ts` e é importado apenas como tipo. Chamadas nativas e anexos ainda precisam de integração específica.

## Tempo real

A plataforma roda um único processo Node e o proxy do Preview suporta SSE, mas o caminho mais confiável neste ambiente é **polling adaptativo** com React Query:

- lista de conversas: 4 s;
- mensagens da conversa aberta: 2 s (pausado quando a aba está oculta);
- indicador "digitando": mutação leve gravada em memória no servidor (`server/chat/presence.ts`) e consultada no mesmo ciclo;
- chamadas 1:1 usam WebRTC ponto a ponto, com sinalização persistida em tabelas `calls`/`call_signals` e consultada por polling autenticado; STUN configurado por padrão, com TURN opcional/recomendado para redes restritivas;
- chamadas em grupo usam LiveKit auto-hospedado como SFU; backend autentica associação ao grupo e emite JWT de 5 minutos com identidade e nome de sala opacos. `LIVEKIT_API_SECRET` nunca chega ao navegador. `group_call_sessions` guarda apenas o estado corrente/último da sala por grupo; participantes e mídia são fonte de verdade no LiveKit;
- presença online: `users.lastSeenAt` atualizado no máximo a cada 30 s por usuário; "online" = visto nos últimos 70 s.
- Android nativo: a lista atualiza a cada 5 s e a conversa aberta a cada 4 s, sem sobreposição de consultas e com polling limitado às telas em foco; a conversa só envia `markRead` quando há mensagem mais nova. Ainda não há transporte WebSocket no backend.

Isso entrega a sensação de tempo real sem depender de WebSocket, que o proxy do Preview não garante.

## Autenticação

O cadastro e o login são feitos somente por telefone: a pessoa informa o número em formato E.164 e confirma um código SMS de uso único. O fluxo não pede e-mail nem senha. Durante a confirmação, pode informar um nome de exibição; se deixar em branco, o telefone verificado é exibido até a escolha de um nome. O perfil web solicita o nome novamente quando o telefone ainda é o fallback, e a migration `0007_phone_display_name.sql` corrige nomes aleatórios ou ausentes antigos sem alterar nomes escolhidos.

- OTP: código aleatório de seis dígitos, válido por cinco minutos; o banco armazena HMAC-SHA-256, não o código em texto puro. Há limite de cinco tentativas de verificação e consumo atômico de uso único.
- Nome: o username aleatório permanece como identificador técnico; o nome público é o nome escolhido ou, enquanto isso, o telefone da conta verificada.
- SMS: `server/auth/sms-gateway.ts` envia ao gateway próprio por HTTPS, com `X-API-Key`; o gateway pode aceitar a mensagem na fila antes de o Android/SIM efetivamente enviá-la. A chave e `OTP_CODE_SECRET` são segredos apenas do servidor.
- Sessão: token aleatório de 32 bytes; o banco guarda apenas o SHA-256. Cookie `nexo_session` (`HttpOnly`, `SameSite=None`, `Secure`, 30 dias) — necessário porque o Preview é HTTPS cross-site.
- Rate limit de autenticação: oito tentativas por 10 minutos para cada combinação de telefone e IP; usa Redis quando configurado e memória do processo como fallback.
- Papéis: `user` e `admin`; a primeira conta criada recebe `admin` sob lock no banco e o papel permite acesso a `/admin`.
- Compatibilidade: campos legados de e-mail e senha continuam no schema como opcionais para preservar dados antigos, mas não participam do fluxo atual de autenticação.

## Modelo de dados

| Tabela | Papel |
| --- | --- |
| `users` | conta, perfil, telefone verificado e papel; colunas legadas de e-mail/senha são opcionais |
| `sessions` | sessões ativas (hash do token, expiração) |
| `conversations` | `direct`, `group` ou `channel`; título, descrição, avatar, dono, `inviteCode`, `directKey` único para deduplicar 1:1 |
| `conversation_members` | vínculo usuário↔conversa, papel (`owner`/`admin`/`member`), último lido, arquivada, silenciada |
| `messages` | texto ou anexo (imagem/vídeo/arquivo/áudio), resposta citada, encaminhamento, fixação, edição/exclusão |
| `reactions` | emoji por usuário e mensagem (único por combinação) |
| `notifications` | alertas in-app de menções, novas mensagens e publicações em canais |
| `calls`, `call_signals` | sessão e eventos de sinalização de chamadas WebRTC 1:1 |
| `group_call_sessions` | estado corrente/último da chamada LiveKit por grupo; sala e identidade são opacas, tokens não são persistidos |

Regras principais:

- Conversa direta é criada por `POST chat.startDirect` e deduplicada por `directKey` (ids ordenados).
- Em grupos: dono e admins podem renomear, adicionar/remover membros e promover admins.
- Em canais: só `owner`/`admin` publicam; inscrição é aberta via código de convite.
- Não-membro não lê mensagens, não baixa anexos e não recebe URLs assinadas.
- Mensagens excluídas ficam com `deletedAt` e corpo vazio (soft delete).

## Estrutura de código

```
drizzle/schema.ts            esquema Drizzle em TypeScript (fonte única)
db/*.sql + db/meta/          migrations SQL, snapshots e journal versionados (sem dados de clientes)
server/db.ts                 pool + usuários
server/auth/*.ts             OTP, gateway SMS, sessão, cookie e rate limit
server/chat/*.ts             conversas, mensagens, presença, permissões, arquivos
server/chat/group-calls.ts   autorização, estado da sala e tokens temporários LiveKit
server/auth/router.ts        procedimentos tRPC de autenticação, perfil e avatar
server/routers.ts            composição tRPC: auth, chat, files, assistant e admin
server/_core/index.ts        Express, health, rotas autenticadas de arquivos/Stories, estáticos
client/src/pages/Login.tsx   login/cadastro por telefone e código SMS
client/src/pages/Chat.tsx    app principal (lista + conversa + detalhes)
client/src/pages/Admin.tsx   painel da empresa
client/src/components/chat/* bolhas, compositor, mídia, painéis e gerenciador de chamadas
client/public/sw.js          service worker
mobile/src/app/*             login/cadastro, conversas e chat Android nativo
mobile/src/lib/api.ts        cliente tRPC nativo e token de sessão seguro
```

## Design — "Orbital"

Direção confirmada no blueprint: azul-marinho profundo, painéis translúcidos e ciano frio marcando estados ativos; fonte Sora.

- **Movimento estético**: interfaces de sala de controle — vidro escuro, luz ciano, hierarquia por profundidade, não por molduras.
- **Princípios**: (1) a conversa é o centro de gravidade; (2) cromo mínimo, contraste alto; (3) estados ativos sempre em ciano, nunca em vermelho; (4) densidade confortável no desktop, toque generoso no celular.
- **Filosofia de cor**: `#0B1B33` como espaço profundo (fundo), `#0E223F`/vidro `rgba(255,255,255,.04)` como camadas, `#4CC9F0` como sinal (presença, envio, seleção), texto `#E8F1FA`, secundário `#8FA3BC`. Âmbar `#F4B860` só para alertas administrativos.
- **Layout**: três colunas no desktop (trilho de 72 px, lista 340 px, conversa flexível, detalhes 300 px opcionais); no celular, uma coluna com troca de tela e barra inferior de 4 destinos. Órbitas concêntricas como motivo no login e nos estados vazios.
- **Elementos assinatura**: anel orbital com núcleo ciano (logo/avatar online), bolhas com borda superior luminosa para mensagens próprias, "constelação" de membros no cabeçalho.
- **Interação**: tudo responde em 120–180 ms; ações destrutivas pedem confirmação; feedback por toast discreto no canto inferior.
- **Animação**: entrada de mensagens com `translateY(6px) + opacity` em 180 ms; painéis deslizam 220 ms com `cubic-bezier(.22,.61,.36,1)`; pulsação lenta (2,4 s) apenas no anel "online".
- **Tipografia**: Sora 400/500/600 para interface; IBM Plex Mono 400/500 para horários, contadores e métricas; escala 12/13/15/18/24/32 com `tracking-tight` nos títulos.
- **Essência**: "O canal direto entre a sua empresa e quem usa o seu SaaS" — precisa, calma, confiável.
- **Voz**: direta e cordial, sem jargão. Exemplos: "Nenhuma conversa por aqui ainda. Comece com um colega." / "Mensagem fixada no topo para o time inteiro."
- **Marca**: "Nexo" em Sora 600 com o "x" formado por duas órbitas cruzadas; símbolo = bolha de conversa dentro de um anel aberto.
- **Cor assinatura**: ciano orbital `#4CC9F0`.
