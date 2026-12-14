import { describe, expect, it } from "vitest";
import type { MessageView } from "./service";
import { projectExportMessage } from "./data-export";

const baseMessage: MessageView = {
  id: 42,
  conversationId: 7,
  senderId: 19,
  senderName: "Participante",
  senderAvatar: "https://avatar.example/private.jpg?signature=secret",
  kind: "text",
  body: "Olá",
  poll: null,
  attachmentName: null,
  attachmentMime: null,
  attachmentSize: null,
  durationSec: null,
  replyTo: null,
  forwardedFromTitle: null,
  pinned: false,
  edited: false,
  deleted: false,
  createdAt: "2026-01-02T03:04:05.000Z",
  expiresAt: null,
  reactions: [{ emoji: "👍", count: 2, mine: true }],
  mine: false,
  readByPeer: true,
};

describe("account data export projection", () => {
  it("includes visible message text but not internal IDs, avatars, or peer read receipts", () => {
    const projected = projectExportMessage(baseMessage);
    const json = JSON.stringify(projected);

    expect(projected).toMatchObject({
      sentAt: baseMessage.createdAt,
      fromYou: false,
      senderName: "Participante",
      kind: "text",
      text: "Olá",
      reactions: [{ emoji: "👍", count: 2, mine: true }],
    });
    expect(json).not.toContain("conversationId");
    expect(json).not.toContain("senderId");
    expect(json).not.toContain("signature=secret");
    expect(json).not.toContain("readByPeer");
  });

  it("omits attachment contents and all attachment metadata while preserving a caption", () => {
    const projected = projectExportMessage({
      ...baseMessage,
      kind: "file",
      body: "Comprovante",
      attachmentName: "private-document.pdf",
      attachmentMime: "application/pdf",
      attachmentSize: 9876,
    });
    const json = JSON.stringify(projected);

    expect(projected).toMatchObject({
      kind: "file",
      text: "Comprovante",
      attachmentOmitted: true,
    });
    expect(json).not.toContain("private-document.pdf");
    expect(json).not.toContain("application/pdf");
    expect(json).not.toContain("9876");
    expect(json).not.toContain("attachmentKey");
    expect(json).not.toContain("url");
  });

  it("does not export deleted messages or system events", () => {
    expect(
      projectExportMessage({ ...baseMessage, deleted: true, body: "apagada" })
    ).toBeNull();
    expect(
      projectExportMessage({ ...baseMessage, kind: "system", body: "evento" })
    ).toBeNull();
  });

  it("exports aggregate poll results without option IDs or voter identities", () => {
    const projected = projectExportMessage({
      ...baseMessage,
      kind: "poll",
      poll: {
        options: [
          {
            id: 1001,
            label: "Sim",
            voteCount: 3,
            voters: [{ userId: 88, name: "Outra Pessoa" }],
          },
          { id: 1002, label: "Não", voteCount: 1, voters: [] },
        ],
        totalVotes: 4,
        myOptionId: 1001,
        closedAt: null,
      },
    });
    const json = JSON.stringify(projected);

    expect(projected).toMatchObject({
      poll: {
        options: [
          { label: "Sim", voteCount: 3 },
          { label: "Não", voteCount: 1 },
        ],
        totalVotes: 4,
        myChoice: "Sim",
      },
    });
    expect(json).not.toContain("userId");
    expect(json).not.toContain("Outra Pessoa");
    expect(json).not.toContain("1001");
    expect(json).not.toContain("voters");
  });
});
