export interface LoginDisplayNameInput {
  currentName: string | null | undefined;
  username: string;
  phone: string;
  requestedName?: string | null;
}

export interface LoginDisplayNameResult {
  name: string;
  needsName: boolean;
}

export function resolveLoginDisplayName({
  currentName,
  username,
  phone,
  requestedName,
}: LoginDisplayNameInput): LoginDisplayNameResult {
  const chosenName = requestedName?.trim();
  const generatedName = `Usuário ${username.slice(1, 7)}`;
  const isFallbackName =
    !currentName?.trim() || currentName === phone || currentName === generatedName;

  if (chosenName) return { name: chosenName, needsName: false };
  if (isFallbackName) return { name: phone, needsName: true };
  return { name: currentName!, needsName: false };
}
