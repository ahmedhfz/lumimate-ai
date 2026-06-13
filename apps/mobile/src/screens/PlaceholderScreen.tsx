import type { MobileScreenDefinition } from "../navigation/mobileScreens";
import { StyleSheet, Text, View } from "react-native";

type PlaceholderScreenProps = {
  screen: MobileScreenDefinition;
};

export function PlaceholderScreen({ screen }: PlaceholderScreenProps) {
  return (
    <View style={styles.container}>
      <Text style={styles.route}>{screen.route}</Text>
      <Text style={styles.title}>{screen.title}</Text>
      <Text style={styles.body}>Placeholder screen skeleton.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderColor: "#E5E7EB",
    borderRadius: 8,
    borderWidth: 1,
    gap: 8,
    padding: 20,
    width: "100%",
  },
  route: {
    color: "#6B7280",
    fontSize: 12,
    fontWeight: "600",
  },
  title: {
    color: "#111827",
    fontSize: 24,
    fontWeight: "700",
  },
  body: {
    color: "#4B5563",
    fontSize: 15,
    lineHeight: 22,
  },
});
