import { createHash } from "node:crypto";

import { isUnverifiedPhoneAccountCandidate, isVerifiedPhoneAccount } from "../auth/phone-auth.js";

export type Row = Record<string, any>;
export type Snapshot = Record<string, Row[]>;
export type PurgeTargetIdentity = {
  databaseHost: string;
  databasePort: string;
  databaseName: string;
  s3Endpoint: string;
  s3Region: string;
  s3Bucket: string;
};

type Update = { table: string; id: number | string; column: string; value: number | string | null };
type PurgeObject = { kind: "message" | "story" | "avatar" | "mixed"; key: string; refCount: number };
type ConversationScope = {
  id: number;
  deleted: boolean;
  deletesByTable: Record<string, number>;
  updatesByTable: Record<string, number>;
};

export type PurgePlan = {
  candidates: number[];
  conversationDeletes: number[];
  conversationScope: ConversationScope[];
  deletes: Record<string, Array<number | string>>;
  updates: Update[];
  objects: PurgeObject[];
  planHash: string;
};

const DELETE_TABLES = [
  "sessions", "conversation_members", "user_blocks", "abuse_reports", "push_devices",
  "messages", "scheduled_messages", "hidden_messages", "polls", "poll_options", "poll_votes",
  "stories", "story_views", "reactions", "notifications", "conversation_topics", "chat_folders",
  "folder_conversations", "admin_audit_log", "calls", "call_signals", "group_call_sessions",
  "live_location_sessions", "conversations", "users", "otp_challenges",
] as const;

function ids(rows: Row[], predicate: (row: Row) => boolean): number[] {
  return rows.filter(predicate).map(row => Number(row.id)).sort((a, b) => a - b);
}
function has(set: Set<number>, value: unknown): boolean {
  return value !== null && value !== undefined && set.has(Number(value));
}
function uniqueSorted(values: Array<number | string>): Array<number | string> {
  return [...new Set(values)].sort((a, b) => String(a).localeCompare(String(b), "en", { numeric: true }));
}
function keyFromStoredValue(value: unknown, bucketName?: string): string | null {
  if (typeof value !== "string" || value.length === 0) return null;
  // Attachment/story columns contain keys directly. Avatar columns store the
  // app URL /<bucket>/<key>; only recognized object namespaces are deletable.
  let candidate = value;
  if (/^https?:\/\//i.test(value) || value.startsWith("/")) {
    try {
      const url = new URL(value, "https://local.invalid");
      const segments = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
      if (bucketName && segments[0] !== bucketName) return null;
      const marker = segments.findIndex((part, index) => index > 0 && (part === "public" || part === "private"));
      if (marker < 1) return null;
      candidate = segments.slice(marker).join("/");
    } catch { return null; }
  }
  if (candidate.includes("\\") || candidate.split("/").some(part => part === ".." || part === ".")) return null;
  if (!(candidate.startsWith("private/chat/") || candidate.startsWith("private/stories/") || candidate.startsWith("public/avatars/"))) return null;
  return candidate;
}

