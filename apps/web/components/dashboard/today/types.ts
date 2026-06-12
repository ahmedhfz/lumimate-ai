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

export type TodayChatThread = {
  id: string;
  title: string | null;
  threadDate: string;
  createdAt: string;
  updatedAt: string;
};
