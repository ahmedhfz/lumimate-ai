import type { Session, User } from "@supabase/supabase-js";
import { createContext, type PropsWithChildren, useContext, useEffect, useMemo, useState } from "react";
import { supabase, supabaseConfigError } from "../lib/supabase";
import { getSafeAuthErrorMessage } from "./authErrors";

type AuthContextValue = {
  bootstrapError: string | null;
  configError: string | null;
  loading: boolean;
  session: Session | null;
  user: User | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  signUp: (displayName: string, email: string, password: string) => Promise<string>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

async function bootstrapUser() {
  const { error } = await supabase.rpc("bootstrap_user");
  if (error) throw error;
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);

  async function applySession(nextSession: Session | null) {
    setBootstrapError(null);

    if (!nextSession) {
      setSession(null);
      return;
    }

    try {
      await bootstrapUser();
      setSession(nextSession);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Kullanici hazirlanamadi.";
      setSession(null);
      setBootstrapError(message);
      throw new Error(message);
    }
  }

  useEffect(() => {
    let active = true;

    async function restoreSession() {
      if (supabaseConfigError) {
        setLoading(false);
        return;
      }

      const { data, error } = await supabase.auth.getSession();

      if (!active) return;

      if (error) {
        setBootstrapError(getSafeAuthErrorMessage(error));
        setLoading(false);
        return;
      }

      try {
        await applySession(data.session);
      } catch {
        // Hata state'i applySession icinde set ediliyor; dashboard state'e gecilmez.
      }

      if (active) {
        setLoading(false);
      }
    }

    void restoreSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      void applySession(nextSession).catch(() => undefined);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      bootstrapError,
      configError: supabaseConfigError,
      loading,
      session,
      user: session?.user ?? null,
      async signIn(email, password) {
        if (supabaseConfigError) throw new Error(supabaseConfigError);

        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw new Error(getSafeAuthErrorMessage(error));

        await applySession(data.session);
      },
      async signOut() {
        const { error } = await supabase.auth.signOut();
        if (error) throw new Error(getSafeAuthErrorMessage(error));

        setSession(null);
        setBootstrapError(null);
      },
      async signUp(displayName, email, password) {
        if (supabaseConfigError) throw new Error(supabaseConfigError);

        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: {
              display_name: displayName,
            },
          },
        });

        if (error) throw new Error(getSafeAuthErrorMessage(error));

        if (data.session) {
          await applySession(data.session);
          return "Hesap olusturuldu.";
        }

        return "Hesap olusturuldu. Devam etmek icin e-posta dogrulamani tamamla.";
      },
    }),
    [bootstrapError, loading, session],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider.");
  }

  return context;
}
