import { z } from "zod";
import {
  adminListChannels,
  adminListReports,
  adminListUsers,
  adminListSuspensionHistory,
  adminMetrics,
  adminListAudit,
  adminSetRole,
  adminSetReportStatus,
} from "./chat/admin";
import {
  acceptCall,
  addCallSignal,
  finishCall,
  getActiveCall,
  getCallState,
  getCallHistory,
  getAllCallHistory,
  startCall,
  touchCall,
} from "./chat/calls";
import {
  endGroupCall,
  getActiveGroupCall,
  joinGroupCall,
  startGroupCall,
} from "./chat/group-calls";
import { suggestReplies, summarizeConversation } from "./chat/assistant";
import { clearTyping, markTyping } from "./chat/presence";
import { createStory, deleteStory, listStories, storyMediaUrl, storyUpload, viewStory } from "./chat/stories";
import { adminListUserSessions, adminModerateReport, adminRecordAudit, adminReportContext, adminRevokeAllUserSessions, adminRevokeUserSession, adminSetSuspension } from "./chat/admin-moderation";
import { getBlockStatus, setUserBlocked, submitAbuseReport } from "./chat/safety";
import { notifyMessageRecipients, registerPushDevice, unregisterPushDevice } from "./chat/push";
import { cancelScheduledMessage, createScheduledMessage, listScheduledMessages } from "./chat/scheduled";
import { listLiveLocations, startLiveLocation, stopLiveLocation, updateLiveLocation } from "./chat/live-location";
import { seedDemoData } from "./chat/seed";
import {
  addMembers,
  closePoll,
  createChannel,
  createGroup,
  createPoll,
  deleteMessage,
  hideMessageForUser,
  editMessage,
  forwardMessage,
  getConversationHeader,
  getMembers,
  getMessages,
  getTyping,
  invitePreview,
  joinByInvite,
  leaveConversation,
  listConversations,
  listNotifications,
  markNotificationsRead,
  markRead,
  removeMember,
  searchUsers,
  searchMessages,
  setDisappearingMessages,
  sendMessage,
  setConversationFlags,
  setMemberRole,
  setPinned,
  startDirect,
  toggleReaction,
  votePoll,
  totalUnread,
  updateConversation,
} from "./chat/service";
import {
  chatAttachmentKey,
  isAllowedMime,
  MAX_ATTACHMENT_BYTES,
  presignUpload,
} from "./chat/storage";

import { fail } from "./_core/errors";
import { createTopic, listTopics } from "./chat/topics";
import {
  createFolder,
  deleteFolder,
  listFolders,
  moveConversationToFolder,
  renameFolder,
} from "./chat/folders";
import { consume } from "./auth/rate-limit";
import { normalizeClientPlatform, recordOperationMetric } from "./admin/operation-metrics";
import { createGroupInvite, getEffectiveGroupPermissions, getGroupPolicy, listGroupPermissionAudit, listJoinRequests, joinWithGroupInvite, reviewJoinRequest, revokeGroupInvite, setGroupMemberPermissions, updateGroupPolicy } from "./chat/group-permissions";
import { listOperationMetrics } from "./admin/operation-metrics";
import { getAdminHealth } from "./admin/health";
import { sendSms } from "./auth/sms-gateway";
import { normalizePhone } from "./auth/phone";
import { deletePrivateObject, getStoryMediaObject, putStoryMediaObject, storyAttachmentKey } from "./chat/storage";
import { agentCallback, agentHeartbeat, agentPoll, createUpdateJob, getUpdateJob, getUpdateStatus, listUpdateJobs, safeTokenEquals, updateTypes, validateUpdateRef } from "./admin/updates";
import { getAdminPerformance } from "./admin/performance";

/** Blocks a user or IP that is sending too many requests in a window. */
async function enforceLimit(key: string, max: number, windowMs: number) {
  const limit = await consume(key, max, windowMs);
  if (!limit.allowed)
    fail(`Muitos pedidos. Tente novamente em ${limit.retryAfterSec}s.`, "FORBIDDEN");
}

function clientIp(req: { ip?: string; headers: Record<string, unknown> }): string {
  const forwarded =
    typeof req.headers["x-forwarded-for"] === "string"
      ? req.headers["x-forwarded-for"].split(",")[0]
      : "";
  return (req.ip ?? forwarded?.trim()) || "local";
}
import { authRouter } from "./auth/router";
import { systemRouter } from "./_core/systemRouter";
import { getAdminSettings, getMobileApiUrl, getSmsMessageTemplate, renderSmsMessage, updateAdminSettings } from "./admin/settings";
import {
  adminProcedure,
  protectedProcedure,
  publicProcedure,
  router,
} from "./_core/trpc";

