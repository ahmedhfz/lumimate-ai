import type { LumimateUserRole } from "./roles";

export const AI_DAILY_USAGE_LIMITS = {
  user: 5,
  tester: 20,
  admin: 100,
} as const satisfies Record<LumimateUserRole, number>;

export type AiDailyUsageLimit = (typeof AI_DAILY_USAGE_LIMITS)[LumimateUserRole];

export function getAiDailyUsageLimit(role: LumimateUserRole): AiDailyUsageLimit {
  return AI_DAILY_USAGE_LIMITS[role];
}
