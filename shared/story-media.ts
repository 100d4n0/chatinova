export const SUPPORTED_STORY_MEDIA_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/webm",
] as const;

const supportedMimeTypes = new Set<string>(SUPPORTED_STORY_MEDIA_MIME_TYPES);

export function normalizeStoryMediaMimeType(mimeType: string): string {
  const normalized = mimeType.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  return normalized === "image/jpg" ? "image/jpeg" : normalized;
}

export function isSupportedStoryMediaMimeType(mimeType: string): boolean {
  return supportedMimeTypes.has(normalizeStoryMediaMimeType(mimeType));
}
