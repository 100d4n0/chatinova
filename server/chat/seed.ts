import { and, eq, inArray, like, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import {
  conversationMembers,
  conversations,
  messages,
  users,
} from "../../drizzle/schema";
import { getDb } from "../db";

type DemoPerson = {
  username: string;
  name: string;
  bio: string;
  role: "user" | "admin";
};

const PEOPLE: DemoPerson[] = [
  {
    username: "marina.prado",
    name: "Marina Prado",
    bio: "Sucesso do cliente",
    role: "admin",
  },
  {
    username: "rafael.lima",
    name: "Rafael Lima",
    bio: "Suporte nível 1",
    role: "user",
  },
  {
    username: "bianca.souza",
    name: "Bianca Souza",
    bio: "Produto",
    role: "user",
  },
  {
    username: "otavio.reis",
    name: "Otávio Reis",
    bio: "Engenharia",
    role: "user",
  },
];

function hoursAgo(hours: number): Date {
  return new Date(Date.now() - hours * 60 * 60 * 1000);
}

/**
 * Creates a small, realistic team around the requesting admin so the messenger
 * is not empty on first login. Demo users are fixtures and cannot sign in.
 */
export async function seedDemoData(
  adminId: number
): Promise<{ created: boolean }> {
  const d = await getDb();
  if (!d) throw new Error("Banco de dados indisponível");

  const existing = await d
    .select({ id: users.id })
    .from(users)
    .where(like(users.username, "demo.%"))
    .limit(1);
  if (existing[0]) return { created: false };

  const insertedPeople = await d
    .insert(users)
    .values(
      PEOPLE.map((person, index) => ({
        openId: `demo_${person.username}`,
        username: `demo.${person.username}`,
        name: person.name,
        bio: person.bio,
        role: person.role,
        lastSeenAt: hoursAgo(index === 1 ? 0.1 : index * 3),
      }))
    )
    .$returningId();

  const ids = insertedPeople.map(row => row.id);
  const marina = ids[0];
  const rafael = ids[1];
  const bianca = ids[2];
  const otavio = ids[3];

  const groupId = await createDemoConversation(
    "group",
    "Time de suporte",
    "Plantão do time e escalonamentos",
    adminId,
    [marina, rafael, bianca]
  );
  const productId = await createDemoConversation(
    "group",
    "Produto x Engenharia",
    "Bugs, releases e prioridades",
    adminId,
    [bianca, otavio]
  );
  const channelId = await createDemoConversation(
    "channel",
    "Novidades do produto",
    "Comunicados oficiais da empresa",
    adminId,
    [marina, rafael, bianca, otavio]
  );
  const marinaDirect = await createDemoConversation(
    "direct",
    null,
    null,
    adminId,
    [marina]
  );
  const otavioDirect = await createDemoConversation(
    "direct",
    null,
    null,
    adminId,
    [otavio]
  );

  const script: Array<{
    conversationId: number;
    senderId: number | null;
    body: string;
    at: Date;
    kind?: "text" | "system";
    pinned?: boolean;
  }> = [
    {
      conversationId: groupId,
      senderId: null,
      body: "Grupo criado. Convide o time para começar a conversa.",
      at: hoursAgo(30),
      kind: "system",
    },
    {
      conversationId: groupId,
      senderId: marina,
      body: "Bom dia! O volume de tickets caiu 18% depois do novo fluxo de onboarding.",
      at: hoursAgo(27),
    },
    {
      conversationId: groupId,
      senderId: rafael,
      body: "Ótimo. Ainda temos três clientes esperando retorno sobre o relatório de uso.",
      at: hoursAgo(26),
    },
    {
      conversationId: groupId,
      senderId: marina,
      body: "Prioridade hoje: responder esses três antes das 15h.",
      at: hoursAgo(25),
      pinned: true,
    },
    {
      conversationId: groupId,
      senderId: adminId,
      body: "Combinado. Vou puxar os relatórios e responder junto com o Rafael.",
      at: hoursAgo(24),
    },
    {
      conversationId: groupId,
      senderId: rafael,
      body: "Feito nos dois primeiros. Falta o cliente Solaris, que pediu um recorte por plano.",
      at: hoursAgo(3),
    },

    {
      conversationId: productId,
      senderId: null,
      body: "Grupo criado. Convide o time para começar a conversa.",
      at: hoursAgo(40),
      kind: "system",
    },
    {
      conversationId: productId,
      senderId: bianca,
      body: "Subimos o ajuste de performance na listagem de conversas. O tempo de abertura caiu para 180 ms.",
      at: hoursAgo(36),
    },
    {
      conversationId: productId,
      senderId: otavio,
      body: "Vi no gráfico. O próximo passo é o upload de anexos em segundo plano.",
      at: hoursAgo(33),
    },
    {
      conversationId: productId,
      senderId: bianca,
      body: "Entra na próxima sprint. Por enquanto, o limite segue em 25 MB por arquivo.",
      at: hoursAgo(31),
    },

    {
      conversationId: channelId,
      senderId: null,
      body: "Canal criado. Só administradores publicam aqui.",
      at: hoursAgo(50),
      kind: "system",
    },
    {
      conversationId: channelId,
      senderId: adminId,
      body: "Release 2.4 disponível: canais de transmissão, mensagens fixadas e busca mais rápida.",
      at: hoursAgo(20),
      pinned: true,
    },
    {
      conversationId: channelId,
      senderId: marina,
      body: "Material de apoio para clientes já está na pasta compartilhada.",
      at: hoursAgo(19),
    },

    {
      conversationId: marinaDirect,
      senderId: marina,
      body: "Consegue revisar o resumo da conta da Solaris antes da reunião?",
      at: hoursAgo(5),
    },
    {
      conversationId: marinaDirect,
      senderId: adminId,
      body: "Consigo sim. Te mando até o fim da manhã.",
      at: hoursAgo(4),
    },
    {
      conversationId: marinaDirect,
      senderId: marina,
      body: "Perfeito, obrigada!",
      at: hoursAgo(1.2),
    },

    {
      conversationId: otavioDirect,
      senderId: otavio,
      body: "O log de erro do upload sumiu depois do deploy. Vou monitorar hoje.",
      at: hoursAgo(8),
    },
    {
      conversationId: otavioDirect,
      senderId: adminId,
      body: "Boa. Se voltar, me chama que abrimos um incidente.",
      at: hoursAgo(7),
    },
  ];

  await d.insert(messages).values(
    script.map(item => ({
      conversationId: item.conversationId,
      senderId: item.senderId,
      kind: item.kind ?? "text",
      body: item.body,
      pinnedAt: item.pinned ? item.at : null,
      createdAt: item.at,
    }))
  );

  for (const conversationId of [
    groupId,
    productId,
    channelId,
    marinaDirect,
    otavioDirect,
  ]) {
    const [row] = await d
      .select({ last: sql<Date>`max(${messages.createdAt})` })
      .from(messages)
      .where(eq(messages.conversationId, conversationId));
    if (row?.last) {
      await d
        .update(conversations)
        .set({ lastMessageAt: new Date(row.last) })
        .where(eq(conversations.id, conversationId));
    }
  }

  // Leave a couple of unread messages so the list shows counters.
  await d
    .update(conversationMembers)
    .set({ lastReadMessageId: 0 })
    .where(
      and(
        eq(conversationMembers.userId, adminId),
        inArray(conversationMembers.conversationId, [groupId, marinaDirect])
      )
    );

  return { created: true };
}

async function createDemoConversation(
  kind: "direct" | "group" | "channel",
  title: string | null,
  description: string | null,
  adminId: number,
  memberIds: number[]
): Promise<number> {
  const d = await getDb();
  if (!d) throw new Error("Banco de dados indisponível");
  const directKey =
    kind === "direct"
      ? [adminId, memberIds[0]].sort((a, b) => a - b).join(":")
      : null;
  const [inserted] = await d.insert(conversations).values({
    kind,
    title,
    description,
    ownerId: adminId,
    inviteCode: kind === "direct" ? null : randomBytes(5).toString("hex"),
    directKey,
  });
  const conversationId = Number(inserted.insertId);
  await d
    .insert(conversationMembers)
    .values([
      { conversationId, userId: adminId, role: "owner" as const },
      ...memberIds.map(userId => ({
        conversationId,
        userId,
        role: "member" as const,
      })),
    ]);
  return conversationId;
}
