import { Fragment } from "react";
import { emailBreakSegments } from "@/lib/features/calendar/email-breaks";

/**
 * Düz metin; içindeki e-posta adresleri dar ekranda okunur yerden kırılsın diye "@"ten sonra ve yerel kısmın
 * noktalarından önce <wbr> taşır (lib/features/calendar/email-breaks.ts). Kapsayıcı yine `overflow-wrap: anywhere`
 * vermelidir: sığmayan parça (ör. çok uzun alan adı) taşmasın. Ayarlar'daki Google hesapları ve Plan/Bugün'deki
 * takvim adları (birincil takvimin adı hesabın e-postasıdır) kullanır.
 */
export function EmailText({ text }: { text: string }) {
  const segments = emailBreakSegments(text);
  if (segments.length === 1) return <>{text}</>;
  return (
    <>
      {segments.map((segment, index) => (
        <Fragment key={index}>
          {index > 0 ? <wbr /> : null}
          {segment}
        </Fragment>
      ))}
    </>
  );
}
