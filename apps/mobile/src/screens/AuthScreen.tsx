import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useAuth } from "../auth/AuthProvider";

type Mode = "login" | "signup";

export function AuthScreen() {
  const { bootstrapError, configError, signIn, signUp } = useAuth();
  const [mode, setMode] = useState<Mode>("login");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit() {
    setMessage(null);

    if (!email.trim() || !password) {
      setMessage("E-posta ve sifre gerekli.");
      return;
    }

    if (mode === "signup" && !displayName.trim()) {
      setMessage("Ad soyad gerekli.");
      return;
    }

    setSubmitting(true);

    try {
      if (mode === "login") {
        await signIn(email.trim(), password);
      } else {
        const result = await signUp(displayName.trim(), email.trim(), password);
        setMessage(result);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Islem tamamlanamadi.");
    } finally {
      setSubmitting(false);
    }
  }

  // Klavye alanını iOS'ta ScrollView inset'i, Android'de (edge-to-edge) KAV padding'i açar; KAV iOS'ta kapalı, ikisi birlikte çalışmaz.
  return (
    <KeyboardAvoidingView behavior="padding" enabled={Platform.OS === "android"} style={styles.screen}>
      <ScrollView
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={styles.container}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <Text style={styles.eyebrow}>LumiMate AI Mobile</Text>
          <Text style={styles.title}>{mode === "login" ? "Giris yap" : "Hesap olustur"}</Text>
          <Text style={styles.subtitle}>Mobile M8, Supabase email/sifre oturumunu kullanir.</Text>
        </View>

        <View style={styles.switcher}>
          <ModeButton active={mode === "login"} label="Giris" onPress={() => setMode("login")} />
          <ModeButton active={mode === "signup"} label="Kayit" onPress={() => setMode("signup")} />
        </View>

        {mode === "signup" ? (
          <TextInput
            autoCapitalize="words"
            editable={!submitting && !configError}
            onChangeText={setDisplayName}
            placeholder="Ad soyad"
            style={styles.input}
            value={displayName}
          />
        ) : null}

        <TextInput
          autoCapitalize="none"
          autoComplete="email"
          editable={!submitting && !configError}
          keyboardType="email-address"
          onChangeText={setEmail}
          placeholder="E-posta"
          style={styles.input}
          value={email}
        />

        <TextInput
          autoCapitalize="none"
          editable={!submitting && !configError}
          onChangeText={setPassword}
          placeholder="Sifre"
          secureTextEntry
          style={styles.input}
          value={password}
        />

        {configError ? <Text style={styles.error}>{configError}</Text> : null}
        {bootstrapError ? <Text style={styles.error}>{bootstrapError}</Text> : null}
        {message ? <Text style={styles.message}>{message}</Text> : null}

        <Pressable
          accessibilityRole="button"
          disabled={submitting || Boolean(configError)}
          onPress={handleSubmit}
          style={[styles.primaryButton, (submitting || configError) && styles.disabledButton]}
        >
          {submitting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.primaryButtonText}>{mode === "login" ? "Giris yap" : "Kayit ol"}</Text>
          )}
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

type ModeButtonProps = {
  active: boolean;
  label: string;
  onPress: () => void;
};

function ModeButton({ active, label, onPress }: ModeButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.modeButton, active && styles.activeModeButton]}
    >
      <Text style={[styles.modeButtonText, active && styles.activeModeButtonText]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  activeModeButton: {
    backgroundColor: "#111827",
  },
  activeModeButtonText: {
    color: "#FFFFFF",
  },
  container: {
    alignSelf: "center",
    flexGrow: 1,
    gap: 14,
    justifyContent: "center",
    maxWidth: 480,
    padding: 24,
    width: "100%",
  },
  disabledButton: {
    opacity: 0.55,
  },
  error: {
    color: "#B91C1C",
    fontSize: 13,
    lineHeight: 19,
  },
  eyebrow: {
    color: "#6B7280",
    fontSize: 13,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  header: {
    gap: 6,
    marginBottom: 10,
  },
  input: {
    borderColor: "#D1D5DB",
    borderRadius: 8,
    borderWidth: 1,
    color: "#111827",
    fontSize: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  message: {
    color: "#374151",
    fontSize: 13,
    lineHeight: 19,
  },
  modeButton: {
    alignItems: "center",
    borderRadius: 8,
    flex: 1,
    justifyContent: "center",
    minHeight: 44,
    minWidth: 44,
    paddingVertical: 10,
  },
  modeButtonText: {
    color: "#374151",
    fontSize: 14,
    fontWeight: "700",
  },
  primaryButton: {
    alignItems: "center",
    backgroundColor: "#111827",
    borderRadius: 8,
    minHeight: 48,
    justifyContent: "center",
  },
  primaryButtonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "700",
  },
  screen: {
    flex: 1,
  },
  subtitle: {
    color: "#4B5563",
    fontSize: 15,
    lineHeight: 22,
  },
  switcher: {
    backgroundColor: "#F3F4F6",
    borderRadius: 8,
    flexDirection: "row",
    padding: 4,
  },
  title: {
    color: "#111827",
    fontSize: 28,
    fontWeight: "700",
  },
});
