import { apiEndpoints } from "@lumimate/api-client";
import { tokenCategories } from "@lumimate/design";
import { AI_DAILY_USAGE_LIMITS, LUMIMATE_USER_ROLES } from "@lumimate/shared";
import { StatusBar } from "expo-status-bar";
import { useMemo, useState } from "react";
import { Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from "react-native";
import {
  initialMobileScreenKey,
  mobileScreens,
  type MobileScreenDefinition,
  type MobileScreenKey,
} from "./src/navigation/mobileScreens";
import { PlaceholderScreen } from "./src/screens/PlaceholderScreen";

const importCheckSummary = [
  `Roles: ${LUMIMATE_USER_ROLES.join(", ")}`,
  `AI user limit: ${AI_DAILY_USAGE_LIMITS.user}`,
  `Design token categories: ${Object.keys(tokenCategories).join(", ")}`,
  `API contract sample: ${apiEndpoints.dashboardToday.method} ${apiEndpoints.dashboardToday.path}`,
];

export default function App() {
  const [activeScreenKey, setActiveScreenKey] = useState<MobileScreenKey>(initialMobileScreenKey);

  const activeScreen = useMemo(
    () => mobileScreens.find((screen) => screen.key === activeScreenKey) ?? mobileScreens[0],
    [activeScreenKey],
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.header}>
          <Text style={styles.eyebrow}>LumiMate Mobile</Text>
          <Text style={styles.title}>Navigation skeleton</Text>
          <Text style={styles.subtitle}>Auth, API and design integration are intentionally not wired.</Text>
        </View>

        <ScreenTabs activeScreenKey={activeScreenKey} onSelect={setActiveScreenKey} />

        <PlaceholderScreen screen={activeScreen} />

        <View style={styles.importCheck}>
          {importCheckSummary.map((item) => (
            <Text key={item} style={styles.detail}>
              {item}
            </Text>
          ))}
        </View>
      </ScrollView>
      <StatusBar style="auto" />
    </SafeAreaView>
  );
}

type ScreenTabsProps = {
  activeScreenKey: MobileScreenKey;
  onSelect: (key: MobileScreenKey) => void;
};

function ScreenTabs({ activeScreenKey, onSelect }: ScreenTabsProps) {
  return (
    <View style={styles.tabs} accessibilityRole="tablist">
      {mobileScreens.map((screen) => (
        <ScreenTab
          key={screen.key}
          active={screen.key === activeScreenKey}
          screen={screen}
          onPress={() => onSelect(screen.key)}
        />
      ))}
    </View>
  );
}

type ScreenTabProps = {
  active: boolean;
  screen: MobileScreenDefinition;
  onPress: () => void;
};

function ScreenTab({ active, screen, onPress }: ScreenTabProps) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.tab, active && styles.activeTab]}
    >
      <Text style={[styles.tabText, active && styles.activeTabText]}>{screen.title.replace("Screen", "")}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    backgroundColor: "#FFFFFF",
    flex: 1,
  },
  container: {
    gap: 20,
    padding: 24,
  },
  header: {
    gap: 6,
  },
  eyebrow: {
    color: "#6B7280",
    fontSize: 13,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  title: {
    color: "#111827",
    fontSize: 28,
    fontWeight: "700",
  },
  subtitle: {
    color: "#4B5563",
    fontSize: 15,
    lineHeight: 22,
  },
  tabs: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  tab: {
    borderColor: "#E5E7EB",
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  activeTab: {
    backgroundColor: "#111827",
    borderColor: "#111827",
  },
  tabText: {
    color: "#374151",
    fontSize: 13,
    fontWeight: "600",
  },
  activeTabText: {
    color: "#FFFFFF",
  },
  importCheck: {
    gap: 6,
  },
  detail: {
    color: "#6B7280",
    fontSize: 12,
  },
});
