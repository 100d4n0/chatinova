import { randomBytes } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { conversationMembers, groupInvites, groupJoinRequests, groupMemberPermissions, groupPermissionAudit, groupSettings, users } from "../../drizzle/schema";
import { getDb } from "../db";
import { getMembership, isAdminRole, type MemberRole } from "./permissions";

const db = async () => {
  const value = await getDb();
  if (!value) throw new Error("Banco de dados indisponível");
  return value;
};

async function requireAdmin(conversationId: number, userId: number) {
  const membership = await getMembership(conversationId, userId);
  if (!membership) throw new Error("Você não participa deste grupo");
  if (membership.conversation.kind !== "group") throw new Error("Esta operação só existe em grupos");
  if (!isAdminRole(membership.member.role)) throw new Error("Só o proprietário ou administrador pode fazer isso");
  return membership;
}

async function audit(conversationId: number, actorId: number, action: string, targetUserId?: number, details?: unknown) {
  const d = await db();
  await d.insert(groupPermissionAudit).values({ conversationId, actorId, targetUserId: targetUserId ?? null, action, detailsJson: details ? JSON.stringify(details) : null });
}

export async function getGroupPolicy(conversationId: number, userId: number) {
  const membership = await getMembership(conversationId, userId);
  if (!membership) throw new Error("Você não participa deste grupo");
  const d = await db();
  const [settings] = await d.select().from(groupSettings).where(eq(groupSettings.conversationId, conversationId)).limit(1);
  const [personal] = await d.select().from(groupMemberPermissions).where(and(eq(groupMemberPermissions.conversationId, conversationId), eq(groupMemberPermissions.userId, userId))).limit(1);
  return {
    settings: settings ?? { conversationId, approvalRequired: false, allowLinks: true, antiSpamEnabled: false, maxMessages: 20, windowSeconds: 60, mediaApprovalRequired: false },
    permissions: personal ?? { conversationId, userId, canSendMessages: membership.member.role !== "guest", canSendMedia: membership.member.role !== "guest", canSendLinks: membership.member.role !== "guest", canModerate: membership.member.role === "moderator" || isAdminRole(membership.member.role) },
    role: membership.member.role,
  };
}

export async function updateGroupPolicy(conversationId: number, userId: number, input: { approvalRequired?: boolean; allowLinks?: boolean; antiSpamEnabled?: boolean; maxMessages?: number; windowSeconds?: number; mediaApprovalRequired?: boolean }) {
  await requireAdmin(conversationId, userId);
  const d = await db();
  await d.insert(groupSettings).values({ conversationId, ...input, updatedBy: userId }).onDuplicateKeyUpdate({ set: { ...input, updatedBy: userId } });
  await audit(conversationId, userId, "group_policy_updated", undefined, input);
  const [settings] = await d.select().from(groupSettings).where(eq(groupSettings.conversationId, conversationId)).limit(1);
  return settings;
}

export async function setGroupMemberPermissions(conversationId: number, actorId: number, targetUserId: number, input: { role?: MemberRole; canSendMessages?: boolean; canSendMedia?: boolean; canSendLinks?: boolean; canModerate?: boolean }) {
  const actor = await requireAdmin(conversationId, actorId);
  if (targetUserId === actor.conversation.ownerId) throw new Error("As permissões do proprietário não podem ser reduzidas");
  const d = await db();
  if (input.role) {
    if (input.role === "owner") throw new Error("O proprietário não pode ser atribuído por esta operação");
    await d.update(conversationMembers).set({ role: input.role }).where(and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, targetUserId)));
  }
  const values = { conversationId, userId: targetUserId, canSendMessages: input.canSendMessages ?? true, canSendMedia: input.canSendMedia ?? true, canSendLinks: input.canSendLinks ?? true, canModerate: input.canModerate ?? input.role === "moderator", updatedBy: actorId };
  await d.insert(groupMemberPermissions).values(values).onDuplicateKeyUpdate({ set: { ...values, updatedBy: actorId } });
  await audit(conversationId, actorId, "member_permissions_updated", targetUserId, input);
  return { ok: true as const };
}

export async function createGroupInvite(conversationId: number, userId: number, input: { expiresInSeconds?: number; maxUses?: number }) {
  await requireAdmin(conversationId, userId);
  const d = await db();
  const code = randomBytes(24).toString("base64url");
  const expiresAt = input.expiresInSeconds ? new Date(Date.now() + input.expiresInSeconds * 1000) : null;
  const [created] = await d.insert(groupInvites).values({ conversationId, code, createdBy: userId, expiresAt, maxUses: input.maxUses ?? null });
  await audit(conversationId, userId, "invite_created", undefined, { inviteId: Number(created.insertId), expiresAt, maxUses: input.maxUses ?? null });
  return { id: Number(created.insertId), conversationId, code, expiresAt, maxUses: input.maxUses ?? null, uses: 0 };
}

