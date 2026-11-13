import { getIstanbulDateKey } from "@lumimate/shared";
import { parseWaterCapture } from "@/lib/personal-api/capture";
import { waterMessage } from "@/lib/personal-api/messages";
import { apiError, apiErrorFromDb, apiJson, handlePersonalApiRequest } from "@/lib/personal-api/request";

// Kişisel API: bugüne su ekle. POST, "Authorization: Bearer <kişisel anahtar>", gövde { "ml": 250 } (1-2000),
// isteğe bağlı "Idempotency-Key". Kayıt personal_api_add_water ile yazılır (anahtar, hız sınırı ve sahiplik
// veritabanında). 201 yeni kayıt, 200 aynı istek kimliğiyle daha önce eklenmiş kayıt. Sözleşme: docs/PERSONAL_API.md.

export async function POST(request: Request) {
  const todayKey = getIstanbulDateKey();

  return handlePersonalApiRequest(request, "water", parseWaterCapture, async ({ client, key, value, idempotencyKey }) => {
    const { data, error } = await client.rpc("personal_api_add_water", {
      p_key: key,
      p_amount_ml: value.amountMl,
      p_idempotency_key: idempotencyKey,
    });
    if (error) return apiErrorFromDb("water", error);

    const row = Array.isArray(data) ? data[0] : null;
    if (!row?.water_log_id) {
      console.error("[api/v1/water] empty_result");
      return apiError("failed", "Şu an kaydedilemedi; biraz sonra tekrar dene.", 502);
    }

    const water = {
      addedMl: row.added_ml,
      date: row.water_date,
      dayTotalMl: row.day_total_ml,
      targetMl: row.target_ml,
      replayed: row.replayed,
    };
    return apiJson(
      {
        ok: true,
        replayed: row.replayed,
        message: waterMessage(water, todayKey),
        water: {
          id: row.water_log_id,
          addedMl: water.addedMl,
          date: water.date,
          dayTotalMl: water.dayTotalMl,
          targetMl: water.targetMl,
        },
      },
      row.replayed ? 200 : 201,
    );
  });
}
