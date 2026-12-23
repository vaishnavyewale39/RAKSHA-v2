-- ============================================================================
-- RAKSHA v2.0 — Complete Production Supabase Schema & RLS Migration
-- Run this migration in your Supabase SQL Editor.
-- Safe to run multiple times (idempotent DDL & policies).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. User Preferences (thresholdSensitivity)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  threshold_sensitivity INTEGER NOT NULL DEFAULT 60
    CHECK (threshold_sensitivity BETWEEN 15 AND 90),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 2. Trusted Contacts
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trusted_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  client_key TEXT,
  name TEXT NOT NULL,
  relationship TEXT,
  phone TEXT,
  email TEXT,
  priority TEXT NOT NULL DEFAULT 'Primary',
  status TEXT NOT NULL DEFAULT 'Active'
    CHECK (status IN ('Active', 'Disabled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_trusted_contacts_user_client_key UNIQUE (user_id, client_key)
);

CREATE INDEX IF NOT EXISTS idx_trusted_contacts_user_id
  ON public.trusted_contacts (user_id);

-- ----------------------------------------------------------------------------
-- 3. Secret Phrases (Strictly Private per User)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.secret_phrases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  client_key TEXT,
  phrase TEXT NOT NULL,
  condition TEXT NOT NULL,
  action TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_secret_phrases_user_client_key UNIQUE (user_id, client_key)
);

CREATE INDEX IF NOT EXISTS idx_secret_phrases_user_id
  ON public.secret_phrases (user_id);

-- ----------------------------------------------------------------------------
-- 4. Emergency Alerts & Acknowledgements
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.emergency_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  incident_type TEXT NOT NULL,
  incident_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  location JSONB,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'partially_acknowledged', 'acknowledged', 'resolved', 'expired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_emergency_alerts_user_id
  ON public.emergency_alerts (user_id);

CREATE INDEX IF NOT EXISTS idx_emergency_alerts_created_at
  ON public.emergency_alerts (created_at DESC);

