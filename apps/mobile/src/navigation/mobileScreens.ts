export type MobileScreenKey =
  | "login"
  | "signup"
  | "today"
  | "plan"
  | "streak"
  | "reports"
  | "suggestions"
  | "settings"
  | "companion";

export type MobileScreenDefinition = {
  key: MobileScreenKey;
  title: string;
  route: string;
  group: "auth" | "dashboard";
};

export const mobileScreens = [
  {
    key: "login",
    title: "LoginScreen",
    route: "/login",
    group: "auth",
  },
  {
    key: "signup",
    title: "SignupScreen",
    route: "/signup",
    group: "auth",
  },
  {
    key: "today",
    title: "TodayScreen",
    route: "/dashboard/today",
    group: "dashboard",
  },
  {
    key: "plan",
    title: "PlanScreen",
    route: "/dashboard/plan",
    group: "dashboard",
  },
  {
    key: "streak",
    title: "StreakScreen",
    route: "/dashboard/streak",
    group: "dashboard",
  },
  {
    key: "reports",
    title: "ReportsScreen",
    route: "/dashboard/reports",
    group: "dashboard",
  },
  {
    key: "suggestions",
    title: "SuggestionsScreen",
    route: "/dashboard/suggestions",
    group: "dashboard",
  },
  {
    key: "settings",
    title: "SettingsScreen",
    route: "/dashboard/settings",
    group: "dashboard",
  },
  {
    key: "companion",
    title: "CompanionScreen",
    route: "/dashboard/companion",
    group: "dashboard",
  },
] as const satisfies readonly MobileScreenDefinition[];

export const initialMobileScreenKey: MobileScreenKey = "today";
