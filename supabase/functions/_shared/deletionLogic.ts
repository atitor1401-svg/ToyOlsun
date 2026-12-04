// Pure rules of the file-deletion queue (unit-tested).
export const MAX_DELETE_ATTEMPTS = 10;

export function jobResult(attempts: number, error: string | null, now = Date.now()) {
  if (!error) return { status: 'done' as const, last_error: null, next_attempt_at: null };
  if (attempts >= MAX_DELETE_ATTEMPTS) return { status: 'failed' as const, last_error: error, next_attempt_at: null };
  const seconds = Math.min(6 * 60 * 60, 60 * 2 ** (attempts - 1)); // 1, 2, 4 ... minutes, at most 6 h
  return { status: 'pending' as const, last_error: error, next_attempt_at: new Date(now + seconds * 1000).toISOString() };
}
