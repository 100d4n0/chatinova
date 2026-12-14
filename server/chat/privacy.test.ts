import { describe, expect, it } from "vitest";
import {
  displayNameForViewer,
  hasPhoneFallbackName,
  HIDDEN_PHONE_DISPLAY_NAME,
  type DisplayIdentity,
} from "./privacy";

const account: DisplayIdentity = {
  id: 2,
  name: "+5511999991234",
  username: "@user002",
  phone: "+5511999991234",
  hidePhoneFromNonContacts: true,
};

describe("phone privacy projection", () => {
  it("recognizes a verified phone used as the display-name fallback", () => {
    expect(hasPhoneFallbackName(account)).toBe(true);
  });

  it("shows the phone fallback when the preference is off", () => {
    expect(
      displayNameForViewer(
        { ...account, hidePhoneFromNonContacts: false },
        1,
        new Set()
      )
    ).toBe(account.phone);
  });

  it("shows a generic label to a non-contact when hiding is enabled", () => {
    expect(displayNameForViewer(account, 1, new Set())).toBe(
      HIDDEN_PHONE_DISPLAY_NAME
    );
  });

  it("shows the phone fallback to a direct contact", () => {
    expect(displayNameForViewer(account, 1, new Set([account.id]))).toBe(
      account.phone
    );
  });

  it("keeps a name chosen by the account owner visible", () => {
    expect(
      displayNameForViewer({ ...account, name: "Maria Silva" }, 1, new Set())
    ).toBe("Maria Silva");
  });
});