CREATE TABLE IF NOT EXISTS public.emergency_acknowledgements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  alert_id UUID NOT NULL REFERENCES public.emergency_alerts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL,
  contact_name TEXT NOT NULL,
  contact_relationship TEXT,
  token_hash TEXT NOT NULL UNIQUE,
  token_expires_at TIMESTAMPTZ NOT NULL,
  acknowledged_at TIMESTAMPTZ,
  opened_at TIMESTAMPTZ,
  email_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (email_status IN ('pending', 'accepted', 'failed')),
  email_message_id TEXT,
  email_error TEXT,
  acknowledgement_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (acknowledgement_status IN ('pending', 'acknowledged', 'expired', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_emergency_acknowledgements_alert_contact UNIQUE (alert_id, contact_id)
);

CREATE INDEX IF NOT EXISTS idx_emergency_ack_alert_id
  ON public.emergency_acknowledgements (alert_id);

CREATE INDEX IF NOT EXISTS idx_emergency_ack_user_id
  ON public.emergency_acknowledgements (user_id);

CREATE INDEX IF NOT EXISTS idx_emergency_ack_contact_id
  ON public.emergency_acknowledgements (contact_id);

CREATE INDEX IF NOT EXISTS idx_emergency_ack_token_expires
  ON public.emergency_acknowledgements (token_expires_at);

CREATE TABLE IF NOT EXISTS public.emergency_activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  alert_id UUID REFERENCES public.emergency_alerts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info'
    CHECK (severity IN ('info', 'warning', 'critical', 'success')),
  message TEXT NOT NULL,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_emergency_activity_logs_user_id
  ON public.emergency_activity_logs (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_emergency_activity_logs_alert_id
  ON public.emergency_activity_logs (alert_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. Row-Level Security (RLS) & Privileges
-- ----------------------------------------------------------------------------
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trusted_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.secret_phrases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emergency_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emergency_acknowledgements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emergency_activity_logs ENABLE ROW LEVEL SECURITY;

-- User Preferences Policies
DROP POLICY IF EXISTS "Users manage own preferences" ON public.user_preferences;
CREATE POLICY "Users manage own preferences"
  ON public.user_preferences
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Trusted Contacts Policies
DROP POLICY IF EXISTS "Users manage own trusted contacts" ON public.trusted_contacts;
CREATE POLICY "Users manage own trusted contacts"
  ON public.trusted_contacts
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Secret Phrases Policies
DROP POLICY IF EXISTS "Users manage own secret phrases" ON public.secret_phrases;
CREATE POLICY "Users manage own secret phrases"
  ON public.secret_phrases
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Emergency Alerts / Acknowledgements / Activity Logs Policies
DROP POLICY IF EXISTS "Users can view own emergency alerts" ON public.emergency_alerts;
CREATE POLICY "Users can view own emergency alerts"
  ON public.emergency_alerts
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can view own emergency acknowledgements" ON public.emergency_acknowledgements;
CREATE POLICY "Users can view own emergency acknowledgements"
  ON public.emergency_acknowledgements
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can view own emergency activity logs" ON public.emergency_activity_logs;
CREATE POLICY "Users can view own emergency activity logs"
  ON public.emergency_activity_logs
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Revoke anonymous access
REVOKE ALL ON public.user_preferences FROM anon;
REVOKE ALL ON public.trusted_contacts FROM anon;
REVOKE ALL ON public.secret_phrases FROM anon;
REVOKE ALL ON public.emergency_alerts FROM anon;
REVOKE ALL ON public.emergency_acknowledgements FROM anon;
REVOKE ALL ON public.emergency_activity_logs FROM anon;

-- Explicit role grants
GRANT USAGE ON SCHEMA public TO service_role, authenticated;
GRANT ALL ON TABLE public.user_preferences TO service_role;
GRANT ALL ON TABLE public.trusted_contacts TO service_role;
GRANT ALL ON TABLE public.secret_phrases TO service_role;
GRANT ALL ON TABLE public.emergency_alerts TO service_role;
GRANT ALL ON TABLE public.emergency_acknowledgements TO service_role;
GRANT ALL ON TABLE public.emergency_activity_logs TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_preferences TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.trusted_contacts TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.secret_phrases TO authenticated;
GRANT SELECT ON TABLE public.emergency_alerts TO authenticated;
GRANT SELECT ON TABLE public.emergency_acknowledgements TO authenticated;
GRANT SELECT ON TABLE public.emergency_activity_logs TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. Atomic & Idempotent Acknowledgement Confirmation Function
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.confirm_emergency_acknowledgement(p_token_hash TEXT)
RETURNS TABLE (
  outcome TEXT,
  acknowledgement_id UUID,
  alert_id UUID,
  user_id UUID,
  contact_id UUID,
  contact_name TEXT,
  contact_relationship TEXT,
  acknowledgement_status TEXT,
  acknowledged_at TIMESTAMPTZ,
  alert_status TEXT,
  incident_type TEXT,
  incident_timestamp TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ack public.emergency_acknowledgements%ROWTYPE;
  v_alert public.emergency_alerts%ROWTYPE;
  v_total_count INTEGER;
  v_ack_count INTEGER;
  v_next_alert_status TEXT;
BEGIN
  SELECT *
  INTO v_ack
  FROM public.emergency_acknowledgements
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT
      'invalid'::TEXT, NULL::UUID, NULL::UUID, NULL::UUID, NULL::UUID,
      NULL::TEXT, NULL::TEXT, NULL::TEXT, NULL::TIMESTAMPTZ,
      NULL::TEXT, NULL::TEXT, NULL::TIMESTAMPTZ;
    RETURN;
  END IF;

  SELECT *
  INTO v_alert
  FROM public.emergency_alerts
  WHERE id = v_ack.alert_id
  FOR UPDATE;

  IF v_ack.acknowledgement_status = 'acknowledged' AND v_ack.acknowledged_at IS NOT NULL THEN
    RETURN QUERY SELECT
      'already_acknowledged'::TEXT,
      v_ack.id, v_ack.alert_id, v_ack.user_id, v_ack.contact_id,
      v_ack.contact_name, v_ack.contact_relationship,
      v_ack.acknowledgement_status, v_ack.acknowledged_at,
      v_alert.status, v_alert.incident_type, v_alert.incident_timestamp;
    RETURN;
  END IF;

  IF v_ack.token_expires_at <= NOW() OR v_ack.acknowledgement_status = 'expired' THEN
    UPDATE public.emergency_acknowledgements
    SET acknowledgement_status = 'expired'
    WHERE id = v_ack.id AND acknowledgement_status = 'pending';

    RETURN QUERY SELECT
      'expired'::TEXT,
      v_ack.id, v_ack.alert_id, v_ack.user_id, v_ack.contact_id,
      v_ack.contact_name, v_ack.contact_relationship,
      'expired'::TEXT, NULL::TIMESTAMPTZ,
      v_alert.status, v_alert.incident_type, v_alert.incident_timestamp;
    RETURN;
  END IF;

  UPDATE public.emergency_acknowledgements
  SET
    acknowledgement_status = 'acknowledged',
    acknowledged_at = NOW()
  WHERE id = v_ack.id
    AND acknowledgement_status = 'pending'
    AND acknowledged_at IS NULL
  RETURNING * INTO v_ack;

  SELECT
    COUNT(*) FILTER (WHERE email_status <> 'failed'),
    COUNT(*) FILTER (WHERE acknowledgement_status = 'acknowledged')
  INTO v_total_count, v_ack_count
  FROM public.emergency_acknowledgements
  WHERE public.emergency_acknowledgements.alert_id = v_ack.alert_id;

  IF v_alert.status <> 'resolved' THEN
    IF v_total_count > 0 AND v_ack_count >= v_total_count THEN
      v_next_alert_status := 'acknowledged';
    ELSIF v_ack_count > 0 THEN
      v_next_alert_status := 'partially_acknowledged';
    ELSE
      v_next_alert_status := v_alert.status;
    END IF;

    UPDATE public.emergency_alerts
    SET status = v_next_alert_status
    WHERE id = v_alert.id
    RETURNING * INTO v_alert;
  END IF;

  RETURN QUERY SELECT
    'confirmed'::TEXT,
    v_ack.id, v_ack.alert_id, v_ack.user_id, v_ack.contact_id,
    v_ack.contact_name, v_ack.contact_relationship,
    v_ack.acknowledgement_status, v_ack.acknowledged_at,
    v_alert.status, v_alert.incident_type, v_alert.incident_timestamp;
END;
$$;

GRANT EXECUTE ON FUNCTION public.confirm_emergency_acknowledgement(TEXT) TO service_role;

-- ----------------------------------------------------------------------------
-- 7. Supabase Realtime Publication
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.emergency_acknowledgements;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.emergency_alerts;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
