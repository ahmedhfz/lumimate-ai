export const LUMIMATE_USER_ROLES = ["user", "tester", "admin"] as const;

export type LumimateUserRole = (typeof LUMIMATE_USER_ROLES)[number];

export function isLumimateUserRole(value: unknown): value is LumimateUserRole {
  return typeof value === "string" && LUMIMATE_USER_ROLES.includes(value as LumimateUserRole);
}
