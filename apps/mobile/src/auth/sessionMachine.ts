export type SessionTransition<T> =
  | { phase: "signed_out"; session: null }
  | { phase: "signed_in"; session: T }
  | { phase: "error"; session: null; error: unknown };

export class SessionEpochGuard {
  private epoch = 0;

  begin() {
    this.epoch += 1;
    return this.epoch;
  }

  invalidate() {
    this.epoch += 1;
  }

  isCurrent(epoch: number) {
    return this.epoch === epoch;
  }
}

export async function runSessionTransition<T>({
  guard,
  session,
  bootstrap,
  isBootstrapped,
  onBootstrapping,
  onCommit,
}: {
  guard: SessionEpochGuard;
  session: T | null;
  bootstrap: (session: T) => Promise<void>;
  isBootstrapped?: (session: T) => boolean;
  onBootstrapping: () => void;
  onCommit: (transition: SessionTransition<T>) => void;
}) {
  const epoch = guard.begin();

  if (!session) {
    if (guard.isCurrent(epoch)) onCommit({ phase: "signed_out", session: null });
    return;
  }

  // Token refresh gibi aynı kullanıcı event'leri signed-in ekranı bootstrapping'e düşürmez.
  if (isBootstrapped?.(session)) {
    if (guard.isCurrent(epoch)) onCommit({ phase: "signed_in", session });
    return;
  }

  onBootstrapping();
  try {
    await bootstrap(session);
    if (guard.isCurrent(epoch)) onCommit({ phase: "signed_in", session });
  } catch (error) {
    if (guard.isCurrent(epoch)) onCommit({ phase: "error", session: null, error });
  }
}
