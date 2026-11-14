import { getIstanbulDateKey } from "@lumimate/shared";
import { parseTaskCapture } from "@/lib/personal-api/capture";
import { taskMessage } from "@/lib/personal-api/messages";
import { apiError, apiErrorFromDb, apiJson, handlePersonalApiRequest } from "@/lib/personal-api/request";

// Kişisel API: görev ekle. POST, "Authorization: Bearer <kişisel anahtar>", gövde { "text": "yarın 15:00 dişçi" },
// isteğe bağlı "Idempotency-Key". Metin uygulamanın hızlı ekleme ayrıştırıcısıyla çözülür ve görev
// personal_api_create_task ile yazılır (anahtar, hız sınırı ve sahiplik veritabanında). 201 yeni görev, 200 aynı
// istek kimliğiyle daha önce eklenmiş görev. Sözleşme: docs/PERSONAL_API.md.

export async function POST(request: Request) {
  const todayKey = getIstanbulDateKey();

  return handlePersonalApiRequest(
    request,
    "tasks",
    (body) => parseTaskCapture(body, todayKey),
    async ({ client, key, value, idempotencyKey }) => {
      const { data, error } = await client.rpc("personal_api_create_task", {
        p_key: key,
        p_title: value.title,
        p_due_date: value.dueDate,
        p_start_time: value.startTime,
        p_end_time: value.endTime,
        p_idempotency_key: idempotencyKey,
      });
      if (error) return apiErrorFromDb("tasks", error);

      const row = Array.isArray(data) ? data[0] : null;
      if (!row?.task_id) {
        console.error("[api/v1/tasks] empty_result");
        return apiError("failed", "Şu an kaydedilemedi; biraz sonra tekrar dene.", 502);
      }

      const task = {
        title: row.task_title,
        date: row.task_date,
        startTime: row.task_start,
        endTime: row.task_end,
        replayed: row.replayed,
      };
      return apiJson(
        {
          ok: true,
          replayed: row.replayed,
          message: taskMessage(task, todayKey),
          task: { id: row.task_id, title: task.title, date: task.date, startTime: task.startTime, endTime: task.endTime },
        },
        row.replayed ? 200 : 201,
      );
    },
  );
}
