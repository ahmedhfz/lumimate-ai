import { NextResponse, type NextRequest } from "next/server";
import { parseShareForm, sharedTextHref, shareProblemHref, type ShareFormLike } from "@/lib/sw/share";

// Paylaş menüsü hedefi (manifest `share_target`). Asıl işi service worker yapar (lib/sw/worker-core.ts): paylaşılan
// metin/bağlantı görev ekleme paneline, fotoğraf cihazda kalarak Beslenme'de öğün analizine gider. Bu route worker'ın
// olmadığı durumların zararsız yedeğidir; veri okumaz ve yazmaz, oturum yoksa dashboard girişe yönlendirir ve girişten
// sonra panele dönülür (`?next=`).
// - GET: eski manifest (yalnız metin) ve worker'sız açılış; başlık metinden/bağlantıdan üretilir.
// - POST (multipart): worker henüz kurulmamışken (ilk açılış, kapatma yolu). Metin kurtarılır; fotoğraf sunucuda
//   işlenmez (Vercel gövde sınırı 4,5 MB, telefon fotoğrafı aşar) ve Beslenme "yeniden paylaş" der.

function redirect(request: NextRequest, path: string) {
  return NextResponse.redirect(new URL(path, request.nextUrl.origin), 303);
}

export function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  return redirect(request, sharedTextHref({ title: params.get("title"), text: params.get("text"), url: params.get("url") }));
}

export async function POST(request: NextRequest) {
  let form: ShareFormLike;
  try {
    form = (await request.formData()) as unknown as ShareFormLike;
  } catch {
    return redirect(request, shareProblemHref("retry"));
  }
  const parsed = parseShareForm(form);
  if (parsed.image || parsed.problem) return redirect(request, shareProblemHref(parsed.image ? "retry" : parsed.problem ?? "retry"));
  return redirect(request, sharedTextHref(parsed.fields));
}
