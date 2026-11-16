#!/usr/bin/env bash
# Açılmış (şifresi çözülmüş) bir yedeği boş, geçici bir yerel Supabase veritabanına geri yükler ve
# yedekteki satır sayıları ile yapı/yetki parmak iziyle karşılaştırır. CI her yedekte çalıştırır;
# elle geri yükleme provası ve yedekten tek tek kayıt kurtarmak için de kullanılır.
#
#   scripts/backup/restore-check.sh <açılmış-yedek-klasörü> [--keep]
#
#   --keep  Doğrulamadan sonra veritabanını açık bırakır; bağlantı adresi ve kapatma komutu yazdırılır.
#
# Ortam değişkenleri (isteğe bağlı):
#   SUPABASE_BIN        Supabase CLI komutu (varsayılan "supabase"; yerelde ör. "npx --yes supabase@2.109.1")
#   RESTORE_DB_PORT     geçici veritabanının portu (varsayılan 54360; yerel geliştirme 54322 ile çakışmaz)
#   RESTORE_PROJECT_ID  geçici Supabase projesinin adı (varsayılan lumimate-restore-check)
#   RESTORE_GOTRUE_VERSION  yerel Auth şemasını canlıdaki GoTrue sürümüyle kurar (ör. v2.190.0;
#                       `supabase link` sonrası supabase/.temp/gotrue-version'da yazar). Canlı Auth
#                       yerelden yeniyse auth verisinin de yüklenmesi için gerekir.
#
# Gerekenler: Docker, Supabase CLI, psql, bash, awk, sha256sum.
#
# Yükleme sırası "schema.sql ile kurulum" yoludur (docs/DATABASE_BACKUP.md, Yol B): postgres rolünün
# public şemasındaki varsayılan yetkileri temizlenir, schema.sql, platform-data.sql ve data.sql yüklenir.
set -euo pipefail

backup="${1:?Kullanım: restore-check.sh <açılmış-yedek-klasörü> [--keep]}"
keep=false
if [ "${2:-}" = "--keep" ]; then keep=true; fi
read -r -a supabase_bin <<<"${SUPABASE_BIN:-supabase}"
port="${RESTORE_DB_PORT:-54360}"
project_id="${RESTORE_PROJECT_ID:-lumimate-restore-check}"

native_path() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }
note() { echo "$*"; if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "- $*" >>"$GITHUB_STEP_SUMMARY"; fi; }
warn() { if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::warning::$*"; else echo "UYARI: $*" >&2; fi; }

backup="$(cd "$backup" && pwd)"
for f in SHA256SUMS schema.sql data.sql platform-data.sql meta/manifest.tsv meta/counts.tsv meta/objects.tsv meta/fingerprint.sql; do
  [ -f "$backup/$f" ] || { echo "Yedekte $f yok: $backup" >&2; exit 1; }
done
(cd "$backup" && sha256sum --quiet -c SHA256SUMS) || { echo "SHA256SUMS tutmuyor: yedek bozuk." >&2; exit 1; }

manifest() { awk -F '\t' -v k="$1" '$1 == k { print $2 }' "$backup/meta/manifest.tsv"; }
internal_regex="$(manifest internal_schema_regex)"
major="$(manifest server_version | cut -d. -f1)"
if [ -z "$internal_regex" ] || [ -z "$major" ]; then
  echo "manifest.tsv eksik." >&2
  exit 1
fi

work="$(mktemp -d)"
workdir="$work/project"
started=false
cleanup() {
  local code=$?
  if $started && ! $keep; then
    "${supabase_bin[@]}" --workdir "$(native_path "$workdir")" stop --no-backup >/dev/null 2>&1 || true
  fi
  if ! $keep; then rm -rf "$work"; fi
  exit "$code"
}
trap cleanup EXIT

# 1) Boş, geçici bir Supabase veritabanı (migration yok). Realtime kapalı: yedekte realtime verisi yok.
mkdir -p "$workdir/supabase"
cat >"$workdir/supabase/config.toml" <<TOML
project_id = "$project_id"

[db]
port = $port
shadow_port = $((port - 2))
major_version = $major

[db.seed]
enabled = false

[realtime]
enabled = false
TOML
if [ -n "${RESTORE_GOTRUE_VERSION:-}" ]; then
  mkdir -p "$workdir/supabase/.temp"
  printf '%s' "$RESTORE_GOTRUE_VERSION" >"$workdir/supabase/.temp/gotrue-version"
fi
# Portta başka bir PostgreSQL varsa (ör. yerel geliştirme veritabanı) ona yazmamak için dur.
if pg_isready -q -h 127.0.0.1 -p "$port" -t 2; then
  echo "127.0.0.1:$port üzerinde zaten bir PostgreSQL çalışıyor. Başka bir port seçin: RESTORE_DB_PORT=..." >&2
  exit 1
fi
echo "Geçici veritabanı başlatılıyor (port $port)..."
started=true
"${supabase_bin[@]}" --workdir "$(native_path "$workdir")" db start

export PGPASSWORD=postgres
export PGOPTIONS="-c client_min_messages=warning"
db_url="postgresql://postgres@127.0.0.1:$port/postgres"
psql_base=(psql --dbname="$db_url" -X -q -v ON_ERROR_STOP=1 -v VERBOSITY=terse -v SHOW_CONTEXT=never)

# Yalnız yeni açılmış, boş bir Supabase veritabanına yazılır: uygulama şemasında tablo varsa dur.
target_state="$("${psql_base[@]}" -At -v internal_regex="$internal_regex" <<'SQL' | tr -d '\r'
SELECT (SELECT count(*) FROM pg_roles WHERE rolname = 'supabase_admin') || ' '
    || (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind = 'r' AND n.nspname !~ :'internal_regex');
SQL
)"
if [ "$target_state" != "1 0" ]; then
  echo "Hedef yeni ve boş bir Supabase veritabanı değil (supabase_admin rolü, uygulama tablosu: $target_state). Durduruldu." >&2
  exit 1
fi

# 2) postgres rolünün uygulama şemalarındaki varsayılan yetkilerini temizle. Böylece schema.sql'deki
#    tablolar yalnız yedekteki GRANT'ları alır; hedefin varsayılanları (ör. anon'a otomatik yetki)
#    karışmaz. schema.sql sonunda yedekteki varsayılan yetkileri yeniden kurar.
"${psql_base[@]}" -v internal_regex="$internal_regex" <<'SQL'
SELECT DISTINCT format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA %I REVOKE ALL ON %s FROM %s',
         n.nspname,
         CASE d.defaclobjtype WHEN 'r' THEN 'TABLES' WHEN 'S' THEN 'SEQUENCES' WHEN 'f' THEN 'FUNCTIONS'
                              WHEN 'T' THEN 'TYPES' END,
         CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(a.grantee)) END)
FROM pg_default_acl d
JOIN pg_namespace n ON n.oid = d.defaclnamespace
CROSS JOIN LATERAL aclexplode(d.defaclacl) a
WHERE d.defaclrole = 'postgres'::regrole AND n.nspname !~ :'internal_regex' AND d.defaclobjtype IN ('r', 'S', 'f', 'T')
\gexec
SQL

# 3) Şema (tek transaction)
echo "schema.sql yükleniyor..."
"${psql_base[@]}" --single-transaction -f "$backup/schema.sql" >"$work/schema.log"

# 4) Platform verisi. Hedefteki auth/storage tabloları Supabase CLI'nin servis sürümünden gelir ve
#    canlıdakinden farklı kolonlara sahip olabilir. Dosyada yalnız dolu tablolar vardır; bunların
#    bütün kolonları hedefte varsa yüklenir, yoksa uyarıyla atlanır (canlıya geri yüklemede hedef
#    hep daha yeni sürümdedir, bkz. docs/DATABASE_BACKUP.md).
awk '
  /^COPY "/ {
    line = $0; sub(/^COPY "/, "", line); split(line, a, "\"")
    cols = $0; sub(/^[^(]*\(/, "", cols); sub(/\) FROM stdin;$/, "", cols)
    n = split(cols, c, ", ")
    for (i = 1; i <= n; i++) { col = c[i]; gsub(/"/, "", col); print a[1] "\t" a[3] "\t" col }
  }
' "$backup/platform-data.sql" >"$work/platform-columns.tsv"
missing="$("${psql_base[@]}" -At <<SQL | tr -d '\r'
CREATE TEMP TABLE expected_columns (schema_name text, table_name text, column_name text);
\copy expected_columns FROM '$(native_path "$work/platform-columns.tsv")'
SELECT e.schema_name || '.' || e.table_name || '.' || e.column_name
FROM expected_columns e
WHERE NOT EXISTS (
  SELECT 1 FROM pg_attribute a
  JOIN pg_class c ON c.oid = a.attrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = e.schema_name AND c.relname = e.table_name AND a.attname = e.column_name
    AND a.attnum > 0 AND NOT a.attisdropped)
ORDER BY 1;
SQL
)"
platform_loaded=false
if [ -z "$missing" ]; then
  echo "platform-data.sql yükleniyor..."
  "${psql_base[@]}" --single-transaction -f "$backup/platform-data.sql" >"$work/platform.log"
  platform_loaded=true
else
  warn "Platform verisi (auth/storage) bu yerel Supabase sürümüne yüklenemiyor, atlandı. Canlıda olup yerelde olmayan kolonlar: $(echo "$missing" | tr '\n' ' ')"
fi

# 5) Uygulama verisi (tetikleyiciler kapalı, tek transaction)
echo "data.sql yükleniyor..."
"${psql_base[@]}" --single-transaction -f "$backup/data.sql" >"$work/data.log"

# 6) Karşılaştırma: satır sayıları ve yapı/yetki parmak izi
awk -F '\t' -v re="$internal_regex" -v platform="$platform_loaded" '
  { split($1, p, ".") }
  p[1] !~ re { print; next }
  platform == "true" && $2 > 0 { print }
' "$backup/meta/counts.tsv" | LC_ALL=C sort >"$work/expected-counts.tsv"
"${psql_base[@]}" -At -F $'\t' <<SQL >"$work/restored-counts.tsv"
CREATE TEMP TABLE expected (name text, row_count bigint);
\copy expected FROM '$(native_path "$work/expected-counts.tsv")'
SELECT CASE WHEN c.oid IS NULL THEN format('SELECT %L, -1', e.name)
            ELSE format('SELECT %L, count(*) FROM %I.%I', e.name, n.nspname, c.relname) END
FROM expected e
LEFT JOIN pg_namespace n ON n.nspname = split_part(e.name, '.', 1)
LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = split_part(e.name, '.', 2)
ORDER BY e.name
\gexec
SQL

"${psql_base[@]}" -At -F $'\t' -P null='' -v internal_regex="$internal_regex" \
  -f "$backup/meta/fingerprint.sql" >"$work/restored-objects.tsv"

# Windows'taki psql satır sonuna \r ekler; karşılaştırmadan önce iki taraf da normalleştirilir.
normalize() { tr -d '\r' <"$1" | LC_ALL=C sort >"$1.norm"; }
cp "$backup/meta/objects.tsv" "$work/backup-objects.tsv"
for f in expected-counts.tsv restored-counts.tsv backup-objects.tsv restored-objects.tsv; do normalize "$work/$f"; done

problems=()
if ! counts_diff="$(diff "$work/expected-counts.tsv.norm" "$work/restored-counts.tsv.norm")"; then
  problems+=("Geri yüklenen satır sayıları yedekle eşleşmiyor (< yedek, > geri yüklenen; -1 = tablo yok):"$'\n'"$counts_diff")
fi
if ! objects_diff="$(diff "$work/backup-objects.tsv.norm" "$work/restored-objects.tsv.norm")"; then
  problems+=("Geri yüklenen yapı/yetki yedektekinden farklı (< yedek, > geri yüklenen; ilk 60 satır):"$'\n'"$(sed -n '1,60p' <<<"$objects_diff")")
fi

tables="$(wc -l <"$work/expected-counts.tsv" | tr -d ' ')"
rows="$(awk -F '\t' '{ s += $2 } END { print s + 0 }' "$work/expected-counts.tsv")"
objects="$(wc -l <"$backup/meta/objects.tsv" | tr -d ' ')"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "### Geri yükleme denemesi" >>"$GITHUB_STEP_SUMMARY"; fi
note "Geri yükleme: $tables tablo, $rows satır karşılaştırıldı; $objects yapı/yetki satırı karşılaştırıldı; platform verisi $($platform_loaded && echo yüklendi || echo atlandı)."

if [ ${#problems[@]} -gt 0 ]; then
  printf 'GERİ YÜKLEME DOĞRULAMA HATASI: %s\n' "${problems[@]}" >&2
  exit 2
fi
echo "Geri yükleme doğrulandı."
if $keep; then
  echo "Veritabanı açık: postgresql://postgres:postgres@127.0.0.1:$port/postgres"
  echo "Kapatmak için: ${supabase_bin[*]} --workdir \"$(native_path "$workdir")\" stop --no-backup"
fi
