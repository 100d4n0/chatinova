import { describe, expect, it } from "vitest";
import {
  canEndGroupCall,
  createParticipantToken,
  GROUP_CALL_TOKEN_TTL_SECONDS,
  participantIdentityForUser,
} from "./group-calls";

type TokenPayload = {
  iss: string;
  sub: string;
  exp: number;
  nbf: number;
  name: string;
  video: {
    room: string;
    roomJoin: boolean;
    canPublish: boolean;
    canSubscribe: boolean;
    canPublishData: boolean;
  };
};

function decodePayload(token: string): TokenPayload {
  const payload = token.split(".")[1];
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as TokenPayload;
}

describe("group call tokens", () => {
  it("emits a short-lived room-scoped JWT without PII in the participant identity", async () => {
    const config = { apiKey: "unit-test-key", apiSecret: "unit-test-secret-that-is-never-shipped" };
    const userId = 731;
    const roomName = "nxg_randomOpaqueRoom";
    const token = await createParticipantToken(config, { userId, roomName, displayName: "Pessoa de teste" });
    const claims = decodePayload(token);

    expect(claims.iss).toBe(config.apiKey);
    expect(claims.sub).toBe(participantIdentityForUser(userId, config.apiSecret));
    expect(claims.sub).not.toContain(String(userId));
    expect(claims.video).toMatchObject({
      room: roomName,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });
    expect(claims.exp - claims.nbf).toBeGreaterThan(0);
    expect(claims.exp - claims.nbf).toBeLessThanOrEqual(GROUP_CALL_TOKEN_TTL_SECONDS);
    expect(JSON.stringify(claims)).not.toContain(config.apiSecret);
  });

  it("lets only the initiator or a group admin end a call for everyone", () => {
    expect(canEndGroupCall(9, 9, "member")).toBe(true);
    expect(canEndGroupCall(10, 9, "member")).toBe(false);
    expect(canEndGroupCall(10, 9, "admin")).toBe(true);
    expect(canEndGroupCall(10, 9, "owner")).toBe(true);
  });
});
