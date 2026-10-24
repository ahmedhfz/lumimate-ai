import { useId, type CSSProperties } from "react";

// Tanışma avatarları (REF/faces/avatar-female.svg, avatar-male.svg; prototip P2 "Cinsiyet"). Göz bebeği ve göz kapağı
// katmanları dışarıdan sürülür: bakınma (lmLookA/B), göz kırpma (lmBlinkA/B), sevinç (lmHappy) ve imleci izleme.
// Gradyan ve kırpma id'leri her örnekte benzersizdir (aynı yüz iki kez çizilirse çakışmasın).

export type FaceKind = "female" | "male";

export type FaceEyes = {
  /** Göz bebeği dönüşümü, ör. "translate(0px, 3px)". */
  pupilTransform: string;
  pupilAnimation: string;
  pupilTransition: string;
  /** Göz kapağı animasyonu (kapalı durum scaleY(0)). */
  lidAnimation: string;
};

const LID_BASE: CSSProperties = { transform: "scaleY(0)", transformBox: "fill-box", transformOrigin: "50% 0%" };

function Eye({
  cx,
  ids,
  eyes,
  lidStroke,
  clip,
}: {
  cx: number;
  ids: Record<string, string>;
  eyes: FaceEyes;
  lidStroke: string;
  clip: string;
}) {
  const left = cx - 9;
  return (
    <>
      <ellipse cx={cx} cy="81" rx="9" ry="8.5" fill={`url(#${ids.white})`} />
      <g clipPath={`url(#${clip})`}>
        <g style={{ transform: eyes.pupilTransform, animation: eyes.pupilAnimation, transition: eyes.pupilTransition }}>
          <circle cx={cx} cy="81" r="3.35" fill={`url(#${ids.iris})`} />
          <circle cx={cx} cy="81" r="2.07" fill="#17133A" />
          <circle cx={cx - 1.01} cy="79.75" r="1.05" fill="#FFFFFF" />
          <circle cx={cx + 1.17} cy="82.25" r="0.47" fill="#FFFFFF" opacity=".65" />
        </g>
        <g style={{ ...LID_BASE, animation: eyes.lidAnimation }}>
          <path d={`M${left} 72.5H${left + 18}V89.5H${left}Z`} fill={`url(#${ids.lid})`} />
          <path d={`M${left + 1.2} 85Q${cx} 91.5 ${left + 16.8} 85`} fill="none" stroke={lidStroke} strokeWidth="2" strokeLinecap="round" />
        </g>
      </g>
    </>
  );
}

function useFaceIds(prefix: string) {
  const raw = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const id = (name: string) => `${prefix}${raw}-${name}`;
  return {
    hair: id("hair"),
    lock: id("lock"),
    skin: id("skin"),
    blush: id("blush"),
    shine: id("shine"),
    shadow: id("shadow"),
    white: id("white"),
    iris: id("iris"),
    lid: id("lid"),
    nose: id("nose"),
    clipL: id("eyeClipL"),
    clipR: id("eyeClipR"),
  };
}

