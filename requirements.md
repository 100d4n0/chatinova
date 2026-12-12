# Requisitos — Nexo Chat

## Objetivo

Mensageiro para a empresa de SaaS: unir a simplicidade de uso do WhatsApp (conversa direta, bolhas, presença) com a organização do Telegram (grupos com papéis, canais de transmissão, fixação e reações). Uso interno do time e atendimento aos clientes.

## Contas e acesso

- Cadastro com nome, e-mail, nome de usuário e senha (mínimo 8 caracteres).
- Login com sessão persistente de 30 dias; logout encerra o token no servidor.
- Recuperação de acesso por e-mail + código de recuperação gerado no cadastro e exibido uma única vez.
- Perfil editável: nome de exibição, nome de usuário, foto, recado de status (bio).
- Alteração de senha exige a senha atual e encerra as outras sessões.
- Administradores da empresa acessam o painel em `/admin`.

## Conversas

- Lista com busca por título/nome, filtros (todas, não lidas, grupos, canais, arquivadas), contador de não lidas e prévia da última mensagem.
- Conversa direta 1:1 criada pela busca de pessoas; deduplicada.
- Chamadas de áudio e vídeo 1:1 disponíveis no cabeçalho das conversas diretas; solicitação recebida, atender, recusar e encerrar, com permissão de microfone/câmera do navegador. Chamadas em grupo não incluídas na primeira versão.
- Grupos: criar com nome/descrição, convidar por link de convite ou adicionando membros, papéis dono/admin/membro, renomear, remover membro, sair.
- Canais: só administradores publicam; qualquer pessoa entra pelo link/código de convite; leitores não enviam mensagens.
- Arquivar/desarquivar conversa, silenciar notificações da conversa.
- Status online/última visualização no cabeçalho e na lista.

## Mensagens

- Texto, emoji, imagem, vídeo, documento e áudio gravado no navegador (até 25 MB).
- Resposta citada, encaminhamento para outra conversa, reações com emoji, fixação (até 3 no topo).
- Editar e excluir mensagem própria (soft delete).
- Indicador "digitando", marcação de lido ao abrir a conversa, contagem de não lidas.
- Busca dentro da conversa aberta (cliente filtra as mensagens carregadas) e carregamento de mensagens anteriores.
- Assistente de atendimento: resumo da conversa e três sugestões de resposta geradas por IA.

## Painel administrativo

- Métricas: usuários totais, usuários ativos em 7 dias, mensagens em 7 dias, grupos, canais, não lidas do time.
- Série de mensagens por dia (7 dias) e top conversas por volume.
- Gestão de usuários: promover/rebaixar admin, ver e-mail e último acesso.
- Gestão de canais: listar, entrar/sair, publicar aviso rápido.
- Ação "carregar dados de demonstração" cria time de exemplo com conversas e mensagens.

## Não funcional

- Mobile-first, com três colunas no desktop e barra inferior no celular.
- PWA instalável com manifest e service worker (shell offline); chamadas requerem conexão HTTPS e conectividade WebRTC entre os pares.
- Anexos privados acessíveis apenas a membros da conversa.
- Interface em português do Brasil.
- Acessibilidade: foco visível, rótulos ARIA nos botões de ícone, contraste AA.
