// Standart girdiden okunan parolanın PostgreSQL SCRAM-SHA-256 özetini yazar.
// Yedek rolünün parolası Supabase SQL düzenleyicisinde düz metin olarak değil bu özetle verilir:
//   alter role lumimate_backup with password 'SCRAM-SHA-256$4096:...';
// Böylece parola sorgu geçmişine ve veritabanı günlüklerine düşmez (psql'in \password komutu da
// aynı yolu kullanır). Kullanım ve parola üretimi: docs/DATABASE_BACKUP.md > Kurulum.
import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const password = Buffer.concat(chunks).toString("utf8").trim();

// SASLprep yalnız ASCII dışı karakterlerde fark yaratır; önerilen parola onaltılık (hex) olduğu
// için bu betik ASCII dışı parolayı reddeder.
if (!password || !/^[\x21-\x7e]+$/.test(password)) {
  console.error("Parola boş ya da yazdırılabilir ASCII dışında karakter içeriyor.");
  process.exit(1);
}

const iterations = 4096;
const salt = randomBytes(16);
const salted = pbkdf2Sync(password, salt, iterations, 32, "sha256");
const clientKey = createHmac("sha256", salted).update("Client Key").digest();
const storedKey = createHash("sha256").update(clientKey).digest();
const serverKey = createHmac("sha256", salted).update("Server Key").digest();

process.stdout.write(
  `SCRAM-SHA-256$${iterations}:${salt.toString("base64")}$${storedKey.toString("base64")}:${serverKey.toString("base64")}\n`,
);
