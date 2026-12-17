import { initTRPC } from "@trpc/server";
import superjson from "superjson";
import { z } from "zod";

/**
 * Contrato de tipos do backend usado pelo app Android.
 *
 * Este módulo nunca é executado no aparelho: `api.ts` o importa apenas como tipo,
 * então o Metro remove o código do bundle. Manter o contrato aqui evita arrastar
 * Express, Drizzle e MySQL para o grafo de tipos do app nativo, ao mesmo tempo em
 * que elimina os `any` do cliente.
 *
 * Ao adicionar uma procedure no servidor (`server/routers.ts`), replique-a abaixo;
 * o README explica como manter os dois lados sincronizados.
 */

const t = initTRPC.create({ transformer: superjson });
type AnySchema = z.ZodTypeAny;

const notExecuted = () => {
  throw new Error("Contrato somente de tipos: este código não deve rodar no aplicativo.");
};

function query<In extends AnySchema, Out extends AnySchema>(input: In, output: Out) {
  return t.procedure.input(input).output(output).query(notExecuted);
}

function mutation<In extends AnySchema, Out extends AnySchema>(input: In, output: Out) {
  return t.procedure.input(input).output(output).mutation(notExecuted);
}

const shape = <T>() => z.custom<T>(() => true);

export type Account = {
  id: number;
  name: string | null;
  username: string;
  phone: string | null;
  phoneVerifiedAt: Date | null;
  avatarUrl: string | null;
  bio: string | null;
  role: string;
  online: boolean;
  lastSeenLabel: string;
  createdAt: Date;
};

export type PublicUser = {
  id: number;
  name: string | null;
  username: string;
  avatarUrl: string | null;
  bio: string | null;
  online: boolean;
  lastSeenLabel: string;
};

export type MemberRole = "owner" | "admin" | "member";

export type ConversationSummary = {
  id: number;
  kind: "direct" | "group" | "channel";
  title: string;
  description: string | null;
  avatarUrl: string | null;
  role: MemberRole;
  archived: boolean;
  muted: boolean;
  unread: number;
  memberCount: number;
  pinnedCount: number;
  inviteCode: string | null;
  lastMessageAt: string;
  peer: PublicUser | null;
  lastMessage: {
    id: number;
    preview: string;
    senderId: number | null;
    senderName: string | null;
    kind: string;
    createdAt: string;
    deleted: boolean;
  } | null;
};

export type MessageView = {
  id: number;
  conversationId: number;
  senderId: number | null;
  senderName: string | null;
  senderAvatar: string | null;
  kind: "text" | "image" | "video" | "file" | "audio" | "system";
  body: string | null;
  attachmentName: string | null;
  attachmentMime: string | null;
  attachmentSize: number | null;
  durationSec: number | null;
  replyTo: { id: number; body: string; senderName: string | null } | null;
  forwardedFromTitle: string | null;
  pinned: boolean;
  edited: boolean;
  deleted: boolean;
  createdAt: string;
  reactions: { emoji: string; count: number; mine: boolean }[];
  mine: boolean;
};

export type MessagePage = { messages: MessageView[]; hasMore: boolean };

export type CallHistoryItem = {
  id: string;
  conversationId: number;
  mode: "audio" | "video";
  status: "ringing" | "accepted" | "declined" | "ended" | "missed";
  direction: "incoming" | "outgoing";
  createdAt: Date;
  updatedAt: Date;
  peer: PublicUser | null;
};

export type ConversationHeader = {
  conversation: {
    id: number;
    kind: "direct" | "group" | "channel";
    title: string;
    description: string | null;
    avatarUrl: string | null;
    inviteCode: string | null;
    role: MemberRole;
    memberCount: number;
    muted: boolean;
    archived: boolean;
  };
  peer: PublicUser | null;
  pinned: { id: number; preview: string; kind: string }[];
};

const account = shape<Account>();
const publicUser = shape<PublicUser>();
const conversation = shape<ConversationSummary>();
const message = shape<MessageView>();
const messagePage = shape<MessagePage>();
const callHistoryItem = shape<CallHistoryItem>();
const conversationHeader = shape<ConversationHeader>();

const conversationId = z.number().int().positive();
const username = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(24)
  .regex(/^[a-z0-9._]+$/);

export const mobileContract = t.router({
  clientConfig: t.router({
    getMobileApiUrl: query(z.void(), z.string().nullable()),
  }),
  auth: t.router({
    me: query(z.void(), account.nullable()),
    requestOtp: mutation(
      z.object({ phone: z.string().trim().min(1).max(32) }),
      z.object({ sent: z.boolean(), retryAfterSeconds: z.number().int().nonnegative() })
    ),
    verifyOtp: mutation(
      z.object({
        phone: z.string().trim().min(1).max(32),
        code: z.string().regex(/^\d{6}$/),
        name: z.string().trim().min(2).max(80).optional(),
      }),
      z.object({ token: z.string(), needsName: z.boolean() })
    ),
    logout: mutation(z.void(), z.object({ success: z.literal(true) })),
  }),
  chat: t.router({
    conversations: query(z.void(), z.array(conversation)),
    searchUsers: query(z.object({ query: z.string().max(80).optional() }), z.array(publicUser)),
    startDirect: mutation(z.object({ peerId: z.number().int().positive() }), z.object({ conversationId })),
    header: query(z.object({ conversationId }), conversationHeader),
    callHistory: query(
      z.object({ conversationId, limit: z.number().int().min(1).max(100).default(30) }),
      z.array(callHistoryItem),
    ),
    messages: query(
      z.object({
        conversationId,
        beforeId: z.number().int().positive().optional(),
        limit: z.number().int().min(1).max(100).optional(),
      }),
      messagePage
    ),
    send: mutation(
      z.object({
        conversationId,
        body: z.string().max(4000).optional().nullable(),
        kind: z.enum(["text", "image", "video", "file", "audio"]).optional(),
      }),
      message
    ),
    react: mutation(
      z.object({ messageId: z.number().int().positive(), emoji: z.string().min(1).max(8) }),
      z.object({ active: z.boolean() })
    ),
    markRead: mutation(z.object({ conversationId }), z.object({ ok: z.literal(true) })),
  }),
});

export type MobileRouter = typeof mobileContract;
