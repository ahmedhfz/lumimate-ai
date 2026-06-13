import { apiEndpoints } from "@lumimate/api-client";
import { tokenCategories } from "@lumimate/design";
import { AI_DAILY_USAGE_LIMITS, LUMIMATE_USER_ROLES } from "@lumimate/shared";
import { StatusBar } from "expo-status-bar";
import { StyleSheet, Text, View } from "react-native";

const importCheckSummary = [
  `Roles: ${LUMIMATE_USER_ROLES.join(", ")}`,
  `AI user limit: ${AI_DAILY_USAGE_LIMITS.user}`,
  `Design token categories: ${Object.keys(tokenCategories).join(", ")}`,
  `API contract sample: ${apiEndpoints.dashboardToday.method} ${apiEndpoints.dashboardToday.path}`,
];

export default function App() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>LumiMate Mobile</Text>
      <Text>Expo bootstrap hazır.</Text>
      <Text>Shared/design import testi başarılı.</Text>
      {importCheckSummary.map((item) => (
        <Text key={item} style={styles.detail}>
          {item}
        </Text>
      ))}
      <StatusBar style="auto" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#fff",
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  title: {
    fontSize: 24,
    fontWeight: "700",
    marginBottom: 12,
  },
  detail: {
    marginTop: 8,
    textAlign: "center",
  },
});
