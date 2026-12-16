-- ONE FILE, RUN AGAINST BOTH DATABASES. That is the point: the production
-- catalog and the migration-built catalog must be read by IDENTICAL queries, or
-- the comparison can report a difference that exists only in how it looked.
-- (An earlier hand comparison of two function bodies did exactly that — one side
-- stripped leading whitespace and the other did not, and both functions came out
-- "different" by exactly 2 characters.)
--
-- pg_catalog ONLY, NEVER information_schema. The production side connects as the
-- grantless `schema_reader` role, and information_schema views are
-- PRIVILEGE-FILTERED — `columns`, `table_privileges` and `column_privileges` all
-- carry a pg_has_role/has_*_privilege predicate, so a role with no grants sees
-- NOTHING through them and the dump would be silently empty. pg_catalog tables
-- carry PUBLIC SELECT (pg_class's ACL includes `=r/supabase_admin`), so a
-- grantless role reads all of this and not one row of user data.
--
-- Output is TSV, one record per line, first column is the record kind. Ordering is
-- deterministic so the two dumps are directly comparable.

\pset tuples_only on
\pset format unaligned
\pset fieldsep '\t'
\pset footer off

-- ---------------------------------------------------------------- TABLES
SELECT 'TABLE', c.relname
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
ORDER BY c.relname;

-- ---------------------------------------------------------------- COLUMNS
-- name, type, notnull and default. Nullability and default both matter: the
-- missing detected_subscriptions.currency was NOT NULL DEFAULT 'EUR', and a
-- column that matched on name and type but not on those would still break writes.
SELECT 'COLUMN',
       c.relname || '.' || a.attname,
       format_type(a.atttypid, a.atttypmod),
       a.attnotnull::text,
       coalesce(pg_get_expr(ad.adbin, ad.adrelid), '-')
FROM pg_catalog.pg_attribute a
JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN pg_catalog.pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
WHERE n.nspname = 'public' AND c.relkind = 'r'
  AND a.attnum > 0 AND NOT a.attisdropped
ORDER BY c.relname, a.attname;

-- ---------------------------------------------------------------- RLS STATE
-- Whether RLS is enabled at all. A table with perfect policies and RLS switched
-- off has no protection, and the policy list alone cannot show that.
SELECT 'RLS', c.relname, c.relrowsecurity::text, c.relforcerowsecurity::text
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
ORDER BY c.relname;

-- ---------------------------------------------------------------- POLICIES
-- Built from pg_policy directly rather than the pg_policies view, so the shape
-- cannot change under us with a Postgres version bump.
SELECT 'POLICY',
       c.relname,
       p.polname,
       CASE p.polcmd WHEN 'r' THEN 'SELECT' WHEN 'a' THEN 'INSERT'
                     WHEN 'w' THEN 'UPDATE' WHEN 'd' THEN 'DELETE'
                     ELSE 'ALL' END,
       coalesce((SELECT string_agg(r.rolname, ',' ORDER BY r.rolname)
                 FROM pg_catalog.pg_roles r WHERE r.oid = ANY (p.polroles)), 'PUBLIC'),
       regexp_replace(coalesce(pg_get_expr(p.polqual, p.polrelid), 'NULL'), '\s+', ' ', 'g'),
       regexp_replace(coalesce(pg_get_expr(p.polwithcheck, p.polrelid), 'NULL'), '\s+', ' ', 'g')
FROM pg_catalog.pg_policy p
JOIN pg_catalog.pg_class c ON c.oid = p.polrelid
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
ORDER BY c.relname, p.polname, p.polcmd;

-- ---------------------------------------------------------------- TABLE GRANTS
-- NULL relacl means DEFAULT privileges apply, and aclexplode over NULL returns
-- NOTHING — so "no rows" would read as "no grants" when it can mean the opposite.
-- A NULL is therefore emitted EXPLICITLY as its own record rather than as silence.
SELECT 'TGRANT-DEFAULT', c.relname, '(relacl is NULL — default privileges apply)'
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relacl IS NULL
ORDER BY c.relname;

SELECT 'TGRANT', c.relname, g.rolname, ae.privilege_type
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN LATERAL aclexplode(c.relacl) ae
JOIN pg_catalog.pg_roles g ON g.oid = ae.grantee
WHERE n.nspname = 'public' AND c.relkind = 'r'
  AND g.rolname IN ('anon', 'authenticated')
ORDER BY c.relname, g.rolname, ae.privilege_type;

-- ---------------------------------------------------------------- COLUMN GRANTS
-- Same NULL caveat: attacl NULL means "no column-specific grant", which is the
-- normal case and is NOT the same as "no access" — the table grant still applies.
-- Only non-NULL attacl is emitted, because that is the deliberate narrowing
-- (hp-8's per-column re-grant on user_profiles, hp-10's on insights).
SELECT 'CGRANT', c.relname, a.attname, g.rolname, ae.privilege_type
FROM pg_catalog.pg_attribute a
JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN LATERAL aclexplode(a.attacl) ae
JOIN pg_catalog.pg_roles g ON g.oid = ae.grantee
WHERE n.nspname = 'public' AND c.relkind = 'r'
  AND a.attnum > 0 AND NOT a.attisdropped
  AND g.rolname IN ('anon', 'authenticated')
ORDER BY c.relname, a.attname, g.rolname, ae.privilege_type;

-- ---------------------------------------------------------------- FUNCTIONS
-- TWO hashes per function, deliberately.
--   raw        exact definition — catches everything, including comment edits
--   normalised comments stripped, whitespace collapsed — catches BEHAVIOUR
-- The comparator uses the PAIR to classify a mismatch: raw differs while
-- normalised matches is COSMETIC; normalised differs is BEHAVIOURAL.
--
-- The normalised form is for CLASSIFICATION ONLY and is never the sole basis for
-- calling two functions equal, because `--` also appears inside string literals
-- and stripping it there would corrupt the text being compared. Same class as a
-- regex for MAD matching inside "made".
--
-- prosecdef and proconfig are separate fields: SECURITY DEFINER and a pinned
-- search_path are security properties, and seed_user_categories differs between
-- production and the migrations on exactly the second one.
SELECT 'FUNCTION',
       n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
       md5(regexp_replace(pg_get_functiondef(p.oid), '\s+', ' ', 'g')),
       md5(lower(regexp_replace(regexp_replace(pg_get_functiondef(p.oid), '--[^\n]*', '', 'g'), '\s+', ' ', 'g'))),
       p.prosecdef::text,
       coalesce(array_to_string(p.proconfig, ','), '(none)')
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname IN ('public', 'private')
ORDER BY 2;

-- ---------------------------------------------------------------- TRIGGERS
-- Public tables' triggers, PLUS triggers the APP puts on auth.* tables - those
-- whose function lives in public/private (on_auth_user_created; since
-- 20261119100000 on_auth_user_deleted_remove_invitations, the whole P2 email fix).
-- Until 2026-11-19 this read public only, so a missing or AFTER-instead-of-BEFORE
-- auth trigger in production passed this gate while the function body matched.
-- GoTrue's own auth triggers (functions in auth) stay out. Public tables keep their
-- bare relname so existing keys do not move; auth tables are schema-qualified.
-- Checked before the change: both sides hash on_auth_user_created identically.
SELECT 'TRIGGER',
       CASE WHEN n.nspname = 'public' THEN c.relname ELSE n.nspname || '.' || c.relname END,
       t.tgname,
       md5(regexp_replace(pg_get_triggerdef(t.oid), '\s+', ' ', 'g'))
FROM pg_catalog.pg_trigger t
JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
JOIN pg_catalog.pg_proc f ON f.oid = t.tgfoid
JOIN pg_catalog.pg_namespace fn ON fn.oid = f.pronamespace
WHERE NOT t.tgisinternal
  AND (n.nspname = 'public' OR (n.nspname = 'auth' AND fn.nspname IN ('public', 'private')))
ORDER BY 2, 3;

-- ---------------------------------------------------------------- ENVIRONMENT
-- WHY THESE ARE HERE. The schema comparison found a Postgres MAJOR VERSION
-- mismatch (local 15, production 17) by accident: PG17 added the MAINTAIN
-- privilege, which happened to show up in aclexplode as 52 phantom grant
-- differences. A version difference that changed BEHAVIOUR without changing the
-- catalog's shape would have been invisible to the same check.
--
-- So the environment is compared explicitly rather than inferred from artefacts.
-- server_version_num is a HARD assertion in the comparator; the rest are reported
-- as classification, because most are irrelevant to what the RLS suite proves and
-- the ones that matter should be named rather than guessed at.

-- SESSION-VISIBLE settings. Deliberately NARROW: search_path and
-- statement_timeout are NOT here, because they are properties of the connecting
-- ROLE rather than of the database. Including them compared the production
-- reader's session against the local superuser's and reported two differences
-- that said nothing about either database — production shows
-- '"$user", public, extensions' when read as `postgres` and '"$user", public'
-- when read as `schema_reader`. Per-role settings are dumped separately below,
-- from pg_db_role_setting, which IS database state.
--
-- THE DISTINCTION IN ONE LINE: pg_settings and SHOW return a SESSION-SCOPED
-- ANSWER — what this connection sees, which depends on who connected — whereas
-- pg_db_role_setting returns STATE. Comparing two session-scoped answers from
-- differently-authenticated sessions produces differences that belong to neither
-- database.
SELECT 'SETTING', name, setting
FROM pg_catalog.pg_settings
WHERE name IN (
  'server_version', 'server_version_num', 'server_encoding',
  'TimeZone', 'DateStyle', 'IntervalStyle', 'standard_conforming_strings',
  'row_security', 'default_transaction_isolation',
  'transform_null_equals', 'array_nulls', 'backslash_quote',
  'default_text_search_config', 'bytea_output'
)
ORDER BY name;

-- PER-ROLE / PER-DATABASE settings, from the catalog rather than from whatever
-- session happens to be reading. This is where Supabase pins statement_timeout
-- and search_path per role, and it is the form that matters: a SECURITY DEFINER
-- function WITHOUT a pinned search_path resolves differently if the role's
-- search_path differs, which is precisely what migration 038 hardened against.
-- Restricted to the roles the application actually uses.
-- VALUES OF SECRET-SHAPED SETTINGS ARE REDACTED, replaced by an md5 of the value.
-- pg_db_role_setting can hold credentials — app.settings.jwt_secret is set here on
-- a local Supabase stack — and this dump is printed into CI logs and uploaded as
-- an artifact on failure. The md5 keeps the comparison working: a value that
-- CHANGES still shows as drift, without the value itself ever being published.
-- (The local stack's jwt_secret is Supabase's public documented dev value, but
-- the check must not depend on the secret being harmless.)
SELECT 'ROLESETTING',
       coalesce(r.rolname, '(all roles)') || '|' || split_part(cfg, '=', 1),
       CASE
         WHEN split_part(cfg, '=', 1) ~* '(secret|password|passwd|key|token|credential|dsn)'
           THEN split_part(cfg, '=', 1) || '=<redacted md5:' || md5(cfg) || '>'
         ELSE cfg
       END
FROM pg_catalog.pg_db_role_setting drs
LEFT JOIN pg_catalog.pg_roles r ON r.oid = drs.setrole
CROSS JOIN LATERAL unnest(drs.setconfig) AS cfg
WHERE r.rolname IS NULL OR r.rolname IN ('anon', 'authenticated', 'service_role', 'authenticator')
ORDER BY 2;

-- Collation and the locale PROVIDER. Provider matters on its own: ICU and libc
-- order and compare text differently, and text comparison appears inside policy
-- predicates. Production uses ICU (datlocprovider = 'i').
SELECT 'DBPROPS', 'collation',
       'encoding=' || pg_encoding_to_char(encoding)
       || ' collate=' || datcollate
       || ' ctype=' || datctype
       || ' locale_provider=' || datlocprovider::text
FROM pg_catalog.pg_database
WHERE datname = current_database();

-- Extension NAME, VERSION and SCHEMA. The uuid-ossp schema difference is already
-- an allowlisted finding; a version difference in pgcrypto or uuid-ossp would
-- change generated values and has never been checked at all.
SELECT 'EXTENSION', e.extname, e.extversion || ' schema=' || n.nspname
FROM pg_catalog.pg_extension e
JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
ORDER BY e.extname;

-- ============================================================================
-- THE BLIND SPOTS, CLOSED (2026-12-16). The last migrations were verified by
-- hand-run before/after snapshots of exactly these; now they are compared every
-- day. Each kind has a non-vacuity floor and a must-find in compare.test.ts.
-- All read pg_catalog, which schema_reader may read without any grant (checked
-- by running these as schema_reader on production's Postgres image).
--
--   FOWNER      function owner                 (SECURITY DEFINER runs as the owner)
--   FGRANT      EXECUTE per role, incl. PUBLIC (a dropped REVOKE on a definer function)
--   CONSTRAINT  CHECK, FK with its ON DELETE / ON UPDATE, UNIQUE, PK, EXCLUDE
--   INDEX       the full definition, incl. a partial index's predicate
--   ROLE        attributes and memberships of the app's roles
--   DEFACL      default privileges in public: what a NEW table gets. Supabase
--               announced it would stop exposing new tables for existing projects
--               from 2026-10-30; production still grants (2026-12-16). If it ever
--               switches, this kind goes red the next day.
-- SECURITY DEFINER and the function's settings (search_path) are already in the
-- FUNCTION kind above.
-- ============================================================================

-- FOWNER: who owns each function in public and private.
SELECT 'FOWNER',
       n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
       pg_get_userbyid(p.proowner)
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname IN ('public', 'private')
ORDER BY 2;

-- FGRANT: EXECUTE per role. acldefault fills in what a NULL proacl means (PUBLIC may
-- execute), so "never revoked" and "granted" read the same on both sides.
SELECT 'FGRANT',
       n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
       CASE WHEN ae.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(ae.grantee) END,
       ae.privilege_type
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) ae
WHERE n.nspname IN ('public', 'private')
  AND (ae.grantee = 0 OR pg_get_userbyid(ae.grantee) IN
       ('anon', 'authenticated', 'service_role', 'schema_reader'))
ORDER BY 2, 3;

-- CONSTRAINT: CHECK, FOREIGN KEY (with ON DELETE / ON UPDATE), UNIQUE, PRIMARY KEY,
-- EXCLUDE, as Postgres itself writes them.
SELECT 'CONSTRAINT',
       CASE WHEN n.nspname = 'public' THEN c.relname ELSE n.nspname || '.' || c.relname END,
       co.conname,
       co.contype::text,
       regexp_replace(pg_get_constraintdef(co.oid), '\s+', ' ', 'g')
FROM pg_catalog.pg_constraint co
JOIN pg_catalog.pg_class c ON c.oid = co.conrelid
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname IN ('public', 'private') AND co.contype IN ('c', 'f', 'u', 'p', 'x')
ORDER BY 2, 3;

-- INDEX: the full definition, including partial-index predicates and expressions.
SELECT 'INDEX',
       CASE WHEN n.nspname = 'public' THEN t.relname ELSE n.nspname || '.' || t.relname END,
       i.relname,
       regexp_replace(pg_get_indexdef(x.indexrelid), '\s+', ' ', 'g')
FROM pg_catalog.pg_index x
JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid
JOIN pg_catalog.pg_class t ON t.oid = x.indrelid
JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname IN ('public', 'private')
ORDER BY 2, 3;

-- ROLE: the attributes of the app's roles, and which of them each one is a member of.
SELECT 'ROLE',
       r.rolname,
       'login=' || r.rolcanlogin || ' inherit=' || r.rolinherit || ' bypassrls=' || r.rolbypassrls
       || ' super=' || r.rolsuper || ' createrole=' || r.rolcreaterole
       || ' createdb=' || r.rolcreatedb || ' replication=' || r.rolreplication
       || ' connlimit=' || r.rolconnlimit,
       coalesce((SELECT string_agg(g.rolname, ',' ORDER BY g.rolname)
                 FROM pg_catalog.pg_auth_members m
                 JOIN pg_catalog.pg_roles g ON g.oid = m.roleid
                 WHERE m.member = r.oid
                   AND g.rolname IN ('anon', 'authenticated', 'service_role', 'authenticator',
                                     'schema_reader')), '(none)')
FROM pg_catalog.pg_roles r
WHERE r.rolname IN ('anon', 'authenticated', 'service_role', 'authenticator', 'schema_reader')
ORDER BY 2;

-- DEFACL: the default privileges in public (what a NEW table, sequence or function gets).
SELECT 'DEFACL',
       pg_get_userbyid(d.defaclrole),
       d.defaclobjtype::text,
       CASE WHEN ae.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(ae.grantee) END,
       ae.privilege_type
FROM pg_catalog.pg_default_acl d
JOIN pg_catalog.pg_namespace n ON n.oid = d.defaclnamespace
CROSS JOIN LATERAL aclexplode(d.defaclacl) ae
WHERE n.nspname = 'public'
  AND pg_get_userbyid(d.defaclrole) IN ('postgres', 'supabase_admin')
ORDER BY 2, 3, 4, 5;
