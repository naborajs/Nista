-- Isolated anonymous usage telemetry schema for Nista on self-hosted VPS Supabase.
-- Zero Instagram data, zero usernames, zero cookies, zero URLs — only random install UUID + version + browser.

CREATE SCHEMA IF NOT EXISTS nista;

CREATE TABLE IF NOT EXISTS nista.installs (
  install_id uuid PRIMARY KEY,
  app_version text NOT NULL,
  browser text NOT NULL DEFAULT 'chromium',
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nista_installs_last_seen ON nista.installs (last_seen_at DESC);

ALTER TABLE nista.installs ENABLE ROW LEVEL SECURITY;

-- Block direct table reads/writes from anon/authenticated; allow only aggregate RPCs below.
REVOKE ALL ON TABLE nista.installs FROM anon, authenticated;

CREATE OR REPLACE FUNCTION nista.heartbeat(
  p_install_id uuid,
  p_app_version text,
  p_browser text DEFAULT 'chromium'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = nista, pg_temp
AS $$
BEGIN
  INSERT INTO nista.installs (install_id, app_version, browser, first_seen_at, last_seen_at)
  VALUES (
    p_install_id,
    left(coalesce(nullif(trim(p_app_version), ''), 'unknown'), 24),
    left(coalesce(nullif(trim(p_browser), ''), 'chromium'), 24),
    now(),
    now()
  )
  ON CONFLICT (install_id) DO UPDATE SET
    app_version = EXCLUDED.app_version,
    browser = EXCLUDED.browser,
    last_seen_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION nista.get_public_stats()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = nista, pg_temp
AS $$
  SELECT jsonb_build_object(
    'total_installs', (SELECT count(*) FROM nista.installs),
    'active_24h', (SELECT count(*) FROM nista.installs WHERE last_seen_at >= now() - interval '24 hours'),
    'active_7d', (SELECT count(*) FROM nista.installs WHERE last_seen_at >= now() - interval '7 days'),
    'active_30d', (SELECT count(*) FROM nista.installs WHERE last_seen_at >= now() - interval '30 days')
  );
$$;

GRANT USAGE ON SCHEMA nista TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION nista.heartbeat(uuid, text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION nista.get_public_stats() TO anon, authenticated, service_role;
