import { eq } from "drizzle-orm";
import { users } from "../../drizzle/schema";
import { getDb } from "../db";
import { fail } from "../_core/errors";
import { getMessages, listConversations, type MessageView } from "./service";

const MESSAGE_PAGE_SIZE = 100;
const ATTACHMENT_KINDS = new Set(["image", "video", "file", "audio"]);

export function projectExportMessage(message: MessageView) {
  // Deleted and system messages are not exported: they may contain content or
  // identifiers that the account owner cannot otherwise inspect as chat data.
  if (message.deleted || message.kind === "system") return null;

  return {
    sentAt: message.createdAt,
    fromYou: message.mine,
    senderName: message.senderName,
    kind: message.kind,
    text: message.body,
    ...(ATTACHMENT_KINDS.has(message.kind) ? { attachmentOmitted: true } : {}),
    ...(message.poll
      ? {
          poll: {
            options: message.poll.options.map(option => ({
              label: option.label,
              voteCount: option.voteCount,
            })),
            totalVotes: message.poll.totalVotes,
            myChoice:
              message.poll.options.find(
                option => option.id === message.poll?.myOptionId
              )?.label ?? null,
            closedAt: message.poll.closedAt,
          },
        }
      : {}),
    edited: message.edited,
    pinned: message.pinned,
    expiresAt: message.expiresAt,
    reactions: message.reactions.map(reaction => ({
      emoji: reaction.emoji,
      count: reaction.count,
      mine: reaction.mine,
    })),
  };
}

export async function exportAccountData(userId: number) {
  const snapshotAt = new Date();
  const d = await getDb();
  if (!d) fail("Banco de dados indisponível", "INTERNAL_SERVER_ERROR");

  const [profile] = await d
    .select({
      name: users.name,
      username: users.username,
      phone: users.phone,
      email: users.email,
      bio: users.bio,
      hidePhoneFromNonContacts: users.hidePhoneFromNonContacts,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!profile) fail("Conta não encontrada", "NOT_FOUND");

  // listConversations returns only conversations where this account is a member.
  // Each message page rechecks that membership and applies the normal hidden and
  // expiration filters used by the chat UI.
  const visibleConversations = await listConversations(userId);
  const conversations = [];

  for (const conversation of visibleConversations) {
    const pages: MessageView[][] = [];
    let beforeId: number | undefined;

    while (true) {
      const page = await getMessages(conversation.id, userId, {
        beforeId,
        limit: MESSAGE_PAGE_SIZE,
        now: snapshotAt,
      });
      if (page.messages.length === 0) break;
      pages.unshift(page.messages);
      const nextBeforeId = page.messages[0].id;
      if (!page.hasMore || nextBeforeId === beforeId) break;
      beforeId = nextBeforeId;
    }

    conversations.push({
      type: conversation.kind,
      title: conversation.title,
      membershipRole: conversation.role,
      archived: conversation.archived,
      muted: conversation.muted,
      disappearingMessagesSeconds: conversation.disappearingTtlSeconds,
      messages: pages.flat().flatMap(message => {
        const projected = projectExportMessage(message);
        return projected ? [projected] : [];
      }),
    });
  }

  return {
    format: "chatinova-account-export",
    schemaVersion: 1,
    generatedAt: snapshotAt.toISOString(),
    purpose:
      "Exportação pontual dos dados acessíveis à pessoa solicitante; não é backup e não pode ser restaurada.",
    scope: {
      profile: [
        "name",
        "username",
        "phone",
        "email",
        "bio",
        "hidePhoneFromNonContacts",
        "createdAt",
      ],
      conversations:
        "Conversas atuais, inclusive arquivadas, e mensagens não ocultas pela pessoa, não expiradas, não apagadas e não classificadas como eventos de sistema.",
      attachments:
        "Conteúdos de anexos, chaves, URLs, nomes e metadados de arquivos são omitidos.",
      otherPeople:
        "Identificadores, telefones, e-mails, listas de votantes e dados de presença de outras pessoas são omitidos; votos e reações aparecem apenas em totais agregados.",
    },
    profile: {
      name: profile.name,
      username: profile.username,
      phone: profile.phone,
      email: profile.email,
      bio: profile.bio,
      hidePhoneFromNonContacts: profile.hidePhoneFromNonContacts,
      createdAt: new Date(profile.createdAt).toISOString(),
    },
    conversations,
  };
}
