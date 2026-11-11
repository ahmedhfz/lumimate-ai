import { NextResponse } from "next/server";
import { getIstanbulDateKey, isTaskDateKey } from "@lumimate/shared";
import { taskToFormValues } from "@/components/tasks/task-visuals";
import { postponeOptions } from "@/lib/features/tasks/postpone";
import { fetchTaskBundle, updateTask } from "@/lib/features/tasks/services/client";
import { isPushAction, isTaskId } from "@/lib/push/payload";
import { isJsonRequest, isSameOriginRequest } from "@/lib/push/request-guard";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// Bildirimdeki "Tamamla" / "Yarına ertele": service worker uygulama açılmadan buraya POST atar. Aynı origin'den
// gelen fetch kullanıcının oturum çerezini taşır; işlem kullanıcının kendi oturumuyla, uygulamanın kullandığı görev
// RPC'leriyle yapılır (tamamlama set_task_completion, erteleme Ertele menüsünün ilk seçeneğiyle update_task_with_label).
// Origin aynı değilse 403, oturum yoksa 401; service worker başarısızlıkta uygulamayı görevle açar.

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request) || !isJsonRequest(request)) {
    return errorResponse("İstek reddedildi.", 403);
  }

  const body = await request.json().catch(() => null);
  if (
    !isRecord(body) ||
    Object.keys(body).some((key) => key !== "action" && key !== "taskId") ||
    !isPushAction(body.action) ||
    !isTaskId(body.taskId)
  ) {
    return errorResponse("Bildirim eylemi geçersiz.", 400);
  }

  const supabase = await createClient();
  const { user, error: userError } = await getSessionUser(supabase);
  if (userError || !user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  const taskId = body.taskId;

  if (body.action === "complete") {
    const { error } = await supabase.rpc("set_task_completion", { p_task_id: taskId, p_completed: true });
    if (error) {
      console.error("[api/push/action] complete_failed", error.code ?? "");
      return errorResponse("Görev güncellenemedi.", /not found/i.test(error.message) ? 404 : 500);
    }
    return NextResponse.json({ ok: true });
  }

  // Erteleme: görevin gününü RLS'li tablodan okur, o günün listesinden görevi (etiket ve renkle) alır ve uygulamadaki
  // gibi bütün alanlarıyla yeni güne taşır.
  const { data: row, error: rowError } = await supabase
    .from("tasks")
    .select("id,due_date,status")
    .eq("id", taskId)
    .neq("status", "archived")
    .maybeSingle();

  if (rowError) {
    console.error("[api/push/action] read_failed", rowError.code ?? "");
    return errorResponse("Görev okunamadı.", 500);
  }
  if (!row?.due_date || !isTaskDateKey(row.due_date)) {
    return errorResponse("Görev bulunamadı.", 404);
  }

  const bundle = await fetchTaskBundle(supabase, { from: row.due_date, to: row.due_date });
  const task = bundle.status === "ready" ? bundle.data.tasks.find((item) => item.id === taskId) : undefined;
  if (!task) {
    return errorResponse("Görev bulunamadı.", 404);
  }
  if (task.status === "done") {
    return errorResponse("Görev zaten tamamlanmış.", 409);
  }

  const target = postponeOptions(task.dueDate, getIstanbulDateKey())[0];
  if (!target) {
    return errorResponse("Görev ertelenemedi.", 409);
  }

  const result = await updateTask(supabase, task.id, { ...taskToFormValues(task), dueDate: target.dateKey });
  if (!result.ok) {
    return errorResponse("Görev ertelenemedi.", 500);
  }

  return NextResponse.json({ ok: true, dueDate: target.dateKey });
}
