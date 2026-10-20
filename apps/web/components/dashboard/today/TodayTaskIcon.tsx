import { Heart, Mail, Zap } from "lucide-react";
import { taskColorAccent } from "@/lib/task-data";
import type { AppTask } from "@/lib/features/tasks/types";

export function TodayTaskIcon({ task }: { task: AppTask }) {
  return (
    <span
      className={`hidden h-10 w-10 shrink-0 place-items-center rounded-2xl sm:grid ${
        taskColorAccent[task.color] ?? "bg-lilac text-primary"
      }`}
    >
      {task.scope === "health" ? <Heart size={21} /> : task.category === "İş" ? <Mail size={21} /> : <Zap size={21} />}
    </span>
  );
}
