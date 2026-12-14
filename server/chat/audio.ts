export function assertValidAudioDuration(kind: string, durationSec: number | null | undefined): void {
  if (kind !== "audio") return;
  if (durationSec === null || durationSec === undefined || !Number.isSafeInteger(durationSec) || durationSec < 1 || durationSec > 3600) {
    throw new Error("A duração do áudio deve estar entre 1 segundo e 1 hora");
  }
}
