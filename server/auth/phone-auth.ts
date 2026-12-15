export type PhoneAccountVerification = {
  phone: string | null;
  phoneVerifiedAt: Date | null;
};

export function isVerifiedPhoneAccount(
  account: PhoneAccountVerification
): boolean {
  return (
    typeof account.phone === "string" &&
    account.phone.trim().length > 0 &&
    account.phoneVerifiedAt != null
  );
}

export function isUnverifiedPhoneAccountCandidate(
  account: PhoneAccountVerification | null | undefined
): boolean {
  return Boolean(
    account &&
      (account.phoneVerifiedAt == null ||
        account.phone == null ||
        account.phone.trim().length === 0)
  );
}

export function newPhoneAccountRole(input: {
  totalUsers: number;
  administratorCount: number;
  isBootstrapPhone: boolean;
}): "admin" | "user" {
  if (input.totalUsers === 0) return "admin";
  if (input.isBootstrapPhone && input.administratorCount === 0) return "admin";
  return "user";
}
