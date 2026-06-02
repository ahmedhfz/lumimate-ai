export type TodayMemoryAction = {
  label: string;
  content: string;
  kind: "remember" | "forget";
};

export type TodayChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  animate?: boolean;
  memoryAction?: TodayMemoryAction;
};
