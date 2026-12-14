const AUDIO_RECORDING_MIME_PREFERENCES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4;codecs=mp4a.40.2",
  "audio/mp4",
  "audio/ogg;codecs=opus",
  "audio/ogg",
] as const;

const AUDIO_EXTENSIONS: Record<string, string> = {
  "audio/webm": "webm",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/mpeg": "mp3",
  "audio/3gpp": "3gp",
};

export function chooseAudioRecordingMimeType(isSupported: (mimeType: string) => boolean): string | undefined {
  return AUDIO_RECORDING_MIME_PREFERENCES.find(isSupported);
}

export function normalizeAudioMimeType(mimeType: string): string {
  return mimeType.split(";", 1)[0]?.trim().toLowerCase() ?? "";
}

export function audioFileExtension(mimeType: string): string {
  return AUDIO_EXTENSIONS[normalizeAudioMimeType(mimeType)] ?? "bin";
}

export function audioDurationSeconds(startedAtMs: number, stoppedAtMs: number): number {
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(stoppedAtMs)) return 1;
  return Math.max(1, Math.round((stoppedAtMs - startedAtMs) / 1000));
}