/** Build a deterministic exact-scope plan from column-only snapshots (never message bodies). */
export function buildUnverifiedPurgePlan(snapshot: Snapshot, bucketName?: string, targetIdentity?: PurgeTargetIdentity): PurgePlan {
  const table = (name: string) => snapshot[name] ?? [];
  const candidates = table("users").filter(user => isUnverifiedPhoneAccountCandidate({
    phone: user.phone ?? null,
    phoneVerifiedAt: user.phoneVerifiedAt ?? null,
  }));
  const candidateIds = new Set(candidates.map(u => Number(u.id)));
  const candidatePhones = new Set(candidates.map(u => u.phone).filter((p): p is string => typeof p === "string" && p.length > 0));

  const members = table("conversation_members");
  const conversations = table("conversations");
  const targetConversationIds = new Set<number>();
  for (const member of members) if (has(candidateIds, member.userId)) targetConversationIds.add(Number(member.conversationId));
  for (const conversation of conversations) if (has(candidateIds, conversation.ownerId)) targetConversationIds.add(Number(conversation.id));
  for (const message of table("messages")) if (has(candidateIds, message.senderId)) targetConversationIds.add(Number(message.conversationId));
  for (const row of table("scheduled_messages")) if (has(candidateIds, row.senderId)) targetConversationIds.add(Number(row.conversationId));
  for (const row of table("calls")) if (has(candidateIds, row.callerId) || has(candidateIds, row.calleeId)) targetConversationIds.add(Number(row.conversationId));
  for (const row of table("live_location_sessions")) if (has(candidateIds, row.userId)) targetConversationIds.add(Number(row.conversationId));
  for (const row of table("notifications")) if (has(candidateIds, row.userId) && row.conversationId != null) targetConversationIds.add(Number(row.conversationId));
  for (const row of table("conversation_topics")) if (has(candidateIds, row.createdBy)) targetConversationIds.add(Number(row.conversationId));
  for (const row of table("folder_conversations")) if (has(candidateIds, row.userId)) targetConversationIds.add(Number(row.conversationId));
  for (const row of table("abuse_reports")) {
    if ((has(candidateIds, row.reporterId) || has(candidateIds, row.targetUserId) || has(candidateIds, row.reviewedBy)) && row.conversationId != null) targetConversationIds.add(Number(row.conversationId));
  }
  for (const row of table("group_call_sessions")) if (has(candidateIds, row.startedBy)) targetConversationIds.add(Number(row.conversationId));
  // Participation in message-level personal records also identifies its
  // conversation, even if a stale/missing membership row would otherwise hide it.
  const messageConversations = new Map(table("messages").map(message => [Number(message.id), Number(message.conversationId)]));
  for (const name of ["hidden_messages", "reactions", "poll_votes"]) {
    for (const row of table(name)) {
      if (has(candidateIds, row.userId) && messageConversations.has(Number(row.messageId))) targetConversationIds.add(messageConversations.get(Number(row.messageId))!);
    }
  }

  const membersByConversation = new Map<number, Row[]>();
  for (const member of members) {
    const cid = Number(member.conversationId);
    const rows = membersByConversation.get(cid) ?? [];
    rows.push(member);
    membersByConversation.set(cid, rows);
  }
  const verifiedIds = new Set(table("users").filter(user => isVerifiedPhoneAccount({
    phone: user.phone ?? null,
    phoneVerifiedAt: user.phoneVerifiedAt ?? null,
  })).map(user => Number(user.id)));
  const conversationDeletes = new Set<number>();
  const updates: Update[] = [];
  for (const cid of [...targetConversationIds].sort((a, b) => a - b)) {
    const survivors = (membersByConversation.get(cid) ?? [])
      .filter(m => !candidateIds.has(Number(m.userId)) && verifiedIds.has(Number(m.userId)))
      .sort((a, b) => Number(a.userId) - Number(b.userId));
    if (!survivors.length) {
      conversationDeletes.add(cid);
      continue;
    }
    const conversation = conversations.find(c => Number(c.id) === cid);
    if (conversation && candidateIds.has(Number(conversation.ownerId))) {
      const chosen = survivors[0];
      updates.push({ table: "conversations", id: cid, column: "ownerId", value: Number(chosen.userId) });
      for (const member of membersByConversation.get(cid) ?? []) {
        if (candidateIds.has(Number(member.userId))) continue;
        const wanted = Number(member.userId) === Number(chosen.userId) ? "owner" : member.role === "owner" ? "member" : member.role;
        if (member.role !== wanted) updates.push({ table: "conversation_members", id: Number(member.id), column: "role", value: wanted });
      }
    }
  }

  const deletedMessageIds = new Set<number>();
  for (const message of table("messages")) {
    if (candidateIds.has(Number(message.senderId)) || conversationDeletes.has(Number(message.conversationId))) {
      deletedMessageIds.add(Number(message.id));
    }
  }
  const deletedPollOptionIds = new Set(ids(table("poll_options"), option => deletedMessageIds.has(Number(option.messageId))));
  const deletedStoryIds = new Set(ids(table("stories"), s => candidateIds.has(Number(s.userId))));
  const deletedCallIds = new Set(table("calls").filter(c => conversationDeletes.has(Number(c.conversationId)) || candidateIds.has(Number(c.callerId)) || candidateIds.has(Number(c.calleeId))).map(c => String(c.id)));
  const deletedFolderIds = new Set(ids(table("chat_folders"), f => candidateIds.has(Number(f.userId))));

  const deletes: Record<string, Array<number | string>> = Object.fromEntries(DELETE_TABLES.map(name => [name, []]));
  const add = (name: string, values: Array<number | string>) => { deletes[name] = uniqueSorted([...deletes[name], ...values]); };
  add("users", candidates.map(u => Number(u.id)));
  add("conversations", [...conversationDeletes]);
  add("sessions", table("sessions").filter(r => candidateIds.has(Number(r.userId))).map(r => String(r.id)));
  add("conversation_members", ids(members, r => candidateIds.has(Number(r.userId)) || conversationDeletes.has(Number(r.conversationId))));
  add("user_blocks", ids(table("user_blocks"), r => candidateIds.has(Number(r.userId)) || candidateIds.has(Number(r.blockedUserId))));
  add("abuse_reports", ids(table("abuse_reports"), r => candidateIds.has(Number(r.reporterId)) || candidateIds.has(Number(r.targetUserId)) || (r.reviewedBy != null && candidateIds.has(Number(r.reviewedBy))) || (r.conversationId != null && conversationDeletes.has(Number(r.conversationId))) || (r.messageId != null && deletedMessageIds.has(Number(r.messageId)))));
  add("push_devices", ids(table("push_devices"), r => candidateIds.has(Number(r.userId))));
  add("messages", [...deletedMessageIds]);
  add("scheduled_messages", ids(table("scheduled_messages"), r => candidateIds.has(Number(r.senderId)) || conversationDeletes.has(Number(r.conversationId)) || (r.messageId != null && deletedMessageIds.has(Number(r.messageId)))));
  add("hidden_messages", ids(table("hidden_messages"), r => candidateIds.has(Number(r.userId)) || deletedMessageIds.has(Number(r.messageId))));
  add("polls", ids(table("polls"), r => deletedMessageIds.has(Number(r.messageId))));
  add("poll_options", ids(table("poll_options"), r => deletedMessageIds.has(Number(r.messageId))));
  add("poll_votes", ids(table("poll_votes"), r => candidateIds.has(Number(r.userId)) || deletedMessageIds.has(Number(r.messageId)) || deletedPollOptionIds.has(Number(r.optionId))));
  add("stories", [...deletedStoryIds]);
  add("story_views", ids(table("story_views"), r => candidateIds.has(Number(r.viewerId)) || deletedStoryIds.has(Number(r.storyId))));
  add("reactions", ids(table("reactions"), r => candidateIds.has(Number(r.userId)) || deletedMessageIds.has(Number(r.messageId))));
  add("notifications", ids(table("notifications"), r => candidateIds.has(Number(r.userId)) || (r.conversationId != null && conversationDeletes.has(Number(r.conversationId)))));
  add("conversation_topics", ids(table("conversation_topics"), r => conversationDeletes.has(Number(r.conversationId))));
  add("chat_folders", [...deletedFolderIds]);
  add("folder_conversations", ids(table("folder_conversations"), r => candidateIds.has(Number(r.userId)) || deletedFolderIds.has(Number(r.folderId)) || conversationDeletes.has(Number(r.conversationId))));
  add("admin_audit_log", ids(table("admin_audit_log"), r => candidateIds.has(Number(r.actorId)) || (r.targetUserId != null && candidateIds.has(Number(r.targetUserId)))));
  add("calls", table("calls").filter(c => deletedCallIds.has(String(c.id))).map(c => String(c.id)));
  add("call_signals", ids(table("call_signals"), r => candidateIds.has(Number(r.senderId)) || deletedCallIds.has(String(r.callId))));
  add("group_call_sessions", table("group_call_sessions").filter(r => conversationDeletes.has(Number(r.conversationId))).map(r => Number(r.conversationId)));
  add("live_location_sessions", ids(table("live_location_sessions"), r => candidateIds.has(Number(r.userId)) || conversationDeletes.has(Number(r.conversationId))));
  add("otp_challenges", table("otp_challenges").filter(r => candidatePhones.has(String(r.phone))).map(r => String(r.phone)));

  // Preserve shared messages/conversations but clear dangling links. For a
  // surviving message, both reply and forward pointers are references.
  for (const message of table("messages")) {
    if (deletedMessageIds.has(Number(message.id))) continue;
    if (message.replyToId != null && deletedMessageIds.has(Number(message.replyToId))) updates.push({ table: "messages", id: Number(message.id), column: "replyToId", value: null });
    if (message.forwardedFromId != null && conversationDeletes.has(Number(message.forwardedFromId))) updates.push({ table: "messages", id: Number(message.id), column: "forwardedFromId", value: null });
  }
  for (const member of members) {
    if (deletes.conversation_members.includes(Number(member.id))) continue;
    if (member.lastReadMessageId != null && deletedMessageIds.has(Number(member.lastReadMessageId))) updates.push({ table: "conversation_members", id: Number(member.id), column: "lastReadMessageId", value: 0 });
  }
  for (const notification of table("notifications")) {
    if (deletes.notifications.includes(Number(notification.id))) continue;
    if (notification.messageId != null && deletedMessageIds.has(Number(notification.messageId))) updates.push({ table: "notifications", id: Number(notification.id), column: "messageId", value: null });
  }
  for (const topic of table("conversation_topics")) {
    if (!conversationDeletes.has(Number(topic.conversationId)) && topic.createdBy != null && candidateIds.has(Number(topic.createdBy))) updates.push({ table: "conversation_topics", id: Number(topic.id), column: "createdBy", value: null });
  }
  for (const callSession of table("group_call_sessions")) {
    if (!conversationDeletes.has(Number(callSession.conversationId)) && callSession.startedBy != null && candidateIds.has(Number(callSession.startedBy))) updates.push({ table: "group_call_sessions", id: Number(callSession.conversationId), column: "startedBy", value: null });
  }

  // Build the reference graph for candidate-owned objects. Only delete a key
  // when every extant DB reference belongs to a row removed by this plan.
  const removedMessageIds = deletedMessageIds;
  const removedStoryIds = deletedStoryIds;
  const removedUserIds = candidateIds;
  const removedConversationIds = conversationDeletes;
  const keyReferences = new Map<string, Array<{ kind: PurgeObject["kind"]; ref: string; removed: boolean }>>();
  const recordKey = (raw: unknown, kind: PurgeObject["kind"], ref: string, removed: boolean) => {
    const key = keyFromStoredValue(raw, bucketName);
    if (!key) return;
    const refs = keyReferences.get(key) ?? [];
    refs.push({ kind, ref, removed });
    keyReferences.set(key, refs);
  };
  for (const m of table("messages")) recordKey(m.attachmentKey, "message", `m:${m.id}`, removedMessageIds.has(Number(m.id)));
  for (const s of table("stories")) recordKey(s.attachmentKey, "story", `s:${s.id}`, removedStoryIds.has(Number(s.id)));
  for (const u of table("users")) recordKey(u.avatarUrl, "avatar", `u:${u.id}`, removedUserIds.has(Number(u.id)));
  for (const c of conversations) recordKey(c.avatarUrl, "avatar", `c:${c.id}`, removedConversationIds.has(Number(c.id)));
  const objects: PurgeObject[] = [];
  for (const [key, refs] of keyReferences) {
    const removedRefs = refs.filter(r => r.removed);
    if (removedRefs.length && refs.every(r => r.removed)) {
      const kinds = [...new Set(removedRefs.map(r => r.kind))];
      objects.push({ kind: kinds.length === 1 ? kinds[0] : "mixed", key, refCount: removedRefs.length });
    }
  }
  objects.sort((a, b) => a.kind.localeCompare(b.kind) || a.key.localeCompare(b.key));

  updates.sort((a, b) => a.table.localeCompare(b.table) || String(a.id).localeCompare(String(b.id), "en", { numeric: true }) || a.column.localeCompare(b.column));
  const messageConversationById = new Map(table("messages").map(row => [Number(row.id), Number(row.conversationId)]));
  const callConversations = new Map(table("calls").map(row => [String(row.id), Number(row.conversationId)]));
  const rowConversation = (name: string, row: Row): number | null => {
    if (row.conversationId != null) return Number(row.conversationId);
    if (name === "conversations") return Number(row.id);
    if (row.messageId != null && messageConversationById.has(Number(row.messageId))) return messageConversationById.get(Number(row.messageId))!;
    if (name === "call_signals" && callConversations.has(String(row.callId))) return callConversations.get(String(row.callId))!;
    return null;
  };
  const rowKey = (name: string, row: Row): number | string => name === "otp_challenges" ? String(row.phone)
    : name === "sessions" ? String(row.id)
    : name === "calls" ? String(row.id)
    : name === "group_call_sessions" ? Number(row.conversationId)
    : Number(row.id);
  const mutableScopes = new Map<number, { deletesByTable: Record<string, number>; updatesByTable: Record<string, number> }>();
  for (const id of targetConversationIds) mutableScopes.set(id, { deletesByTable: {}, updatesByTable: {} });
  for (const [name, rows] of Object.entries(snapshot)) {
    const deletedKeys = new Set((deletes[name] ?? []).map(value => String(value)));
    if (deletedKeys.size) {
      for (const row of rows) {
        if (!deletedKeys.has(String(rowKey(name, row)))) continue;
        const cid = rowConversation(name, row);
        if (cid == null || !mutableScopes.has(cid)) continue;
        const counts = mutableScopes.get(cid)!.deletesByTable;
        counts[name] = (counts[name] ?? 0) + 1;
      }
    }
  }
  for (const update of updates) {
    const row = table(update.table).find(candidate => String(rowKey(update.table, candidate)) === String(update.id));
    if (!row) continue;
    const cid = update.table === "conversations" || update.table === "group_call_sessions" ? Number(update.id) : rowConversation(update.table, row);
    if (cid == null || !mutableScopes.has(cid)) continue;
    const counts = mutableScopes.get(cid)!.updatesByTable;
    counts[update.table] = (counts[update.table] ?? 0) + 1;
  }
  const conversationScope: ConversationScope[] = [...targetConversationIds].sort((a, b) => a - b).map(id => ({
    id,
    deleted: conversationDeletes.has(id),
    deletesByTable: mutableScopes.get(id)!.deletesByTable,
    updatesByTable: mutableScopes.get(id)!.updatesByTable,
  }));
  const canonical = {
    candidates: [...candidateIds].sort((a, b) => a - b),
    conversationDeletes: [...conversationDeletes].sort((a, b) => a - b),
    conversationScope,
    deletes,
    updates,
    objects,
  };
  const planHash = createHash("sha256").update(JSON.stringify({ target: targetIdentity ?? null, ...canonical })).digest("hex");
  return { ...canonical, planHash };
}

