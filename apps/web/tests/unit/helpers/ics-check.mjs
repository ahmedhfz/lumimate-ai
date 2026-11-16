// Testler için küçük, bağımsız bir iCalendar (RFC 5545) okuyucusu ve yapı denetleyicisi. Üreticinin kodunu kullanmaz:
// satır sonu, katlama, kaçış ve bileşen kuralları burada ayrıca yazılmıştır; üretilen metin bununla geri okunur.

const encoder = new TextEncoder();

/** Fiziksel satırlar: her biri CRLF ile biter, 75 sekizliyi aşmaz, çıplak CR/LF yoktur. Sorun listesi döner. */
export function physicalLineProblems(text) {
  const problems = [];
  if (!text.endsWith("\r\n")) problems.push("metin CRLF ile bitmiyor");
  const lines = text.split("\r\n").slice(0, -1);
  lines.forEach((line, index) => {
    if (/[\r\n]/.test(line)) problems.push(`satır ${index + 1}: çıplak CR/LF`);
    const octets = encoder.encode(line).length;
    if (octets > 75) problems.push(`satır ${index + 1}: ${octets} sekizli`);
    if (line.includes("�")) problems.push(`satır ${index + 1}: bölünmüş karakter`);
    // Kontrol karakteri yok (sekme hariç).
    if (/[\u0000-\u0008\u000a-\u001f\u007f]/.test(line)) problems.push(`satır ${index + 1}: kontrol karakteri`);
  });
  return problems;
}

/** Katlanmış satırları açar (CRLF + tek boşluk/sekme silinir; §3.1). */
export function unfold(text) {
  return text.replace(/\r\n[ \t]/g, "").split("\r\n").filter((line, index, all) => !(index === all.length - 1 && line === ""));
}

/** TEXT kaçışını geri çevirir (§3.3.11). Geçersiz kaçış hata verir. */
export function unescapeText(value) {
  return value.replace(/\\(.)/g, (_, char) => {
    if (char === "n" || char === "N") return "\n";
    if (char === "\\" || char === ";" || char === ",") return char;
    throw new Error(`geçersiz kaçış: \\${char}`);
  });
}

/** "NAME;P=V:value" → { name, params, value }. Değerdeki kaçışsız ";" ya da "," TEXT için hatadır (yalnız denetimde). */
export function parseContentLine(line) {
  const match = /^([A-Za-z0-9-]+)((?:;[A-Za-z0-9-]+=[^;:]*)*):(.*)$/.exec(line);
  if (!match) throw new Error(`bozuk içerik satırı: ${line}`);
  const params = {};
  for (const part of match[2].split(";").slice(1)) {
    const [key, value] = part.split("=");
    params[key.toUpperCase()] = value;
  }
  return { name: match[1].toUpperCase(), params, value: match[3] };
}

const TEXT_PROPS = new Set(["SUMMARY", "DESCRIPTION", "UID", "NAME", "X-WR-CALNAME", "X-WR-CALDESC", "PRODID", "X-WR-TIMEZONE"]);

/** Metni bileşen ağacına çevirir ve yapı kurallarını denetler. { calendar, events, problems } döner. */
export function readCalendar(text) {
  const problems = physicalLineProblems(text);
  const stack = [];
  let calendar = null;
  const events = [];
  for (const line of unfold(text)) {
    let parsed;
    try {
      parsed = parseContentLine(line);
    } catch (error) {
      problems.push(error.message.slice(0, 80));
      continue;
    }
    const { name, params, value } = parsed;
    if (name === "BEGIN") {
      const component = { type: value, props: {}, params: {} };
      stack.push(component);
      continue;
    }
    if (name === "END") {
      const component = stack.pop();
      if (!component || component.type !== value) problems.push(`eşleşmeyen END:${value}`);
      if (value === "VEVENT") events.push(component);
      if (value === "VCALENDAR") calendar = component;
      continue;
    }
    const current = stack.at(-1);
    if (!current) {
      problems.push(`bileşen dışında satır: ${name}`);
      continue;
    }
    if (TEXT_PROPS.has(name) && /[;,]/.test(value.replace(/\\[\\;,nN]/g, ""))) {
      problems.push(`${name}: kaçışsız ; ya da ,`);
    }
    if (current.props[name] !== undefined) problems.push(`${current.type} içinde ${name} iki kez`);
    current.props[name] = TEXT_PROPS.has(name) ? unescapeText(value) : value;
    current.params[name] = params;
  }
  if (stack.length) problems.push("kapanmamış bileşen");
  if (!calendar) problems.push("VCALENDAR yok");
  else {
    if (calendar.props.VERSION !== "2.0") problems.push("VERSION 2.0 değil");
    if (!calendar.props.PRODID) problems.push("PRODID yok");
  }
  const uids = new Set();
  for (const event of events) {
    for (const required of ["UID", "DTSTAMP", "DTSTART"]) {
      if (!event.props[required]) problems.push(`VEVENT ${required} yok`);
    }
    if (uids.has(event.props.UID)) problems.push(`UID tekrar: ${event.props.UID}`);
    uids.add(event.props.UID);
    if (!/^\d{8}T\d{6}Z$/.test(event.props.DTSTAMP ?? "")) problems.push("DTSTAMP UTC değil");
    const allDay = event.params.DTSTART?.VALUE === "DATE";
    const pattern = allDay ? /^\d{8}$/ : /^\d{8}T\d{6}Z$/;
    if (!pattern.test(event.props.DTSTART ?? "")) problems.push(`DTSTART biçimi: ${event.props.DTSTART}`);
    if (event.props.DTEND !== undefined) {
      if ((event.params.DTEND?.VALUE === "DATE") !== allDay) problems.push("DTSTART ve DTEND türü farklı");
      if (!pattern.test(event.props.DTEND)) problems.push(`DTEND biçimi: ${event.props.DTEND}`);
      if (!(event.props.DTEND > event.props.DTSTART)) problems.push(`DTEND başlangıçtan sonra değil: ${event.props.UID}`);
    }
  }
  return { calendar, events, problems };
}

/** "20261116T120000Z" → ms; "20261116" → "2026-11-16". */
export function icsUtcToMs(value) {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(value);
  if (!match) throw new Error(`UTC değil: ${value}`);
  const [, y, mo, d, h, mi, s] = match.map(Number);
  return Date.UTC(y, mo - 1, d, h, mi, s);
}

export function icsDateToKey(value) {
  return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
}
