#!/usr/bin/env bash
# LumiMate AI veritabanı yedeği: tek ve tutarlı bir anlık görüntüden (exported snapshot) şema,
# veri ve envanter dökümü alır, sonra dökümün eksiksiz olduğunu doğrular.
#
#   BACKUP_DATABASE_URL='postgresql://...' scripts/backup/dump.sh <boş-çıktı-klasörü>
#
# Bağlantı salt-okunur yedek rolüyle yapılır (docs/DATABASE_BACKUP.md > Kurulum). Supabase CLI'nin
# `db dump` komutu oturumda `postgres` rolüne geçtiği için bu rolle çalışmaz; pg_dump doğrudan
# çağrılır. Şema listeleri ve şema dökümündeki sed dönüşümleri Supabase CLI v2.109.1'den
# (pkg/migration/dump.go, scripts/dump_schema.sh) alınmıştır; CLI sürümü değişirse karşılaştırın.
#
# Gerekenler: PATH'te pg_dump ve psql (sunucunun ana sürümü ya da daha yenisi; şu an 17), bash,
# sed, awk, sort, sha256sum. Çıktı düz metindir: şifrelenmeden hiçbir yere kopyalanmamalıdır.
#
# İsteğe bağlı ortam değişkenleri:
#   BACKUP_MIN_APP_TABLES   uygulama şemalarında beklenen en az tablo sayısı (varsayılan 30)
#   BACKUP_REQUIRE_ROWS     boş olmaması gereken tablolar (varsayılan "auth.users public.profiles")
set -euo pipefail

out="${1:?Kullanım: dump.sh <boş-çıktı-klasörü>}"
: "${BACKUP_DATABASE_URL:?BACKUP_DATABASE_URL tanımlı değil}"
min_app_tables="${BACKUP_MIN_APP_TABLES:-30}"
require_rows="${BACKUP_REQUIRE_ROWS:-auth.users public.profiles}"
export PGAPPNAME="${PGAPPNAME:-lumimate-backup}"
here="$(cd "$(dirname "$0")" && pwd)"

# Supabase'in yönettiği şemalar: şema ve uygulama verisi dökümüne girmez (CLI InternalSchemas).
internal_schemas=(
  information_schema 'pg_*' _analytics _realtime _supavisor auth etl extensions pgbouncer
  realtime storage supabase_functions supabase_migrations cron dbdev graphql graphql_public
  net pgmq pgsodium pgsodium_masks pgtle repack tiger tiger_data 'timescaledb_*'
  '_timescaledb_*' topology vault
)
# Bu platform şemalarının verisi ayrı dosyaya alınır; geri yüklemede kolon uyumu ayrıca denetlenir.
platform_schemas=(auth storage supabase_functions)
# Geri yükleme için gerekmeyen ya da geçici platform tabloları. İlk üçünü CLI de dışlar; gerisi
# oturum, yenileme belirteci, tek kullanımlık kod ve IP'li denetim kaydıdır. Yedekte taşınmaz,
# geri yüklemeden sonra kullanıcılar yeniden giriş yapar.
platform_excluded_tables=(
  auth.schema_migrations storage.migrations supabase_functions.migrations
  auth.sessions auth.refresh_tokens auth.mfa_amr_claims auth.mfa_challenges
  auth.one_time_tokens auth.flow_state auth.audit_log_entries
  auth.webauthn_challenges auth.oauth_client_states
)
# Hiç dökülmeyen şemalar ve neden: cron (işler meta/cron-jobs.sql'e yazılır, çalışma geçmişi
# gerekmez), net (pg_net'in geçici istek/yanıt kuyruğu), vault (sır değerleri projenin anahtarıyla
# şifreli, başka projede açılmaz; yalnız adları meta/vault-secret-names.txt'e yazılır),
# supabase_migrations (sürüm listesi meta/migrations.tsv'ye yazılır).

join_by() { local IFS="$1"; shift; printf '%s' "$*"; }
# pg_dump desenini ("a|b*") düzenli ifade alternatifine ("a|b.*") çevirir.
to_alt() { local p; p="$(join_by '|' "$@")"; printf '%s' "${p//\*/.*}"; }
# Windows'ta (Git Bash) psql yerel yol bekler.
native_path() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }

