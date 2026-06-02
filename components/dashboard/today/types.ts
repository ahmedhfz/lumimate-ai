export type TodayChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  animate?: boolean;
};
