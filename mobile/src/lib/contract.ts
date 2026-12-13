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
  email: string;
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

export type RegisterInput = {
  name: string;
  email: string;
  username: string;
  phone?: string;
  password: string;
};

const account = shape<Account>();
const publicUser = shape<PublicUser>();
const conversation = shape<ConversationSummary>();
const message = shape<MessageView>();
const messagePage = shape<MessagePage>();
const conversationHeader = shape<ConversationHeader>();

const email = z.string().trim().toLowerCase().email().max(320);
const password = z.string().min(8).max(128);
const conversationId = z.number().int().positive();
const username = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(24)
  .regex(/^[a-z0-9._]+$/);

export const mobileContract = t.router({
  auth: t.router({
    me: query(z.void(), account.nullable()),
    login: mutation(
      z.object({ email, password: z.string().min(1).max(128) }),
      z.object({ user: account, token: z.string() })
    ),
    register: mutation(
      z.object({
        name: z.string().trim().min(2).max(80),
        email,
        username,
        phone: z
          .string()
          .trim()
          .min(8)
          .max(24)
          .regex(/^[+0-9() .-]+$/)
          .optional(),
        password,
      }),
      z.object({ user: account, recoveryCode: z.string(), token: z.string() })
    ),
    logout: mutation(z.void(), z.object({ success: z.literal(true) })),
    recover: mutation(
      z.object({ email, recoveryCode: z.string().min(4), newPassword: password }),
      z.object({ recoveryCode: z.string() })
    ),
  }),
  chat: t.router({
    conversations: query(z.void(), z.array(conversation)),
    searchUsers: query(z.object({ query: z.string().max(80).optional() }), z.array(publicUser)),
    startDirect: mutation(z.object({ peerId: z.number().int().positive() }), z.object({ conversationId })),
    header: query(z.object({ conversationId }), conversationHeader),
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
    markRead: mutation(z.object({ conversationId }), z.object({ ok: z.literal(true) })),
  }),
});

export type MobileRouter = typeof mobileContract;