function FemaleFace({ eyes }: { eyes: FaceEyes }) {
  const ids = useFaceIds("lmAvF");
  return (
    <svg aria-hidden="true" focusable="false" width="140" height="140" viewBox="0 0 140 140" style={{ position: "relative", display: "block" }}>
      <defs>
        <radialGradient id={ids.hair} cx=".28" cy=".17" r=".92"><stop stopColor="#EBA47C" offset="0" /><stop stopColor="#C4673B" offset=".3" /><stop stopColor="#9A4426" offset=".56" /><stop stopColor="#561F12" offset="1" /></radialGradient>
        <linearGradient id={ids.lock} x1="0" y1="0" x2="1" y2=".4"><stop stopColor="#E39A70" offset="0" /><stop stopColor="#B0532D" offset=".45" /><stop stopColor="#732C17" offset="1" /></linearGradient>
        <radialGradient id={ids.skin} cx=".3" cy=".2" r=".88"><stop stopColor="#FFF8F2" offset="0" /><stop stopColor="#FFE5D4" offset=".48" /><stop stopColor="#F5C2A4" offset=".82" /><stop stopColor="#D99476" offset="1" /></radialGradient>
        <radialGradient id={ids.blush}><stop stopColor="#F06AA6" stopOpacity=".42" offset="0" /><stop stopColor="#F06AA6" stopOpacity="0" offset="1" /></radialGradient>
        <radialGradient id={ids.shine}><stop stopColor="#FFFFFF" stopOpacity=".65" offset="0" /><stop stopColor="#FFFFFF" stopOpacity="0" offset="1" /></radialGradient>
        <radialGradient id={ids.shadow}><stop stopColor="#17133A" stopOpacity=".19" offset="0" /><stop stopColor="#17133A" stopOpacity="0" offset="1" /></radialGradient>
        <linearGradient id={ids.white} x1="0" y1="0" x2=".3" y2="1"><stop stopColor="#EFE4E2" offset="0" /><stop stopColor="#FFFFFF" offset=".48" /><stop stopColor="#FFF8FC" offset="1" /></linearGradient>
        <linearGradient id={ids.iris} x1="0" y1="0" x2=".6" y2="1"><stop stopColor="#3A1E12" offset="0" /><stop stopColor="#A2643A" offset="1" /></linearGradient>
        <linearGradient id={ids.lid} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#FFE5D4" offset="0" /><stop stopColor="#F5C2A4" offset=".88" /><stop stopColor="#B9785C" offset="1" /></linearGradient>
        <radialGradient id={ids.nose} cx=".3" cy=".22" r=".8"><stop stopColor="#FFF8F2" offset="0" /><stop stopColor="#EDB094" offset="1" /></radialGradient>
        <clipPath id={ids.clipL}><ellipse cx="53" cy="81" rx="9" ry="8.5" /></clipPath>
        <clipPath id={ids.clipR}><ellipse cx="87" cy="81" rx="9" ry="8.5" /></clipPath>
      </defs>
      <ellipse cx="70" cy="132" rx="44" ry="6" fill={`url(#${ids.shadow})`} />
      <path d="M20 69C19 36 36 15 67 14C97 12 119 32 120 65L122 108C124 121 112 129 99 124C84 130 54 130 40 124C26 130 15 121 18 107Z" fill={`url(#${ids.hair})`} />
      <path d="M23 71C22 40 39 20 65 18" fill="none" stroke="#F7CFAF" strokeOpacity=".52" strokeWidth="2.2" strokeLinecap="round" />
      <ellipse cx="31" cy="83" rx="8" ry="11" fill="#EDB496" />
      <ellipse cx="109" cy="83" rx="8" ry="11" fill="#E6AA8B" />
      <path d="M29 70C29 45 47 33 70 33C94 33 111 49 111 72L110 86C108 109 93 124 70 124C47 124 32 108 30 86Z" fill={`url(#${ids.skin})`} />
      <path d="M34 72C32 97 42 113 57 119" fill="none" stroke="#FFF8F2" strokeWidth="2" strokeOpacity=".55" strokeLinecap="round" />
      <ellipse cx="53" cy="58" rx="20" ry="12" fill={`url(#${ids.shine})`} />
      <ellipse cx="42" cy="98" rx="12" ry="8" fill={`url(#${ids.blush})`} />
      <ellipse cx="98" cy="98" rx="12" ry="8" fill={`url(#${ids.blush})`} />
      <path d="M29 69C26 38 43 23 68 23C91 22 110 37 112 62C97 61 85 54 79 43C67 60 49 68 29 69Z" fill="#7A3019" opacity=".14" />
      <path d="M25 72C20 46 33 24 55 20C80 12 107 26 114 49L114 70C99 64 86 52 79 39C68 56 49 65 29 65L28 78Z" fill={`url(#${ids.hair})`} />
      <path d="M36 43C43 25 62 22 76 27C61 28 48 34 36 43Z" fill={`url(#${ids.shine})`} />
      <path d="M27 69C25 87 27 108 38 119C27 120 23 111 23 100Z" fill={`url(#${ids.lock})`} />
      <path d="M107 63C115 77 111 104 104 119C117 117 118 103 115 88Z" fill={`url(#${ids.lock})`} />
      <g>
        <Eye cx={53} ids={ids} eyes={eyes} lidStroke="#4A2418" clip={ids.clipL} />
        <path d="M44.6 77.6L42.6 75.4" fill="none" stroke="#4A2418" strokeWidth="2.1" strokeLinecap="round" />
        <path d="M46 67Q53 63.5 60 66" fill="none" stroke="#7A3A22" strokeWidth="2.7" strokeLinecap="round" />
      </g>
      <g>
        <Eye cx={87} ids={ids} eyes={eyes} lidStroke="#4A2418" clip={ids.clipR} />
        <path d="M95.4 77.6L97.4 75.4" fill="none" stroke="#4A2418" strokeWidth="2.1" strokeLinecap="round" />
        <path d="M80 66Q87 63.5 94 67" fill="none" stroke="#7A3A22" strokeWidth="2.7" strokeLinecap="round" />
      </g>
      <ellipse cx="70" cy="95" rx="4" ry="3.2" fill={`url(#${ids.nose})`} />
      <path d="M59 103Q70 109 81 103C79 111 74 114 70 114C65 114 61 110 59 103Z" fill="#6B2E2A" />
      <path d="M62 105Q70 108.5 78 105Q76 109 70 109Q64 109 62 105Z" fill="#FFF9FD" />
      <path d="M65 117Q70 118.5 75 117" fill="none" stroke="#FFFFFF" strokeOpacity=".42" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function MaleFace({ eyes }: { eyes: FaceEyes }) {
  const ids = useFaceIds("lmAvM");
  return (
    <svg aria-hidden="true" focusable="false" width="140" height="140" viewBox="0 0 140 140" style={{ position: "relative", display: "block" }}>
      <defs>
        <radialGradient id={ids.hair} cx=".26" cy=".14" r=".95"><stop stopColor="#9A7A6A" offset="0" /><stop stopColor="#5E4034" offset=".28" /><stop stopColor="#34231C" offset=".62" /><stop stopColor="#17100D" offset="1" /></radialGradient>
        <radialGradient id={ids.skin} cx=".29" cy=".19" r=".89"><stop stopColor="#FFF4EB" offset="0" /><stop stopColor="#FCDCC5" offset=".45" /><stop stopColor="#ECB592" offset=".8" /><stop stopColor="#C98966" offset="1" /></radialGradient>
        <radialGradient id={ids.blush}><stop stopColor="#F06AA6" stopOpacity=".28" offset="0" /><stop stopColor="#F06AA6" stopOpacity="0" offset="1" /></radialGradient>
        <radialGradient id={ids.shine}><stop stopColor="#FFFFFF" stopOpacity=".62" offset="0" /><stop stopColor="#FFFFFF" stopOpacity="0" offset="1" /></radialGradient>
        <radialGradient id={ids.shadow}><stop stopColor="#17133A" stopOpacity=".19" offset="0" /><stop stopColor="#17133A" stopOpacity="0" offset="1" /></radialGradient>
        <linearGradient id={ids.white} x1="0" y1="0" x2=".3" y2="1"><stop stopColor="#ECE2DF" offset="0" /><stop stopColor="#FFFFFF" offset=".48" /><stop stopColor="#F5F7FF" offset="1" /></linearGradient>
        <linearGradient id={ids.iris} x1="0" y1="0" x2=".6" y2="1"><stop stopColor="#20140F" offset="0" /><stop stopColor="#7A5038" offset="1" /></linearGradient>
        <linearGradient id={ids.lid} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#FCDCC5" offset="0" /><stop stopColor="#ECB592" offset=".88" /><stop stopColor="#A8704F" offset="1" /></linearGradient>
        <radialGradient id={ids.nose} cx=".3" cy=".22" r=".8"><stop stopColor="#FFF4EB" offset="0" /><stop stopColor="#E2A585" offset="1" /></radialGradient>
        <clipPath id={ids.clipL}><ellipse cx="53" cy="81" rx="9" ry="8.5" /></clipPath>
        <clipPath id={ids.clipR}><ellipse cx="87" cy="81" rx="9" ry="8.5" /></clipPath>
      </defs>
      <ellipse cx="70" cy="132" rx="39" ry="6" fill={`url(#${ids.shadow})`} />
      <ellipse cx="30" cy="82" rx="9" ry="12" fill={`url(#${ids.skin})`} />
      <ellipse cx="110" cy="82" rx="9" ry="12" fill={`url(#${ids.skin})`} />
      <path d="M28 78Q24 82 29 87M112 78Q116 82 111 87" fill="none" stroke="#C48463" strokeOpacity=".5" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M29 70C29 45 46 33 70 33C94 33 111 49 111 72L110 86C108 109 93 124 70 124C47 124 32 108 30 86Z" fill={`url(#${ids.skin})`} />
      <path d="M34 72C32 97 42 113 57 119" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeOpacity=".55" strokeLinecap="round" />
      <ellipse cx="53" cy="59" rx="21" ry="13" fill={`url(#${ids.shine})`} />
      <ellipse cx="42" cy="98" rx="12" ry="8" fill={`url(#${ids.blush})`} />
      <ellipse cx="98" cy="98" rx="12" ry="8" fill={`url(#${ids.blush})`} />
      <path d="M29 68C24 49 38 35 55 30L103 34C110 42 114 51 111 71L104 63L99 52C80 63 54 62 40 53Z" fill="#5B3A2E" opacity=".14" />
      <path d="M29 76C24 69 22 52 30 42C32 26 50 19 68 21C82 23 95 20 104 12C108 22 104 31 100 35C114 41 119 55 111 76L106 72C106 61 103 53 98 49C79 61 57 57 41 48C35 55 34 63 34 72Z" fill={`url(#${ids.hair})`} />
      <path d="M33 41C36 27 51 24 67 26C81 28 93 24 100 20C94 34 77 40 61 38C49 36 41 36 33 41Z" fill={`url(#${ids.shine})`} />
      <path d="M36 31C46 23 56 22 69 24" fill="none" stroke="#C2A491" strokeWidth="2.2" strokeLinecap="round" strokeOpacity=".5" />
      <path d="M44 44C60 51 82 52 95 42" fill="none" stroke="#8A6A5A" strokeWidth="2" strokeLinecap="round" strokeOpacity=".23" />
      <g>
        <Eye cx={53} ids={ids} eyes={eyes} lidStroke="#2E1F19" clip={ids.clipL} />
        <path d="M46 67Q53 63.5 60 66" fill="none" stroke="#2E1F19" strokeWidth="3" strokeLinecap="round" />
      </g>
      <g>
        <Eye cx={87} ids={ids} eyes={eyes} lidStroke="#2E1F19" clip={ids.clipR} />
        <path d="M80 66Q87 63.5 94 67" fill="none" stroke="#2E1F19" strokeWidth="3" strokeLinecap="round" />
      </g>
      <ellipse cx="70" cy="95" rx="4" ry="3.2" fill={`url(#${ids.nose})`} />
      <path d="M59 103Q70 109 81 103C79 111 74 114 70 114C65 114 61 110 59 103Z" fill="#5A2A25" />
      <path d="M62 105Q70 108.5 78 105Q76 109 70 109Q64 109 62 105Z" fill="#FFFFFF" />
      <path d="M65 117Q70 118.5 75 117" fill="none" stroke="#FFFFFF" strokeOpacity=".42" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function AvatarFace({ kind, eyes }: { kind: FaceKind; eyes: FaceEyes }) {
  return kind === "female" ? <FemaleFace eyes={eyes} /> : <MaleFace eyes={eyes} />;
}