export async function revokeGroupInvite(conversationId: number, userId: number, inviteId: number) {
  await requireAdmin(conversationId, userId);
  const d = await db();
  await d.update(groupInvites).set({ revokedAt: new Date() }).where(and(eq(groupInvites.id, inviteId), eq(groupInvites.conversationId, conversationId)));
  await audit(conversationId, userId, "invite_revoked", undefined, { inviteId });
  return { ok: true as const };
}

export async function joinWithGroupInvite(userId: number, code: string) {
  const d = await db();
  const [invite] = await d.select().from(groupInvites).where(eq(groupInvites.code, code.trim())).limit(1);
  if (!invite || invite.revokedAt || (invite.expiresAt && invite.expiresAt <= new Date()) || (invite.maxUses !== null && invite.uses >= invite.maxUses)) throw new Error("Convite expirado, revogado ou esgotado");
  const membership = await getMembership(invite.conversationId, userId);
  if (membership) return { conversationId: invite.conversationId, status: "already_member" as const };
  const [settings] = await d.select().from(groupSettings).where(eq(groupSettings.conversationId, invite.conversationId)).limit(1);
  if (settings?.approvalRequired) {
    const [existing] = await d.select().from(groupJoinRequests).where(and(eq(groupJoinRequests.conversationId, invite.conversationId), eq(groupJoinRequests.userId, userId), eq(groupJoinRequests.status, "pending"))).limit(1);
    if (!existing) await d.insert(groupJoinRequests).values({ conversationId: invite.conversationId, userId, inviteId: invite.id });
    return { conversationId: invite.conversationId, status: "pending" as const };
  }
  await d.insert(conversationMembers).values({ conversationId: invite.conversationId, userId, role: "member" });
  await d.update(groupInvites).set({ uses: sql`${groupInvites.uses} + 1` }).where(eq(groupInvites.id, invite.id));
  await audit(invite.conversationId, userId, "member_joined_by_invite", userId, { inviteId: invite.id });
  return { conversationId: invite.conversationId, status: "joined" as const };
}

export async function listJoinRequests(conversationId: number, userId: number) {
  await requireAdmin(conversationId, userId);
  const d = await db();
  return d.select({ request: groupJoinRequests, name: users.name, username: users.username, avatarUrl: users.avatarUrl }).from(groupJoinRequests).innerJoin(users, eq(users.id, groupJoinRequests.userId)).where(and(eq(groupJoinRequests.conversationId, conversationId), eq(groupJoinRequests.status, "pending"))).orderBy(groupJoinRequests.createdAt);
}

export async function reviewJoinRequest(conversationId: number, actorId: number, requestId: number, decision: "approved" | "rejected") {
  await requireAdmin(conversationId, actorId);
  const d = await db();
  const [request] = await d.select().from(groupJoinRequests).where(and(eq(groupJoinRequests.id, requestId), eq(groupJoinRequests.conversationId, conversationId), eq(groupJoinRequests.status, "pending"))).limit(1);
  if (!request) throw new Error("Solicitação não encontrada ou já revisada");
  await d.update(groupJoinRequests).set({ status: decision, reviewedBy: actorId, reviewedAt: new Date() }).where(eq(groupJoinRequests.id, requestId));
  if (decision === "approved") await d.insert(conversationMembers).values({ conversationId, userId: request.userId, role: "member" }).onDuplicateKeyUpdate({ set: { role: "member" } });
  await audit(conversationId, actorId, `join_request_${decision}`, request.userId, { requestId });
  return { ok: true as const };
}

export async function listGroupPermissionAudit(conversationId: number, userId: number) {
  await requireAdmin(conversationId, userId);
  const d = await db();
  return d.select().from(groupPermissionAudit).where(eq(groupPermissionAudit.conversationId, conversationId)).orderBy(desc(groupPermissionAudit.createdAt)).limit(100);
}

export async function getEffectiveGroupPermissions(conversationId: number, userId: number) {
  const membership = await getMembership(conversationId, userId);
  if (!membership) return null;
  const policy = await getGroupPolicy(conversationId, userId);
  const d = await db();
  const [override] = await d.select().from(groupMemberPermissions).where(and(eq(groupMemberPermissions.conversationId, conversationId), eq(groupMemberPermissions.userId, userId))).limit(1);
  return { role: membership.member.role, settings: policy.settings, permissions: override ?? policy.permissions };
}
