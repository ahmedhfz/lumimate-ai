import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, SafeAreaView, StyleSheet, Text, View } from "react-native";
import { AuthProvider, useAuth } from "./src/auth/AuthProvider";
import { AuthScreen } from "./src/screens/AuthScreen";
import { TodayScreen } from "./src/screens/TodayScreen";

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
      <StatusBar style="auto" />
    </AuthProvider>
  );
}

function AppContent() {
  const { loading, session } = useAuth();

  return (
    <SafeAreaView style={styles.safeArea}>
      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator color="#111827" />
          <Text style={styles.loadingText}>Oturum kontrol ediliyor...</Text>
        </View>
      ) : session ? (
        <TodayScreen />
      ) : (
        <AuthScreen />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  loading: {
    alignItems: "center",
    flex: 1,
    gap: 12,
    justifyContent: "center",
    padding: 24,
  },
  loadingText: {
    color: "#4B5563",
    fontSize: 14,
  },
  safeArea: {
    backgroundColor: "#FFFFFF",
    flex: 1,
  },
});
