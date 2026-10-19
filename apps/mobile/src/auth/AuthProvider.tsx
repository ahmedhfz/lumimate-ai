import type { Session, User } from "@supabase/supabase-js";
import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { supabase, supabaseConfigError } from "../lib/supabase";
import { getSafeAuthErrorMessage } from "./authErrors";
import { runSessionTransition, SessionEpochGuard } from "./sessionMachine";

type AuthPhase = "initializing" | "bootstrapping" | "signed_in" | "signed_out" | "error";

type AuthContextValue = {
  bootstrapError: string | null;
  configError: string | null;
  loading: boolean;
  phase: AuthPhase;
  session: Session | null;
  user: User | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  signUp: (displayName: string, email: string, password: string) => Promise<string>;
};

type AuthState = {
  phase: AuthPhase;
  session: Session | null;
  error: string | null;
};

const AuthContext = createContext<AuthContextValue | null>(null);

async function bootstrapUser() {
  const { error } = await supabase.rpc("bootstrap_user");
  if (error) throw error;
}

function getBootstrapMessage(error: unknown) {
  return error instanceof Error ? error.message : "Kullanıcı hazırlanamadı.";
}

export function AuthProvider({ children }: PropsWithChildren) {
  const guard = useRef(new SessionEpochGuard());
  const bootstrappedUserId = useRef<string | null>(null);
  const bootstrapInFlight = useRef<{ userId: string; promise: Promise<void> } | null>(null);
  const [state, setState] = useState<AuthState>({
    phase: supabaseConfigError ? "error" : "initializing",
    session: null,
    error: supabaseConfigError,
  });

  const bootstrapSessionOnce = useCallback(async (nextSession: Session) => {
    const userId = nextSession.user.id;
    if (bootstrappedUserId.current === userId) return;

    if (bootstrapInFlight.current?.userId !== userId) {
      const promise = bootstrapUser();
      bootstrapInFlight.current = { userId, promise };
    }

    const inFlight = bootstrapInFlight.current;
    if (!inFlight || inFlight.userId !== userId) return;

    try {
      await inFlight.promise;
      bootstrappedUserId.current = userId;
    } finally {
      if (bootstrapInFlight.current === inFlight) bootstrapInFlight.current = null;
    }
  }, []);

  const applySession = useCallback(
    async (nextSession: Session | null) => {
      if (!nextSession) {
        bootstrappedUserId.current = null;
        bootstrapInFlight.current = null;
      }

      await runSessionTransition({
        guard: guard.current,
        session: nextSession,
        bootstrap: bootstrapSessionOnce,
        isBootstrapped: (session) => bootstrappedUserId.current === session.user.id,
        onBootstrapping: () => setState({ phase: "bootstrapping", session: null, error: null }),
        onCommit: (transition) => {
          if (transition.phase === "signed_in") {
            setState({ phase: "signed_in", session: transition.session, error: null });
          } else if (transition.phase === "signed_out") {
            setState({ phase: "signed_out", session: null, error: null });
          } else {
            setState({ phase: "error", session: null, error: getBootstrapMessage(transition.error) });
          }
        },
      });
    },
    [bootstrapSessionOnce],
  );

  useEffect(() => {
    if (supabaseConfigError) return;
    const sessionGuard = guard.current;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      // Auth callback içinde yeni Supabase çağrısı yapmak kilitlenebilir; geçiş event kuyruğu dışında yürür.
      const timer = setTimeout(() => {
        timers.delete(timer);
        void applySession(nextSession);
      }, 0);
      timers.add(timer);
    });

    return () => {
      sessionGuard.invalidate();
      for (const timer of timers) clearTimeout(timer);
      subscription.unsubscribe();
    };
  }, [applySession]);

  const value = useMemo<AuthContextValue>(
    () => ({
      bootstrapError: state.error,
      configError: supabaseConfigError,
      loading: state.phase === "initializing" || state.phase === "bootstrapping",
      phase: state.phase,
      session: state.session,
      user: state.session?.user ?? null,
      async signIn(email, password) {
        if (supabaseConfigError) throw new Error(supabaseConfigError);
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw new Error(getSafeAuthErrorMessage(error));
        // Session state yalnızca onAuthStateChange event'i ile uygulanır.
      },
      async signOut() {
        guard.current.invalidate();
        const { error } = await supabase.auth.signOut();
        if (error) {
          const message = getSafeAuthErrorMessage(error);
          setState((current) => ({
            ...current,
            phase: current.session ? "signed_in" : "error",
            error: message,
          }));
          throw new Error(message);
        }

        bootstrappedUserId.current = null;
        bootstrapInFlight.current = null;
        setState({ phase: "signed_out", session: null, error: null });
      },
      async signUp(displayName, email, password) {
        if (supabaseConfigError) throw new Error(supabaseConfigError);
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { display_name: displayName } },
        });
        if (error) throw new Error(getSafeAuthErrorMessage(error));

        return data.session
          ? "Hesap oluşturuldu."
          : "Hesap oluşturuldu. Devam etmek için e-posta doğrulamanı tamamla.";
      },
    }),
    [state],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider.");
  return context;
}
