-- Multi-tenant Event Backend PostgreSQL Schema
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firstname TEXT,
  lastname TEXT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS organization_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL
    REFERENCES organizations(id)
    ON DELETE CASCADE,
  user_id UUID NOT NULL
    REFERENCES users(id)
    ON DELETE CASCADE,
  role VARCHAR(20) NOT NULL DEFAULT 'scanner'
    CONSTRAINT chk_organization_members_role CHECK (role IN ('owner', 'admin', 'scanner')),
  invited_by UUID
    REFERENCES users(id)
    ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_organization_members_org_user UNIQUE (organization_id, user_id)
);

CREATE TABLE IF NOT EXISTS events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL
    REFERENCES organizations(id)
    ON DELETE CASCADE,
  created_by UUID
    REFERENCES users(id)
    ON DELETE SET NULL,
  title VARCHAR(200) NOT NULL,
  location VARCHAR(255) NOT NULL,
  description TEXT,
  deadline TIMESTAMPTZ NOT NULL,
  capacity INTEGER NOT NULL
    CONSTRAINT chk_events_capacity_positive CHECK (capacity > 0),
  current_count INTEGER NOT NULL DEFAULT 0
    CONSTRAINT chk_events_current_count_bounds CHECK (current_count >= 0 AND current_count <= capacity),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS registrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL
    REFERENCES events(id)
    ON DELETE RESTRICT,
  attendee_name TEXT NOT NULL,
  phone_number TEXT NOT NULL,
  email TEXT,
  ticket_code VARCHAR(12) NOT NULL UNIQUE,
  qr_token UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  status VARCHAR(20) NOT NULL DEFAULT 'registered'
    CONSTRAINT chk_registrations_status CHECK (
      status IN ('pending_payment', 'registered', 'attended', 'cancelled')
    ),
  payment_status VARCHAR(20) NOT NULL DEFAULT 'free'
    CONSTRAINT chk_registrations_payment_status CHECK (
      payment_status IN ('free', 'unpaid', 'paid', 'refunded')
    ),
  payment_ref TEXT UNIQUE,
  checked_in_at TIMESTAMPTZ,
  checked_in_by UUID
    REFERENCES users(id)
    ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_registrations_active_event_phone
  ON registrations (event_id, phone_number)
  WHERE status != 'cancelled';

CREATE INDEX IF NOT EXISTS idx_organization_members_user_id ON organization_members(user_id);
CREATE INDEX IF NOT EXISTS idx_events_organization_id ON events(organization_id);
CREATE INDEX IF NOT EXISTS idx_events_deadline ON events(deadline);
CREATE INDEX IF NOT EXISTS idx_registrations_event_id ON registrations(event_id);
CREATE INDEX IF NOT EXISTS idx_registrations_phone_number ON registrations(phone_number);

-- Idempotent column migrations for pre-existing tables
ALTER TABLE IF EXISTS organizations
  ADD COLUMN IF NOT EXISTS slug TEXT,
  ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'organizations'
      AND column_name = 'contact_phone'
      AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE organizations ALTER COLUMN contact_phone DROP NOT NULL;
  END IF;
END $$;