internal_pattern="$(join_by '|' "${internal_schemas[@]}")"
internal_alt="$(to_alt "${internal_schemas[@]}")"
internal_regex="^(${internal_alt})\$"
platform_regex="^($(to_alt "${platform_schemas[@]}"))\$"
platform_excluded_regex="^($(to_alt "${platform_excluded_tables[@]//./\\.}"))\$"

mkdir -p "$out"
if [ -n "$(ls -A "$out")" ]; then
  echo "Çıktı klasörü boş değil: $out" >&2
  exit 1
fi
mkdir -p "$out/meta"

work="$(mktemp -d)"
holder_pid=""
cleanup() {
  if [ -n "$holder_pid" ]; then
    kill "$holder_pid" 2>/dev/null || true
    wait "$holder_pid" 2>/dev/null || true
  fi
  rm -rf "$work"
}
trap cleanup EXIT

psql_base=(psql --dbname="$BACKUP_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -v VERBOSITY=terse -v SHOW_CONTEXT=never)

# 1) Anlık görüntüyü dışa aktaran ve döküm boyunca açık tutan oturum. Bütün dökümler ve sayımlar
#    aynı görüntüyü kullanır, bu yüzden sayımlar dökümle birebir eşleşmek zorundadır.
#    Supavisor'ın transaction modunda (6543) çalışmaz: session modu (5432) ya da doğrudan bağlantı.
snapshot_file="$work/snapshot"
"${psql_base[@]}" -At >"$work/holder.log" 2>&1 <<SQL &
SET statement_timeout = 0;
BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY;
\o '$(native_path "$snapshot_file")'
SELECT pg_export_snapshot();
\o
SELECT pg_sleep(3600);
SQL
holder_pid=$!

for _ in $(seq 1 240); do
  [ -s "$snapshot_file" ] && break
  if ! kill -0 "$holder_pid" 2>/dev/null; then
    echo "Anlık görüntü oturumu açılamadı:" >&2
    sed -n '1,20p' "$work/holder.log" >&2
    exit 1
  fi
  sleep 0.5
done
snapshot="$(tr -d '[:space:]' <"$snapshot_file")"
[ -n "$snapshot" ] || { echo "Anlık görüntü kimliği alınamadı." >&2; exit 1; }

dump_base=(pg_dump --dbname="$BACKUP_DATABASE_URL" --snapshot="$snapshot" --quote-all-identifiers --no-large-objects)
# pg_dump >= 17.6 psql'e özel \restrict satırları yazar; CLI gibi yorum satırına çevrilir ki
# dosya eski psql sürümleriyle de yüklenebilsin.
comment_restrict='s/^\\(un)?restrict .*$/-- &/'

# 2) Şema: uygulama şemaları (public, app_private, app_push, app_api ...), sahiplik, yetki ve RLS dahil.
#    Supabase CLI dump_schema.sh dönüşümleri: var olan nesnelerle çakışmasın, platform nesnelerine
#    dokunmasın. Yorum satırları silinmez (CLI'nin aksine): fonksiyon gövdelerindeki yorumlar korunur.
"${dump_base[@]}" --schema-only --exclude-schema="$internal_pattern" \
  | sed -E \
      -e "$comment_restrict" \
      -e 's/^CREATE SCHEMA "/CREATE SCHEMA IF NOT EXISTS "/' \
      -e 's/^CREATE TABLE "/CREATE TABLE IF NOT EXISTS "/' \
      -e 's/^CREATE SEQUENCE "/CREATE SEQUENCE IF NOT EXISTS "/' \
      -e 's/^CREATE VIEW "/CREATE OR REPLACE VIEW "/' \
      -e 's/^CREATE FUNCTION "/CREATE OR REPLACE FUNCTION "/' \
      -e 's/^CREATE TRIGGER "/CREATE OR REPLACE TRIGGER "/' \
      -e 's/^CREATE PUBLICATION "supabase_realtime/-- &/' \
      -e 's/^CREATE EVENT TRIGGER /-- &/' \
      -e 's/^         WHEN TAG IN /-- &/' \
      -e 's/^   EXECUTE FUNCTION /-- &/' \
      -e 's/^ALTER EVENT TRIGGER /-- &/' \
      -e 's/^ALTER PUBLICATION "supabase_realtime_/-- &/' \
      -e 's/^ALTER FOREIGN DATA WRAPPER (.+) OWNER TO /-- &/' \
      -e 's/^ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin"/-- &/' \
      -e 's/^GRANT ALL ON FOREIGN DATA WRAPPER (.+) TO "postgres" WITH GRANT OPTION/-- &/' \
      -e "s/^GRANT (.+) ON (.+) \"(${internal_alt})\"/-- &/" \
      -e "s/^REVOKE (.+) ON (.+) \"(${internal_alt})\"/-- &/" \
      -e 's/^(CREATE EXTENSION IF NOT EXISTS "pg_tle").+/\1;/' \
      -e 's/^(CREATE EXTENSION IF NOT EXISTS "pgsodium").+/\1;/' \
      -e 's/^(CREATE EXTENSION IF NOT EXISTS "pgmq").+/\1;/' \
      -e 's/^COMMENT ON EXTENSION (.+)/-- &/' \
      -e 's/^CREATE POLICY "cron_job_/-- &/' \
      -e 's/^ALTER TABLE "cron"/-- &/' \
      -e 's/^SET transaction_timeout = 0;/-- &/' \
  >"$out/schema.sql"

# 3) Uygulama verisi: şema dökümüyle aynı şemalar. Tetikleyiciler kapalı yüklenir (CLI dump_data.sh).
{
  printf 'SET session_replication_role = replica;\n\n'
  "${dump_base[@]}" --data-only --exclude-schema="$internal_pattern" | sed -E "$comment_restrict"
  printf 'RESET ALL;\n'
} >"$out/data.sql"

# 4) Platform verisi: kullanıcılar, kimlikler (Google bağlantısı), MFA/passkey, depolama kayıtları.
#    Boş tabloların COPY blokları yazılmaz: veri taşımazlar, ama postgres rolünün yazamadığı yeni
#    platform tablolarında (ör. storage.buckets_vectors) ve sürüm farkında yüklemeyi bozarlar.
drop_empty_copy_blocks() {
  awk '
    pending != "" { if ($0 == "\\.") { pending = ""; next } print pending; pending = ""; print; inblock = 1; next }
    inblock { print; if ($0 == "\\.") inblock = 0; next }
    /^COPY "/ { pending = $0; next }
    { print }
  '
}
platform_args=()
for schema in "${platform_schemas[@]}"; do platform_args+=(--schema="$schema"); done
for table in "${platform_excluded_tables[@]}"; do platform_args+=(--exclude-table="$table"); done
{
  printf 'SET session_replication_role = replica;\n\n'
  "${dump_base[@]}" --data-only "${platform_args[@]}" | sed -E "$comment_restrict" | drop_empty_copy_blocks
  printf 'RESET ALL;\n'
} >"$out/platform-data.sql"

# 5) Envanter: aynı görüntüden satır sayıları, nesne parmak izi, migration ve sürüm bilgileri.
meta="$(native_path "$out/meta")"
if ! "${psql_base[@]}" -At -F $'\t' -P null='' \
    -v snapshot="$snapshot" -v internal_regex="$internal_regex" \
    -v platform_regex="$platform_regex" -v platform_excluded_regex="$platform_excluded_regex" \
    >"$work/inventory.log" 2>&1 <<SQL
SET statement_timeout = 0;
BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY;
SET TRANSACTION SNAPSHOT :'snapshot';

\o '$meta/counts.tsv'
SELECT format('SELECT %L, count(*) FROM %I.%I', n.nspname || '.' || c.relname, n.nspname, c.relname)
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind = 'r'
  AND (n.nspname !~ :'internal_regex'
       OR (n.nspname ~ :'platform_regex' AND n.nspname || '.' || c.relname !~ :'platform_excluded_regex'))
  AND NOT EXISTS (SELECT 1 FROM pg_depend d
                  WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')
ORDER BY 1 \gexec

\o '$meta/objects.tsv'
\i '$(native_path "$here/sql/fingerprint.sql")'

\o '$meta/migrations.tsv'
SELECT to_regclass('supabase_migrations.schema_migrations') IS NOT NULL AS has_migrations \gset
\if :has_migrations
SELECT version, name FROM supabase_migrations.schema_migrations ORDER BY version;
\endif

\o '$meta/extensions.tsv'
SELECT e.extname, e.extversion, n.nspname
FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace ORDER BY 1;

\o '$meta/cron-jobs.sql'
SELECT to_regclass('cron.job') IS NOT NULL AS has_cron \gset
\if :has_cron
SELECT '-- Yedek anındaki pg_cron işleri. Migration''larla kurulan veritabanında zaten vardır;'
UNION ALL SELECT '-- yalnız schema.sql ile kurulan veritabanında çalıştırın.';
SELECT format('SELECT cron.schedule(%L, %L, %L);', jobname, schedule, command)
FROM cron.job ORDER BY jobname;
SELECT format('SELECT cron.alter_job((SELECT jobid FROM cron.job WHERE jobname = %L), active := false);', jobname)
FROM cron.job WHERE NOT active ORDER BY jobname;
\endif

\o '$meta/vault-secret-names.txt'
SELECT to_regclass('vault.secrets') IS NOT NULL AS has_vault \gset
\if :has_vault
SELECT name FROM vault.secrets ORDER BY name;
\endif

\o '$meta/server.tsv'
SELECT 'snapshot_taken_at', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
SELECT 'server_version', current_setting('server_version');
SELECT 'database', current_database();
SELECT 'dump_role', current_user;
SELECT to_regclass('auth.schema_migrations') IS NOT NULL AS has_auth \gset
\if :has_auth
SELECT 'auth_schema_migration', max(version) FROM auth.schema_migrations;
\endif
SELECT to_regclass('storage.migrations') IS NOT NULL AS has_storage \gset
\if :has_storage
SELECT 'storage_schema_migration', name FROM storage.migrations ORDER BY id DESC LIMIT 1;
\endif

\o '$meta/role-check.tsv'
SELECT 'superuser', rolsuper FROM pg_roles WHERE rolname = current_user;
SELECT 'writable_tables', count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind = 'r' AND n.nspname IN ('public', 'auth')
  AND has_table_privilege(c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE');
\o
COMMIT;
SQL
then
  echo "Envanter sorguları başarısız:" >&2
  sed -n '1,20p' "$work/inventory.log" >&2
  exit 1
fi

kill "$holder_pid" 2>/dev/null || true
wait "$holder_pid" 2>/dev/null || true
holder_pid=""
# Geri yükleme denetimi parmak izini yedekle aynı sorguyla üretsin diye sorgu yedeğe konur.
cp "$here/sql/fingerprint.sql" "$out/meta/fingerprint.sql"

# 6) Geri yükleme yardımcısı: migration'larla yeni kurulmuş bir veritabanında uygulama tablolarını
#    boşaltır (ör. migration'ın eklediği public.ranks satırları); ardından data.sql onları doldurur.
LC_ALL=C sort "$out/meta/counts.tsv" -o "$out/meta/counts.tsv"
awk -F '\t' -v re="$internal_regex" '
  { split($1, p, "."); if (p[1] !~ re) list = list (list ? ",\n  " : "") "\"" p[1] "\".\"" p[2] "\"" }
  END {
    if (list) print "-- Uygulama tablolarını boşaltır. YALNIZ migration'\''larla yeni kurulmuş hedefte çalıştırın.\nTRUNCATE TABLE\n  " list "\nRESTART IDENTITY;"
  }
' "$out/meta/counts.tsv" >"$out/meta/truncate-app-tables.sql"

# ---- Doğrulama -------------------------------------------------------------------------------
problems=()

# COPY bloklarındaki satırları sayar (metin biçiminde her kayıt tek satırdır; "\." bloğu bitirir).
count_copy_rows() {
  awk '
    inblock { if ($0 == "\\.") { print name "\t" n; inblock = 0 } else n++; next }
    /^COPY "/ { s = $0; sub(/^COPY "/, "", s); split(s, a, "\""); name = a[1] "." a[3]; inblock = 1; n = 0 }
    END { if (inblock) { print "YARIM_KALAN_BLOK\t" name; exit 1 } }
  ' "$@"
}
if ! count_copy_rows "$out/data.sql" "$out/platform-data.sql" | LC_ALL=C sort >"$work/dumped.tsv"; then
  problems+=("Döküm dosyası yarım kalmış (kapanmamış COPY bloğu).")
fi
# Boş platform tabloları dosyaya yazılmadığı için beklenen listeden de çıkarılır.
awk -F '\t' -v re="$platform_regex" '{ split($1, p, "."); if (p[1] ~ re && $2 == 0) next; print }' \
  "$out/meta/counts.tsv" >"$work/expected.tsv"
if ! diff_out="$(diff "$work/expected.tsv" "$work/dumped.tsv")"; then
  problems+=("Dökümdeki satır sayıları veritabanıyla eşleşmiyor (< veritabanı, > döküm):"$'\n'"$diff_out")
fi

app_tables="$(awk -F '\t' -v re="$internal_regex" '{ split($1, p, "."); if (p[1] !~ re) n++ } END { print n + 0 }' "$out/meta/counts.tsv")"
total_rows="$(awk -F '\t' '{ s += $2 } END { print s + 0 }' "$out/meta/counts.tsv")"
if [ "$app_tables" -lt "$min_app_tables" ]; then
  problems+=("Uygulama şemalarında $app_tables tablo var; en az $min_app_tables bekleniyordu.")
fi
for table in $require_rows; do
  rows="$(awk -F '\t' -v t="$table" '$1 == t { print $2 }' "$out/meta/counts.tsv")"
  if [ -z "$rows" ] || [ "$rows" -eq 0 ]; then
    problems+=("$table boş ya da dökümde yok.")
  fi
done
grep -q '^CREATE TABLE IF NOT EXISTS "public"."profiles"' "$out/schema.sql" \
  || problems+=("schema.sql public.profiles tablosunu içermiyor.")
[ -s "$out/meta/objects.tsv" ] || problems+=("Nesne parmak izi (meta/objects.tsv) boş.")

# En az yetki denetimi: yazabilen bir rolle çalışılıyorsa uyar (yedeği engellemez).
superuser="$(awk -F '\t' '$1 == "superuser" { print $2 }' "$out/meta/role-check.tsv")"
writable="$(awk -F '\t' '$1 == "writable_tables" { print $2 }' "$out/meta/role-check.tsv")"
if [ "$superuser" = "t" ] || [ "${writable:-0}" -gt 0 ]; then
  msg="Yedek bağlantısı yazma yetkili bir rolle yapılıyor (${writable:-?} tabloya yazabiliyor). Salt-okunur yedek rolünü kullanın: docs/DATABASE_BACKUP.md."
  if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::warning::$msg"; else echo "UYARI: $msg" >&2; fi
fi

{
  printf 'format\tlumimate-db-backup/1\n'
  printf 'created_at\t%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  cat "$out/meta/server.tsv"
  printf 'pg_dump\t%s\n' "$(pg_dump --version)"
  printf 'internal_schema_regex\t%s\n' "$internal_regex"
  printf 'app_tables\t%s\n' "$app_tables"
  printf 'total_rows\t%s\n' "$total_rows"
  if [ -n "${GITHUB_SHA:-}" ]; then printf 'git_sha\t%s\n' "$GITHUB_SHA"; fi
  if [ -n "${GITHUB_RUN_ID:-}" ]; then
    printf 'run\t%s/%s/actions/runs/%s\n' "${GITHUB_SERVER_URL:-}" "${GITHUB_REPOSITORY:-}" "$GITHUB_RUN_ID"
  fi
  printf 'verified\t%s\n' "$([ ${#problems[@]} -eq 0 ] && echo yes || echo no)"
} >"$out/meta/manifest.tsv"
rm -f "$out/meta/server.tsv" "$out/meta/role-check.tsv"

(cd "$out" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum >"$work/SHA256SUMS")
mv "$work/SHA256SUMS" "$out/SHA256SUMS"

size() { du -k "$1" | awk '{ print $1 " KB" }'; }
tables="$(wc -l <"$out/meta/counts.tsv" | tr -d ' ')"
migrations="$(wc -l <"$out/meta/migrations.tsv" | tr -d ' ')"
last_migration="$(tail -n 1 "$out/meta/migrations.tsv" | cut -f1)"
echo "Döküm: schema.sql $(size "$out/schema.sql"), data.sql $(size "$out/data.sql"), platform-data.sql $(size "$out/platform-data.sql")"
echo "Tablo: $tables (uygulama $app_tables), toplam satır: $total_rows, migration: $migrations (son $last_migration)"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "### Veritabanı dökümü"
    echo "- Tablo: $tables (uygulama $app_tables), toplam satır: $total_rows"
    echo "- Boyut: şema $(size "$out/schema.sql"), veri $(size "$out/data.sql"), platform $(size "$out/platform-data.sql")"
    echo "- Migration geçmişi: $migrations kayıt, son \`$last_migration\`"
  } >>"$GITHUB_STEP_SUMMARY"
fi

if [ ${#problems[@]} -gt 0 ]; then
  printf 'DOĞRULAMA HATASI: %s\n' "${problems[@]}" >&2
  exit 2
fi
echo "Döküm doğrulandı."
