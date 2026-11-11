import { NextResponse, type NextRequest } from "next/server";
import { taskEntryHref } from "@/lib/quick-entry";
import { sharedTaskTitle } from "@/lib/share-target";

// Paylaş menüsü hedefi (manifest `share_target`, GET): telefonda başka uygulamadan paylaşılan metin/bağlantı görev
// başlığına çevrilir ve görev ekleme paneli bu başlıkla açılır. Bu route veri okumaz ve yazmaz; oturum yoksa dashboard
// girişe yönlendirir, girişten sonra panele dönülür (`?next=`). Kayıt kullanıcı "Ekle"ye basınca yapılır.
export function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const title = sharedTaskTitle({ title: params.get("title"), text: params.get("text"), url: params.get("url") });

  return NextResponse.redirect(new URL(taskEntryHref(title), request.nextUrl.origin), 303);
}
