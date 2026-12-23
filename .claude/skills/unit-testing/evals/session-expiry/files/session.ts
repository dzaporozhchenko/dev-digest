export interface Session {
  id: string;
  issuedAt: number;
  ttlMs: number;
}

export function createSession(ttlMs: number): Session {
  return { id: `s_${Math.random().toString(36).slice(2, 10)}`, issuedAt: Date.now(), ttlMs };
}

export function isExpired(session: Session): boolean {
  return Date.now() >= session.issuedAt + session.ttlMs;
}

export function remainingMs(session: Session): number {
  return Math.max(0, session.issuedAt + session.ttlMs - Date.now());
}