const locationCoordinates = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  accuracyMeters: z.number().finite().min(0).max(100_000).nullable().optional(),
});

const chatRouter = router({
  stories: protectedProcedure.query(({ ctx }) => listStories(ctx.user.id)),
  createStory: protectedProcedure
    .input(z.object({
      body: z.string().max(500).optional(),
      attachmentKey: z.string().max(512).optional(),
      attachmentMime: z.string().max(120).optional(),
      durationHours: z.number().int().min(1).max(720).optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      const platform = normalizeClientPlatform(ctx.req.headers["x-client-platform"]);
      try {
        const result = await createStory(ctx.user.id, input);
        await recordOperationMetric({ operation: "story.publish", platform, outcome: "success", reason: "accepted" });
        return result;
      } catch (error) {
        await recordOperationMetric({ operation: "story.publish", platform, outcome: "failure", reason: "validation" });
        throw error;
      }
    }),
  storyMedia: protectedProcedure
    .input(z.object({ storyId: z.number().int().positive() }))
    .query(({ input, ctx }) => storyMediaUrl(ctx.user.id, input.storyId)),
  viewStory: protectedProcedure
    .input(z.object({ storyId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => viewStory(ctx.user.id, input.storyId)),
  deleteStory: protectedProcedure
    .input(z.object({ storyId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => deleteStory(ctx.user.id, input.storyId)),

  callActive: protectedProcedure.query(({ ctx }) => getActiveCall(ctx.user.id)),

  callStart: protectedProcedure
    .input(
      z.object({
        conversationId: z.number().int().positive(),
        mode: z.enum(["audio", "video"]),
      })
    )
    .mutation(({ input, ctx }) =>
      startCall(ctx.user.id, input.conversationId, input.mode)
    ),

  callState: protectedProcedure
    .input(
      z.object({
        callId: z.string().min(1).max(32),
        afterSignalId: z.number().int().nonnegative().default(0),
      })
    )
    .query(({ input, ctx }) =>
      getCallState(ctx.user.id, input.callId, input.afterSignalId)
    ),
  callHistory: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive(), limit: z.number().int().min(1).max(100).default(30) }))
    .query(({ input, ctx }) => getCallHistory(ctx.user.id, input.conversationId, input.limit)),
  callHistoryAll: protectedProcedure
    .input(z.object({ limit: z.number().int().min(1).max(200).default(100) }))
    .query(({ input, ctx }) => getAllCallHistory(ctx.user.id, input.limit)),

  callAccept: protectedProcedure
    .input(z.object({ callId: z.string().min(1).max(32) }))
    .mutation(({ input, ctx }) => acceptCall(ctx.user.id, input.callId)),

  callPing: protectedProcedure
    .input(z.object({ callId: z.string().min(1).max(32) }))
    .mutation(({ input, ctx }) => touchCall(ctx.user.id, input.callId)),

  callFinish: protectedProcedure
    .input(
      z.object({
        callId: z.string().min(1).max(32),
        status: z.enum(["declined", "ended"]),
      })
    )
    .mutation(({ input, ctx }) =>
      finishCall(ctx.user.id, input.callId, input.status)
    ),

  callSignal: protectedProcedure
    .input(
      z.object({
        callId: z.string().min(1).max(32),
        kind: z.enum(["offer", "answer", "ice"]),
        payload: z.unknown(),
      })
    )
    .mutation(({ input, ctx }) =>
      addCallSignal(ctx.user.id, input.callId, input.kind, input.payload)
    ),

  groupCallActive: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .query(({ input, ctx }) =>
      getActiveGroupCall(ctx.user.id, input.conversationId)
    ),

  groupCallStart: protectedProcedure
    .input(
      z.object({
        conversationId: z.number().int().positive(),
        mode: z.enum(["audio", "video"]),
      })
    )
    .mutation(({ input, ctx }) =>
      startGroupCall(ctx.user.id, input.conversationId, input.mode)
    ),

  groupCallJoin: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .mutation(({ input, ctx }) =>
      joinGroupCall(ctx.user.id, input.conversationId)
    ),

  groupCallEnd: protectedProcedure
    .input(z.object({ callId: z.string().min(1).max(32) }))
    .mutation(({ input, ctx }) => endGroupCall(ctx.user.id, input.callId)),

  conversations: protectedProcedure.query(({ ctx }) =>
    listConversations(ctx.user.id)
  ),

  unreadTotal: protectedProcedure.query(({ ctx }) => totalUnread(ctx.user.id)),

  header: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .query(({ input, ctx }) =>
      getConversationHeader(input.conversationId, ctx.user.id)
    ),

  setDisappearing: protectedProcedure
    .input(z.object({
      conversationId: z.number().int().positive(),
      ttlSeconds: z.union([z.literal(86400), z.literal(604800), z.literal(7776000), z.null()]),
    }))
    .mutation(({ input, ctx }) => setDisappearingMessages(input.conversationId, ctx.user.id, input.ttlSeconds)),

  scheduledMessages: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .query(({ input, ctx }) => listScheduledMessages(input.conversationId, ctx.user.id)),

  scheduleMessage: protectedProcedure
    .input(z.object({
      conversationId: z.number().int().positive(),
      body: z.string().trim().min(1).max(4000),
      scheduledAt: z.string().datetime(),
    }))
    .mutation(({ input, ctx }) => createScheduledMessage(ctx.user.id, input)),

  cancelScheduledMessage: protectedProcedure
    .input(z.object({ scheduledId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => cancelScheduledMessage(ctx.user.id, input.scheduledId)),

  liveLocations: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .query(({ input, ctx }) => listLiveLocations(input.conversationId, ctx.user.id)),

  startLiveLocation: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }).and(locationCoordinates))
    .mutation(({ input, ctx }) => startLiveLocation(ctx.user.id, input.conversationId, input)),

  heartbeatLiveLocation: protectedProcedure
    .input(z.object({ sessionKey: z.string().regex(/^[a-f0-9]{64}$/) }).and(locationCoordinates))
    .mutation(({ input, ctx }) => updateLiveLocation(ctx.user.id, input.sessionKey, input)),

  stopLiveLocation: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => stopLiveLocation(ctx.user.id, input.conversationId)),

  messages: protectedProcedure
    .input(
      z.object({
        conversationId: z.number().int().positive(),
        beforeId: z.number().int().positive().optional(),
        limit: z.number().int().min(1).max(100).optional(),
        topicId: z.number().int().positive().nullable().optional(),
      })
    )
    .query(({ input, ctx }) =>
      getMessages(input.conversationId, ctx.user.id, {
        beforeId: input.beforeId,
        limit: input.limit,
        topicId: input.topicId,
      })
    ),

  pollCreate: protectedProcedure
    .input(z.object({
      conversationId: z.number().int().positive(),
      question: z.string().trim().min(1).max(280),
      options: z.array(z.string().trim().min(1).max(100)).min(2).max(10),
    }))
    .mutation(async ({ input, ctx }) => {
      const result = await createPoll(ctx.user.id, input);
      void notifyMessageRecipients({
        conversationId: input.conversationId,
        senderId: ctx.user.id,
        senderName: ctx.user.name,
        messageId: result.id,
        body: `Enquete: ${input.question}`,
        kind: "poll",
      }).catch(error => console.error("[Push] Poll notification failed:", error));
      return result;
    }),

  pollVote: protectedProcedure
    .input(z.object({ messageId: z.number().int().positive(), optionId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => votePoll(ctx.user.id, input.messageId, input.optionId)),

  pollClose: protectedProcedure
    .input(z.object({ messageId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => closePoll(ctx.user.id, input.messageId)),

  searchMessages: protectedProcedure
    .input(z.object({
      conversationId: z.number().int().positive(),
      query: z.string().trim().min(2).max(120),
    }))
    .query(({ input, ctx }) => searchMessages(input.conversationId, ctx.user.id, input.query)),

  members: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .query(({ input, ctx }) => getMembers(input.conversationId, ctx.user.id)),

  typing: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .query(({ input, ctx }) => getTyping(input.conversationId, ctx.user.id)),

  ping: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .mutation(async ({ input, ctx }) => {
      await enforceLimit(`chat:typing:${ctx.user.id}`, 120, 60_000);
      markTyping(input.conversationId, ctx.user.id);
      return { ok: true as const };
    }),

  send: protectedProcedure
    .input(
      z.object({
        conversationId: z.number().int().positive(),
        body: z.string().max(4000).optional().nullable(),
        kind: z.enum(["text", "image", "video", "file", "audio"]).optional(),
        attachmentKey: z.string().max(512).optional().nullable(),
        attachmentName: z.string().max(255).optional().nullable(),
        attachmentMime: z.string().max(128).optional().nullable(),
        attachmentSize: z.number().int().nonnegative().optional().nullable(),
        durationSec: z
          .number()
          .int()
          .min(1)
          .max(3600)
          .optional()
          .nullable(),
        replyToId: z.number().int().positive().optional().nullable(),
        topicId: z.number().int().positive().optional().nullable(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const platform = normalizeClientPlatform(ctx.req.headers["x-client-platform"]);
      try {
        await enforceLimit(`chat:send:${ctx.user.id}`, 30, 60_000);
      } catch (error) {
        await recordOperationMetric({ operation: "chat.message.send", platform, outcome: "rate_limited", reason: "rate_limit" });
        throw error;
      }
      let result: Awaited<ReturnType<typeof sendMessage>>;
      try {
        result = await sendMessage(ctx.user.id, input);
      } catch (error) {
        await recordOperationMetric({ operation: "chat.message.send", platform, outcome: "failure", reason: "validation" });
        throw error;
      }
      await recordOperationMetric({ operation: "chat.message.send", platform, outcome: "success", reason: "accepted" });
      clearTyping(input.conversationId, ctx.user.id);
      void notifyMessageRecipients({
        conversationId: input.conversationId,
        senderId: ctx.user.id,
        senderName: ctx.user.name,
        messageId: result.id,
        body: input.body,
        kind: input.kind ?? "text",
      }).catch(error => console.error("[Push] Message notification failed:", error));
      return result;
    }),

  markRead: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => markRead(input.conversationId, ctx.user.id)),

  react: protectedProcedure
    .input(
      z.object({
        messageId: z.number().int().positive(),
        emoji: z.string().min(1).max(8),
      })
    )
    .mutation(({ input, ctx }) =>
      toggleReaction(input.messageId, ctx.user.id, input.emoji)
    ),

  pin: protectedProcedure
    .input(
      z.object({ messageId: z.number().int().positive(), pinned: z.boolean() })
    )
    .mutation(({ input, ctx }) =>
      setPinned(input.messageId, ctx.user.id, input.pinned)
    ),

  edit: protectedProcedure
    .input(
      z.object({
        messageId: z.number().int().positive(),
        body: z.string().max(4000),
      })
    )
    .mutation(({ input, ctx }) =>
      editMessage(input.messageId, ctx.user.id, input.body)
    ),

  remove: protectedProcedure
    .input(z.object({ messageId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => deleteMessage(input.messageId, ctx.user.id)),

  removeForMe: protectedProcedure
    .input(z.object({ messageId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => hideMessageForUser(input.messageId, ctx.user.id)),

  forward: protectedProcedure
    .input(
      z.object({
        messageId: z.number().int().positive(),
        targetConversationIds: z
          .array(z.number().int().positive())
          .min(1)
          .max(10),
      })
    )
    .mutation(({ input, ctx }) =>
      forwardMessage(input.messageId, ctx.user.id, input.targetConversationIds)
    ),

  startDirect: protectedProcedure
    .input(z.object({ peerId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => startDirect(ctx.user.id, input.peerId)),

  createGroup: protectedProcedure
    .input(
      z.object({
        title: z.string().trim().min(2).max(120),
        description: z.string().max(500).optional().nullable(),
        memberIds: z.array(z.number().int().positive()).max(200).optional(),
      })
    )
    .mutation(({ input, ctx }) => createGroup(ctx.user.id, input)),

  createChannel: protectedProcedure
    .input(
      z.object({
        title: z.string().trim().min(2).max(120),
        description: z.string().max(500).optional().nullable(),
        memberIds: z.array(z.number().int().positive()).max(200).optional(),
      })
    )
    .mutation(({ input, ctx }) => createChannel(ctx.user.id, input)),

  join: protectedProcedure
    .input(z.object({ code: z.string().min(4).max(32) }))
    .mutation(({ input, ctx }) => joinByInvite(ctx.user.id, input.code)),

  joinGroupInvite: protectedProcedure
    .input(z.object({ code: z.string().min(8).max(64) }))
    .mutation(({ input, ctx }) => joinWithGroupInvite(ctx.user.id, input.code)),

  groupPolicy: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .query(({ input, ctx }) => getGroupPolicy(input.conversationId, ctx.user.id)),

  updateGroupPolicy: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive(), approvalRequired: z.boolean().optional(), allowLinks: z.boolean().optional(), antiSpamEnabled: z.boolean().optional(), maxMessages: z.number().int().min(1).max(1000).optional(), windowSeconds: z.number().int().min(10).max(86400).optional(), mediaApprovalRequired: z.boolean().optional() }))
    .mutation(({ input, ctx }) => {
      const { conversationId, ...policy } = input;
      return updateGroupPolicy(conversationId, ctx.user.id, policy);
    }),

  setGroupMemberPermissions: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive(), userId: z.number().int().positive(), role: z.enum(["admin", "moderator", "member", "guest"]).optional(), canSendMessages: z.boolean().optional(), canSendMedia: z.boolean().optional(), canSendLinks: z.boolean().optional(), canModerate: z.boolean().optional() }))
    .mutation(({ input, ctx }) => {
      const { conversationId, userId, ...permissions } = input;
      return setGroupMemberPermissions(conversationId, ctx.user.id, userId, permissions);
    }),

  groupPermissions: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive(), userId: z.number().int().positive() }))
    .query(({ input }) => getEffectiveGroupPermissions(input.conversationId, input.userId)),

  createGroupInvite: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive(), expiresInSeconds: z.number().int().min(60).max(31536000).optional(), maxUses: z.number().int().min(1).max(100000).optional() }))
    .mutation(({ input, ctx }) => {
      const { conversationId, ...options } = input;
      return createGroupInvite(conversationId, ctx.user.id, options);
    }),

  revokeGroupInvite: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive(), inviteId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => revokeGroupInvite(input.conversationId, ctx.user.id, input.inviteId)),

  groupJoinRequests: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .query(({ input, ctx }) => listJoinRequests(input.conversationId, ctx.user.id)),

  reviewGroupJoinRequest: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive(), requestId: z.number().int().positive(), decision: z.enum(["approved", "rejected"]) }))
    .mutation(({ input, ctx }) => reviewJoinRequest(input.conversationId, ctx.user.id, input.requestId, input.decision)),

  groupPermissionAudit: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .query(({ input, ctx }) => listGroupPermissionAudit(input.conversationId, ctx.user.id)),

  invitePreview: protectedProcedure
    .input(z.object({ code: z.string().min(4).max(32) }))
    .query(({ input }) => invitePreview(input.code)),

  addMembers: protectedProcedure
    .input(
      z.object({
        conversationId: z.number().int().positive(),
        memberIds: z.array(z.number().int().positive()).min(1).max(200),
      })
    )
    .mutation(({ input, ctx }) =>
      addMembers(input.conversationId, ctx.user.id, input.memberIds)
    ),

  removeMember: protectedProcedure
    .input(
      z.object({
        conversationId: z.number().int().positive(),
        userId: z.number().int().positive(),
      })
    )
    .mutation(({ input, ctx }) =>
      removeMember(input.conversationId, ctx.user.id, input.userId)
    ),

  setMemberRole: protectedProcedure
    .input(
      z.object({
        conversationId: z.number().int().positive(),
        userId: z.number().int().positive(),
        role: z.enum(["admin", "moderator", "member", "guest"]),
      })
    )
    .mutation(({ input, ctx }) =>
      setMemberRole(input.conversationId, ctx.user.id, input.userId, input.role)
    ),

  leave: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .mutation(({ input, ctx }) =>
      leaveConversation(input.conversationId, ctx.user.id)
    ),

  update: protectedProcedure
    .input(
      z.object({
        conversationId: z.number().int().positive(),
        title: z.string().trim().min(2).max(120).optional(),
        description: z.string().max(500).nullable().optional(),
      })
    )
    .mutation(({ input, ctx }) =>
      updateConversation(input.conversationId, ctx.user.id, input)
    ),

  setFlags: protectedProcedure
    .input(
      z.object({
        conversationId: z.number().int().positive(),
        archived: z.boolean().optional(),
        muted: z.boolean().optional(),
      })
    )
    .mutation(({ input, ctx }) =>
      setConversationFlags(input.conversationId, ctx.user.id, input)
    ),

  searchUsers: protectedProcedure
    .input(z.object({ query: z.string().max(80).optional() }))
    .query(async ({ input, ctx }) => {
      await enforceLimit(`chat:search:${ctx.user.id}`, 30, 60_000);
      return searchUsers(ctx.user.id, input.query ?? "");
    }),

  blockStatus: protectedProcedure
    .input(z.object({ targetUserId: z.number().int().positive() }))
    .query(({ input, ctx }) => getBlockStatus(ctx.user.id, input.targetUserId)),

  blockUser: protectedProcedure
    .input(z.object({ targetUserId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => setUserBlocked(ctx.user.id, input.targetUserId, true)),

  unblockUser: protectedProcedure
    .input(z.object({ targetUserId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => setUserBlocked(ctx.user.id, input.targetUserId, false)),

  reportUser: protectedProcedure
    .input(z.object({
      targetUserId: z.number().int().positive(),
      conversationId: z.number().int().positive().optional().nullable(),
      messageId: z.number().int().positive().optional().nullable(),
      storyId: z.number().int().positive().optional().nullable(),
      reason: z.enum(["spam", "harassment", "inappropriate", "impersonation", "other"]),
      details: z.string().max(2000).optional().nullable(),
    }))
    .mutation(({ input, ctx }) => submitAbuseReport({ reporterId: ctx.user.id, ...input })),

  notifications: protectedProcedure.query(({ ctx }) =>
    listNotifications(ctx.user.id)
  ),

  markNotificationsRead: protectedProcedure.mutation(({ ctx }) =>
    markNotificationsRead(ctx.user.id)
  ),
});

const topicsRouter = router({
  list: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .query(({ input, ctx }) => listTopics(input.conversationId, ctx.user.id)),

  create: protectedProcedure
    .input(
      z.object({
        conversationId: z.number().int().positive(),
        name: z.string().trim().min(1).max(40),
      })
    )
    .mutation(async ({ input, ctx }) => {
      await enforceLimit(`topics:create:${ctx.user.id}`, 10, 60_000);
      return createTopic(input.conversationId, ctx.user.id, input.name);
    }),
});

const foldersRouter = router({
  list: protectedProcedure.query(({ ctx }) => listFolders(ctx.user.id)),

  create: protectedProcedure
    .input(z.object({ name: z.string().trim().min(1).max(40) }))
    .mutation(async ({ input, ctx }) => {
      await enforceLimit(`folders:write:${ctx.user.id}`, 20, 60_000);
      return createFolder(ctx.user.id, input.name);
    }),

  rename: protectedProcedure
    .input(
      z.object({
        folderId: z.number().int().positive(),
        name: z.string().trim().min(1).max(40),
      })
    )
    .mutation(async ({ input, ctx }) => {
      await enforceLimit(`folders:write:${ctx.user.id}`, 20, 60_000);
      return renameFolder(ctx.user.id, input.folderId, input.name);
    }),

  remove: protectedProcedure
    .input(z.object({ folderId: z.number().int().positive() }))
    .mutation(async ({ input, ctx }) => {
      await enforceLimit(`folders:write:${ctx.user.id}`, 20, 60_000);
      return deleteFolder(ctx.user.id, input.folderId);
    }),

  moveConversation: protectedProcedure
    .input(
      z.object({
        conversationId: z.number().int().positive(),
        folderId: z.number().int().positive().nullable(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      await enforceLimit(`folders:move:${ctx.user.id}`, 60, 60_000);
      return moveConversationToFolder(
        ctx.user.id,
        input.conversationId,
        input.folderId
      );
    }),
});

const filesRouter = router({
  presignStory: protectedProcedure
    .input(z.object({
      fileName: z.string().min(1).max(200),
      mimeType: z.string().min(1).max(120),
      size: z.number().int().positive(),
      serverUpload: z.boolean().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      await enforceLimit(`files:story:${ctx.user.id}`, 20, 60_000);
      return storyUpload(ctx.user.id, input.fileName, input.mimeType, input.size, input.serverUpload === true);
    }),
  presign: protectedProcedure
    .input(
      z.object({
        conversationId: z.number().int().positive(),
        fileName: z.string().min(1).max(200),
        mimeType: z.string().min(1).max(120),
        size: z.number().int().positive(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      await enforceLimit(`files:presign:${ctx.user.id}`, 15, 60_000);
      if (input.size > MAX_ATTACHMENT_BYTES)
        fail("O arquivo pode ter até 25 MB");
      if (!isAllowedMime(input.mimeType)) fail("Tipo de arquivo não suportado");
      const membership = await getMembers(input.conversationId, ctx.user.id);
      if (!membership) fail("Você não participa desta conversa", "FORBIDDEN");
      const key = chatAttachmentKey(
        input.conversationId,
        input.fileName,
        input.mimeType
      );
      const upload = await presignUpload(
        key,
        input.mimeType,
        MAX_ATTACHMENT_BYTES
      );
      return { key, uploadUrl: upload.url, uploadFields: upload.fields };
    }),
});

const assistantRouter = router({
  summarize: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .mutation(async ({ input, ctx }) => {
      await enforceLimit(`assistant:${ctx.user.id}`, 5, 60_000);
      return summarizeConversation(input.conversationId, ctx.user.id);
    }),

  suggest: protectedProcedure
    .input(z.object({ conversationId: z.number().int().positive() }))
    .mutation(async ({ input, ctx }) => {
      await enforceLimit(`assistant:${ctx.user.id}`, 5, 60_000);
      return suggestReplies(input.conversationId, ctx.user.id);
    }),
});

const notificationsRouter = router({
  registerPushDevice: protectedProcedure
    .input(z.object({
      token: z.string().min(20).max(255).regex(/^(Expo|Exponent)PushToken\[[^\]]+\]$/),
      platform: z.enum(["android", "ios"]),
      deviceId: z.string().max(255).optional().nullable(),
    }))
    .mutation(({ input, ctx }) => registerPushDevice(ctx.user.id, input.token, input.platform, input.deviceId)),
  unregisterPushDevice: protectedProcedure
    .input(z.object({ token: z.string().min(20).max(255) }))
    .mutation(({ input, ctx }) => unregisterPushDevice(ctx.user.id, input.token)),
});

const clientConfigRouter = router({
  getMobileApiUrl: publicProcedure.query(() => getMobileApiUrl()),
});

const adminRouter = router({
  health: adminProcedure.query(() => getAdminHealth()),
  updateStatus: adminProcedure.query(() => getUpdateStatus()),
  updateHistory: adminProcedure.input(z.object({ limit: z.number().int().min(1).max(100).default(50) }).optional()).query(({ input }) => listUpdateJobs(input?.limit ?? 50)),
  updateJob: adminProcedure.input(z.object({ jobId: z.string().regex(/^[a-f0-9]{24}$/) })).query(({ input }) => getUpdateJob(input.jobId)),
  requestUpdate: adminProcedure.input(z.object({ type: z.enum(updateTypes), requestedVersion: z.string().trim().min(1).max(128).transform(validateUpdateRef) })).mutation(({ input, ctx }) => createUpdateJob(ctx.user.id, input.type, input.requestedVersion)),
  agentPoll: publicProcedure.query(({ ctx }) => {
    const token = typeof ctx.req.headers["x-update-agent-token"] === "string" ? ctx.req.headers["x-update-agent-token"] : "";
    if (!safeTokenEquals(token)) throw new Error("Agente não autenticado.");
    return agentPoll();
  }),
  agentHeartbeat: publicProcedure.query(({ ctx }) => {
    const token = typeof ctx.req.headers["x-update-agent-token"] === "string" ? ctx.req.headers["x-update-agent-token"] : "";
    if (!safeTokenEquals(token)) throw new Error("Agente não autenticado.");
    return agentHeartbeat();
  }),
  agentCallback: publicProcedure.input(z.object({ jobId: z.string().regex(/^[a-f0-9]{24}$/), status: z.enum(["running", "succeeded", "failed", "rolled_back"]), summary: z.string().max(1000).optional(), logs: z.string().max(8000).optional() })).mutation(({ input, ctx }) => {
    const token = typeof ctx.req.headers["x-update-agent-token"] === "string" ? ctx.req.headers["x-update-agent-token"] : "";
    if (!safeTokenEquals(token)) throw new Error("Agente não autenticado.");
    return agentCallback(input);
  }),
  metrics: adminProcedure.query(() => adminMetrics()),
  operationMetrics: adminProcedure.query(() => listOperationMetrics(7)),
  performance: adminProcedure.query(() => getAdminPerformance()),
  audit: adminProcedure.query(() => adminListAudit()),
  users: adminProcedure.input(z.object({ query: z.string().trim().max(80).optional() }).optional()).query(({ input }) => adminListUsers(input?.query ?? "")),
  userSessions: adminProcedure.input(z.object({ userId: z.number().int().positive() })).query(({ input }) => adminListUserSessions(input.userId)),
  suspensionHistory: adminProcedure.input(z.object({ userId: z.number().int().positive() })).query(({ input }) => adminListSuspensionHistory(input.userId)),
  revokeSession: adminProcedure.input(z.object({ userId: z.number().int().positive(), sessionId: z.string().regex(/^[a-f0-9]{24}$/) })).mutation(({ input, ctx }) => adminRevokeUserSession(ctx.user!.id, input.userId, input.sessionId)),
  revokeUserSessions: adminProcedure.input(z.object({ userId: z.number().int().positive() })).mutation(({ input, ctx }) => adminRevokeAllUserSessions(ctx.user!.id, input.userId)),
  setSuspension: adminProcedure.input(z.object({ userId: z.number().int().positive(), hours: z.number().int().min(1).max(720).nullable(), permanent: z.boolean().default(false), reason: z.string().trim().min(1).max(500) })).mutation(({ input, ctx }) => adminSetSuspension(ctx.user!.id, input.userId, input.hours, input.reason, input.permanent)),
  settings: adminProcedure.query(() => getAdminSettings()),
  updateSettings: adminProcedure
    .input(z.object({
      mobileApiUrl: z.string().trim().max(2048).optional(),
      smsGatewayUrl: z.string().trim().max(2048).optional(),
      smsApiKey: z.string().max(4096).optional(),
      smsMessageTemplate: z.string().trim().max(320).optional(),
      useEnvironmentSms: z.boolean().optional(),
    }))
    .mutation(({ input, ctx }) => updateAdminSettings(ctx.user!.id, input)),
  setRole: adminProcedure
    .input(
      z.object({
        userId: z.number().int().positive(),
        role: z.enum(["admin", "user"]),
      })
    )
    .mutation(({ input, ctx }) =>
      adminSetRole(ctx.user!.id, input.userId, input.role)
    ),
  channels: adminProcedure.query(() => adminListChannels()),
  reports: adminProcedure.input(z.object({ view: z.enum(["active", "snoozed", "all"]).default("active") }).optional()).query(({ input }) => adminListReports(input?.view ?? "active")),
  reportContext: adminProcedure.input(z.object({ reportId: z.number().int().positive() })).query(({ input }) => adminReportContext(input.reportId)),
  moderateReport: adminProcedure.input(z.object({ reportId: z.number().int().positive(), action: z.enum(["warn", "remove_content", "suspend"]), durationHours: z.number().int().min(1).max(720).optional(), reason: z.string().trim().max(500).optional() })).mutation(({ input, ctx }) => adminModerateReport(ctx.user!.id, input.reportId, input.action, input.durationHours, input.reason)),
  testSms: adminProcedure.input(z.object({ phone: z.string().trim().min(8).max(32), confirmed: z.literal(true) })).mutation(async ({ input, ctx }) => {
    await enforceLimit(`admin:sms-test:${ctx.user!.id}`, 3, 60 * 60 * 1000);
    const phone = normalizePhone(input.phone);
    if (!phone) throw new Error("Informe telefone válido em formato E.164");
    try {
      await sendSms(phone, renderSmsMessage(await getSmsMessageTemplate(), "123456"));
      await adminRecordAudit(ctx.user!.id, "diagnostic.smsTest", "O gateway aceitou um envio de teste").catch(() => undefined);
    } catch (error) {
      await adminRecordAudit(ctx.user!.id, "diagnostic.smsTest", "Falha ao enviar um SMS de teste").catch(() => undefined);
      throw error;
    }
    return { ok: true as const };
  }),
  testStoryStorage: adminProcedure.mutation(async ({ ctx }) => {
    const key = storyAttachmentKey(ctx.user!.id, "admin-diagnostic.png", "image/png");
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lQAAAABJRU5ErkJggg==", "base64");
    try {
      await putStoryMediaObject(key, png, "image/png");
      const object = await getStoryMediaObject(key, "image/png");
      if (!object.Body) throw new Error("Leitura de objeto vazio");
      const chunks: Buffer[] = [];
      for await (const chunk of object.Body as AsyncIterable<Uint8Array>) chunks.push(Buffer.from(chunk));
      const readback = Buffer.concat(chunks);
      if (!readback.equals(png) || object.ContentType !== "image/png") throw new Error("O conteúdo lido não corresponde ao teste");
      return { ok: true as const };
    } finally {
      await deletePrivateObject(key);
    }
  }),
  setReportStatus: adminProcedure
    .input(z.object({ reportId: z.number().int().positive(), status: z.enum(["open", "reviewing", "snoozed", "resolved", "dismissed"]) }))
    .mutation(({ input, ctx }) => adminSetReportStatus(ctx.user!.id, input.reportId, input.status)),
  seedDemo: adminProcedure.mutation(({ ctx }) => seedDemoData(ctx.user!.id)),
});

export const appRouter = router({
  system: systemRouter,
  clientConfig: clientConfigRouter,
  auth: authRouter,
  chat: chatRouter,
  topics: topicsRouter,
  folders: foldersRouter,
  files: filesRouter,
  assistant: assistantRouter,
  notifications: notificationsRouter,
  admin: adminRouter,
});

export type AppRouter = typeof appRouter;
