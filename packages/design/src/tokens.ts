export const tokenCategories = {
  colors: {},
  spacing: {},
  typography: {},
  radius: {},
  shadow: {},
  zIndex: {},
  motion: {},
} as const;

export type TokenCategory = keyof typeof tokenCategories;
