import { afterEach, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import {
  chatFolders,
  conversationMembers,
  conversationTopics,
  conversations,
  folderConversations,
  messages,
  users,
} from "../../drizzle/schema";
import { getDb } from "../db";
import {
  createFolder,
  deleteFolder,
  listFolders,
  moveConversationToFolder,
  renameFolder,
} from "./folders";
import {
  assertTopicInConversation,
  createTopic,
  listTopics,
} from "./topics";
import { getMessages, sendMessage } from "./service";

/**
 * Runs only against a disposable database:
 *   NEXO_DB_INTEGRATION=1 DATABASE_URL=mysql://... pnpm test folders.integration
 * It creates its own users/conversations and removes them afterwards.
 */
const runIntegration = process.env.NEXO_DB_INTEGRATION === "1";
const created = {
  userIds: [] as number[],
  conversationIds: [] as number[],
  folderIds: [] as number[],
};

async function newUser(label: string) {
  const d = await getDb();
  if (!d) throw new Error("Database unavailable");
  const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const [row] = await d.insert(users).values({
    openId: `test-folder-${label}-${nonce}`,
    username: `fold-${label}-${nonce}`.slice(0, 32),
    name: `Pessoa ${label}`,
  });
  const id = Number(row.insertId);
  created.userIds.push(id);
  return id;
}

async function newGroup(ownerId: number, memberIds: number[] = []) {
  const d = await getDb();
  if (!d) throw new Error("Database unavailable");
  const [row] = await d
    .insert(conversations)
    .values({ kind: "group", ownerId, title: "Grupo de teste" });
  const id = Number(row.insertId);
  created.conversationIds.push(id);
  await d.insert(conversationMembers).values([
    { conversationId: id, userId: ownerId, role: "owner" },
    ...memberIds.map(userId => ({ conversationId: id, userId, role: "member" as const })),
  ]);
  return id;
}

describe.skipIf(!runIntegration)("folders and topics integration (isolated DB only)", () => {
  afterEach(async () => {
    const d = await getDb();
    if (!d) return;
    if (created.userIds.length) {
      await d.delete(folderConversations).where(inArray(folderConversations.userId, created.userIds));
      await d.delete(chatFolders).where(inArray(chatFolders.userId, created.userIds));
    }
    if (created.conversationIds.length) {
      await d.delete(messages).where(inArray(messages.conversationId, created.conversationIds));
      await d.delete(conversationTopics).where(inArray(conversationTopics.conversationId, created.conversationIds));
      await d.delete(conversationMembers).where(inArray(conversationMembers.conversationId, created.conversationIds));
      await d.delete(conversations).where(inArray(conversations.id, created.conversationIds));
    }
    if (created.userIds.length) await d.delete(users).where(inArray(users.id, created.userIds));
    created.userIds = [];
    created.conversationIds = [];
    created.folderIds = [];
  });

  it("keeps one folder per conversation and never leaks between people", async () => {
    const d = await getDb();
    if (!d) throw new Error("Database unavailable");
    const alice = await newUser("a");
    const bob = await newUser("b");
    const group = await newGroup(alice, [bob]);

    const work = await createFolder(alice, "  Trabalho  ");
    created.folderIds.push(work.id);
    const fun = await createFolder(alice, "Diversão");
    created.folderIds.push(fun.id);
    expect(work.name).toBe("Trabalho");
    // MySQL's default collation compares names case-insensitively, so the
    // person cannot end up with "Trabalho" and "trabalho" side by side.
    await expect(createFolder(alice, "trabalho")).rejects.toThrow(
      "Já existe uma pasta com esse nome"
    );

    await moveConversationToFolder(alice, group, work.id);
    await moveConversationToFolder(alice, group, fun.id);

    const rows = await d
      .select()
      .from(folderConversations)
      .where(eq(folderConversations.userId, alice));
    expect(rows).toHaveLength(1);
    expect(rows[0].folderId).toBe(fun.id);

    const aliceFolders = await listFolders(alice);
    expect(aliceFolders.find(f => f.id === fun.id)?.conversationIds).toEqual([group]);
    expect(aliceFolders.find(f => f.id === work.id)?.conversationIds).toEqual([]);

    // Bob does not see Alice's folders and has none of his own.
    expect(await listFolders(bob)).toEqual([]);

    await moveConversationToFolder(alice, group, null);
    expect(await listFolders(alice)).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: fun.id, conversationIds: [] })])
    );
  });

  it("drops conversations that the person no longer belongs to", async () => {
    const d = await getDb();
    if (!d) throw new Error("Database unavailable");
    const alice = await newUser("c");
    const group = await newGroup(alice);
    const folder = await createFolder(alice, "Antigas");
    created.folderIds.push(folder.id);
    await moveConversationToFolder(alice, group, folder.id);
    expect((await listFolders(alice))[0].conversationIds).toEqual([group]);

    await d
      .delete(conversationMembers)
      .where(eq(conversationMembers.conversationId, group));
    expect((await listFolders(alice))[0].conversationIds).toEqual([]);
    await expect(moveConversationToFolder(alice, group, folder.id)).rejects.toThrow(
      "Você não participa desta conversa"
    );
  });

  it("renames and deletes folders, removing their mappings", async () => {
    const d = await getDb();
    if (!d) throw new Error("Database unavailable");
    const alice = await newUser("d");
    const group = await newGroup(alice);
    const folder = await createFolder(alice, "Projetos");
    await moveConversationToFolder(alice, group, folder.id);

    await renameFolder(alice, folder.id, "Projetos 2026");
    expect((await listFolders(alice))[0].name).toBe("Projetos 2026");

    await deleteFolder(alice, folder.id);
    expect(await listFolders(alice)).toEqual([]);
    const leftovers = await d
      .select()
      .from(folderConversations)
      .where(eq(folderConversations.folderId, folder.id));
    expect(leftovers).toEqual([]);
  });

  it("only lets owners/admins open topics in groups and filters Geral correctly", async () => {
    const alice = await newUser("e");
    const bob = await newUser("f");
    const group = await newGroup(alice, [bob]);
    const direct = await (async () => {
      const d = await getDb();
      if (!d) throw new Error("Database unavailable");
      const [row] = await d
        .insert(conversations)
        .values({ kind: "direct", ownerId: alice, directKey: `${alice}:${bob}` });
      const id = Number(row.insertId);
      created.conversationIds.push(id);
      await d.insert(conversationMembers).values([
        { conversationId: id, userId: alice, role: "member" },
        { conversationId: id, userId: bob, role: "member" },
      ]);
      return id;
    })();

    const launch = await createTopic(group, alice, "  Lançamento  ");
    expect(launch.name).toBe("Lançamento");
    await expect(createTopic(group, bob, "Sem permissão")).rejects.toThrow(
      "Só administradores criam tópicos"
    );
    await expect(createTopic(group, alice, "Lançamento")).rejects.toThrow(
      "Já existe um tópico com esse nome"
    );
    await expect(createTopic(direct, alice, "Direto")).rejects.toThrow(
      "Tópicos existem apenas em grupos"
    );
    expect(await listTopics(direct, alice)).toEqual([]);
    await expect(listTopics(group, 999_999)).rejects.toThrow(
      "Você não participa desta conversa"
    );

    const other = await newGroup(alice);
    await expect(assertTopicInConversation(other, launch.id)).rejects.toThrow(
      "Tópico não encontrado neste grupo"
    );

    await sendMessage(alice, { conversationId: group, body: "no geral" });
    await sendMessage(alice, {
      conversationId: group,
      body: "no tópico",
      topicId: launch.id,
    });
    await sendMessage(bob, { conversationId: direct, body: "direto" });
    await expect(
      sendMessage(bob, { conversationId: direct, body: "x", topicId: launch.id })
    ).rejects.toThrow("Tópicos existem apenas em grupos");

    const general = await getMessages(group, bob, { topicId: null });
    expect(general.messages.map(message => message.body)).toEqual(["no geral"]);
    const topicView = await getMessages(group, bob, { topicId: launch.id });
    expect(topicView.messages.map(message => message.body)).toEqual(["no tópico"]);
    expect(topicView.messages[0].topicId).toBe(launch.id);
    const everything = await getMessages(group, bob, {});
    expect(everything.messages).toHaveLength(2);
  });
});
