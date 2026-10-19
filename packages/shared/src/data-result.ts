export type DataResult<T> =
  | { status: "ready"; data: T }
  | { status: "incomplete"; reason: string }
  | { status: "error"; error: string };

export type MutationResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };
