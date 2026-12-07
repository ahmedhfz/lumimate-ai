-- Uygulama şemalarının yapı ve yetki parmak izi. dump.sh yedeğin alındığı veritabanında,
-- restore-check.sh geri yüklenen veritabanında aynı sorguyu çalıştırır; iki çıktı birebir aynı
-- olmalıdır. Satır biçimi (sekmeyle ayrılmış): tür, şema, ad, yetki listesi, ayrıntı.
-- Gerekli psql değişkeni: internal_regex (Supabase'in yönettiği şemalar, dump.sh'de tanımlı).
-- Uzantıların oluşturduğu nesneler dışarıda bırakılır (sürümleri ortama göre değişebilir).
-- İfadelerden (check, politika, indeks, varsayılan) parantezler atılarak özetlenir: Postgres
-- "a BETWEEN x AND y AND b" gibi ifadeleri ilk kayıtta iç içe, döküm/geri yüklemeden sonra düz
-- parantezle yazar; anlam aynıdır. Fonksiyon gövdeleri metin olarak saklandığından birebir özetlenir.
WITH app_ns AS (
  SELECT oid, nspname, nspowner, nspacl FROM pg_namespace WHERE nspname !~ :'internal_regex'
),
ext_member AS (
  SELECT classid, objid FROM pg_depend WHERE deptype = 'e'
),
rows AS (
  -- Şemalar
  -- (text dönüşümleri: name tipi 63 karakterde keser, uzun fonksiyon imzaları birleşmesin)
  SELECT 'schema'::text AS kind, n.nspname::text AS schema, ''::text AS name,
         array_to_string(ARRAY(SELECT a::text FROM unnest(coalesce(n.nspacl, acldefault('n', n.nspowner))) a ORDER BY 1), ' ') AS acl,
         ('owner=' || pg_get_userbyid(n.nspowner))::text AS detail
  FROM app_ns n
  UNION ALL
  -- Tablo, görünüm, dizi: sahip, yetki, RLS ve kolon tanımları
  SELECT 'rel:' || c.relkind::text, n.nspname::text, c.relname::text,
         array_to_string(ARRAY(SELECT a::text FROM unnest(coalesce(c.relacl,
           acldefault((CASE WHEN c.relkind = 'S' THEN 's' ELSE 'r' END)::"char", c.relowner))) a ORDER BY 1), ' '),
         'owner=' || pg_get_userbyid(c.relowner)
           || ' rls=' || c.relrowsecurity || ' force_rls=' || c.relforcerowsecurity
           || ' columns=' || md5(coalesce((
                SELECT string_agg(att.attname || ' ' || format_type(att.atttypid, att.atttypmod)
                         || CASE WHEN att.attnotnull THEN ' not null' ELSE '' END
                         || coalesce(' default ' || regexp_replace(pg_get_expr(def.adbin, def.adrelid), '[()]', '', 'g'), '')
                         || CASE WHEN att.attidentity <> '' THEN ' identity ' || att.attidentity::text ELSE '' END
                         || CASE WHEN att.attgenerated <> '' THEN ' generated ' || att.attgenerated::text ELSE '' END,
                         ', ' ORDER BY att.attnum)
                FROM pg_attribute att
                LEFT JOIN pg_attrdef def ON def.adrelid = att.attrelid AND def.adnum = att.attnum
                WHERE att.attrelid = c.oid AND att.attnum > 0 AND NOT att.attisdropped), ''))
           || CASE WHEN c.relkind IN ('v', 'm') THEN ' view=' || md5(regexp_replace(pg_get_viewdef(c.oid), '[()]', '', 'g')) ELSE '' END
  FROM pg_class c JOIN app_ns n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
    AND NOT EXISTS (SELECT 1 FROM ext_member e WHERE e.classid = 'pg_class'::regclass AND e.objid = c.oid)
  UNION ALL
  -- Kolon düzeyi yetkiler (ör. profiles üzerinde kolon bazlı update)
  SELECT 'column_acl', n.nspname, c.relname || '.' || att.attname,
         array_to_string(ARRAY(SELECT a::text FROM unnest(att.attacl) a ORDER BY 1), ' '), ''
  FROM pg_attribute att
  JOIN pg_class c ON c.oid = att.attrelid
  JOIN app_ns n ON n.oid = c.relnamespace
  WHERE att.attacl IS NOT NULL AND att.attnum > 0 AND NOT att.attisdropped
  UNION ALL
  -- Fonksiyonlar: imza, sahip, yetki, security definer, search_path ve gövde özeti
  SELECT 'function:' || p.prokind::text, n.nspname,
         p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
         array_to_string(ARRAY(SELECT a::text FROM unnest(coalesce(p.proacl, acldefault('f', p.proowner))) a ORDER BY 1), ' '),
         'owner=' || pg_get_userbyid(p.proowner) || ' security_definer=' || p.prosecdef
           || ' volatile=' || p.provolatile::text || ' config=' || coalesce(array_to_string(p.proconfig, ';'), '')
           || ' returns=' || coalesce(pg_get_function_result(p.oid), '') || ' body=' || md5(coalesce(p.prosrc, ''))
  FROM pg_proc p JOIN app_ns n ON n.oid = p.pronamespace
  WHERE NOT EXISTS (SELECT 1 FROM ext_member e WHERE e.classid = 'pg_proc'::regclass AND e.objid = p.oid)
  UNION ALL
  -- RLS politikaları
  SELECT 'policy', n.nspname, c.relname || '.' || pol.polname,
         array_to_string(ARRAY(SELECT CASE WHEN r = 0 THEN 'public' ELSE pg_get_userbyid(r) END
                               FROM unnest(pol.polroles) r ORDER BY 1), ' '),
         'cmd=' || pol.polcmd::text || ' permissive=' || pol.polpermissive
           || ' using=' || md5(regexp_replace(coalesce(pg_get_expr(pol.polqual, pol.polrelid), ''), '[()]', '', 'g'))
           || ' check=' || md5(regexp_replace(coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), ''), '[()]', '', 'g'))
  FROM pg_policy pol
  JOIN pg_class c ON c.oid = pol.polrelid
  JOIN app_ns n ON n.oid = c.relnamespace
  UNION ALL
  -- Tetikleyiciler
  SELECT 'trigger', n.nspname, c.relname || '.' || t.tgname, '',
         'enabled=' || t.tgenabled::text || ' def=' || md5(regexp_replace(pg_get_triggerdef(t.oid), '[()]', '', 'g'))
  FROM pg_trigger t
  JOIN pg_class c ON c.oid = t.tgrelid
  JOIN app_ns n ON n.oid = c.relnamespace
  WHERE NOT t.tgisinternal
  UNION ALL
  -- İndeksler
  SELECT 'index', n.nspname::text, c.relname::text, '', md5(regexp_replace(pg_get_indexdef(c.oid), '[()]', '', 'g'))
  FROM pg_class c JOIN app_ns n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('i', 'I')
  UNION ALL
  -- Kısıtlar (birincil/yabancı anahtar, check, unique)
  SELECT 'constraint', n.nspname, cl.relname || '.' || con.conname, '', md5(regexp_replace(pg_get_constraintdef(con.oid), '[()]', '', 'g'))
  FROM pg_constraint con
  JOIN pg_class cl ON cl.oid = con.conrelid
  JOIN app_ns n ON n.oid = cl.relnamespace
  UNION ALL
  -- Tipler (enum, domain, bağımsız composite)
  SELECT 'type:' || t.typtype::text, n.nspname::text, t.typname::text,
         array_to_string(ARRAY(SELECT a::text FROM unnest(coalesce(t.typacl, acldefault('T', t.typowner))) a ORDER BY 1), ' '),
         'owner=' || pg_get_userbyid(t.typowner) || ' labels=' || coalesce((
           SELECT string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid = t.oid), '')
  FROM pg_type t JOIN app_ns n ON n.oid = t.typnamespace
  WHERE t.typtype IN ('e', 'd')
     OR (t.typtype = 'c' AND (SELECT c.relkind FROM pg_class c WHERE c.oid = t.typrelid) = 'c')
  UNION ALL
  -- postgres rolünün uygulama şemalarındaki varsayılan yetkileri (gelecekte açılacak nesneler)
  SELECT 'default_acl', n.nspname, d.defaclobjtype::text,
         array_to_string(ARRAY(SELECT a::text FROM unnest(d.defaclacl) a ORDER BY 1), ' '),
         'role=' || pg_get_userbyid(d.defaclrole)
  FROM pg_default_acl d JOIN app_ns n ON n.oid = d.defaclnamespace
  WHERE d.defaclrole = 'postgres'::regrole
)
SELECT kind, schema, name, acl, regexp_replace(detail, '\s+', ' ', 'g')
FROM rows
ORDER BY kind COLLATE "C", schema COLLATE "C", name COLLATE "C";
