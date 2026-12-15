export function calculateAudioDurationSeconds(
  startedAtMs: number | null,
  statusDurationMs: number,
  stoppedAtMs: number,
): number {
  const elapsedMs = startedAtMs === null ? 0 : Math.max(0, stoppedAtMs - startedAtMs);
  const safeStatusMs = Number.isFinite(statusDurationMs) ? Math.max(0, statusDurationMs) : 0;
  return Math.min(3600, Math.max(1, Math.ceil(Math.max(elapsedMs, safeStatusMs) / 1000)));
}