export function summarizeUnverifiedPurgePlan(plan: PurgePlan) {
  const byTable = Object.fromEntries(Object.entries(plan.deletes).map(([name, list]) => [name, list.length] as const).filter(([, count]) => count > 0));
  const updatesByTable = Object.fromEntries(Object.entries(plan.updates.reduce<Record<string, number>>((counts, update) => {
    counts[update.table] = (counts[update.table] ?? 0) + 1;
    return counts;
  }, {})).sort(([a], [b]) => a.localeCompare(b)));
  const byConversation = plan.conversationScope.map((entry, index) => ({
    conversation: index + 1,
    deleted: entry.deleted,
    deletesByTable: entry.deletesByTable,
    updatesByTable: entry.updatesByTable,
  }));
  // Conversation labels and object labels are ephemeral ordinals. No IDs or keys leave the process.
  const objectCounts = Object.fromEntries(["message", "story", "avatar", "mixed"].map(kind => [kind, plan.objects.filter(o => o.kind === kind).length]));
  return {
    planHash: plan.planHash,
    candidates: plan.candidates.length,
    byTable,
    updatesByTable,
    conversations: byConversation,
    objects: { total: plan.objects.length, byKind: objectCounts, referencesPerObject: plan.objects.map((object, index) => ({ object: index + 1, references: object.refCount })) },
    updateOperations: plan.updates.length,
  };
}
