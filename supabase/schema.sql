-- Hostel/PG Management — run in Supabase SQL Editor (greenfield)
-- For existing DBs, also run migrations/001_meter_readings_draft_bills.sql

-- ─── Rooms ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  max_occupancy int NOT NULL DEFAULT 1 CHECK (max_occupancy > 0),
  rent_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ─── Tenants ───────────────────────────────────────────────────────
CREATE TYPE public.tenant_status AS ENUM ('active', 'vacated');

CREATE TABLE IF NOT EXISTS public.tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  phone text,
  room_id uuid NOT NULL REFERENCES public.rooms (id) ON DELETE RESTRICT,
  occupancy_count int NOT NULL DEFAULT 1 CHECK (occupancy_count > 0),
  rent int NOT NULL CHECK (rent >= 0),
  deposit_amount int NOT NULL DEFAULT 0 CHECK (deposit_amount >= 0),
  move_in_date date NOT NULL DEFAULT CURRENT_DATE,
  move_in_meter_reading double precision CHECK (move_in_meter_reading IS NULL OR move_in_meter_reading >= 0),
  status public.tenant_status NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS tenants_room_id_idx ON public.tenants (room_id);
CREATE INDEX IF NOT EXISTS tenants_status_idx ON public.tenants (status);

-- ─── Meter readings (cumulative dial reading on 1st of month) ──────
CREATE TABLE IF NOT EXISTS public.room_meter_readings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms (id) ON DELETE CASCADE,
  month text NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'),
  reading_value double precision NOT NULL CHECK (reading_value >= 0),
  rate int NOT NULL DEFAULT 10 CHECK (rate > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (room_id, month)
);

CREATE INDEX IF NOT EXISTS room_meter_readings_room_month_idx
  ON public.room_meter_readings (room_id, month);

-- ─── Bills ───────────────────────────────────────────────────────────
CREATE TYPE public.bill_status AS ENUM ('draft', 'pending', 'partial', 'paid');

CREATE TABLE IF NOT EXISTS public.bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  month text NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'),
  rent_amount int NOT NULL DEFAULT 0 CHECK (rent_amount >= 0),
  electricity_amount int NOT NULL DEFAULT 0 CHECK (electricity_amount >= 0),
  misc_amount int NOT NULL DEFAULT 0 CHECK (misc_amount >= 0),
  misc_description text,
  total_amount int NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  paid_amount int NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  status public.bill_status NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, month)
);

CREATE INDEX IF NOT EXISTS bills_tenant_month_idx ON public.bills (tenant_id, month);

-- ─── Payments ────────────────────────────────────────────────────────
CREATE TYPE public.payment_type AS ENUM ('rent', 'deposit', 'electricity', 'adjustment');

CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  bill_id uuid REFERENCES public.bills (id) ON DELETE SET NULL,
  amount int NOT NULL CHECK (amount > 0),
  type public.payment_type NOT NULL,
  month text CHECK (month IS NULL OR month ~ '^\d{4}-\d{2}$'),
  description text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payments_tenant_id_idx ON public.payments (tenant_id);
CREATE INDEX IF NOT EXISTS payments_bill_id_idx ON public.payments (bill_id);

-- ─── Receipts ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  payment_id uuid NOT NULL REFERENCES public.payments (id) ON DELETE CASCADE,
  receipt_url text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ─── Row Level Security ──────────────────────────────────────────────
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_meter_readings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receipts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins full access rooms" ON public.rooms
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Admins full access tenants" ON public.tenants
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Admins full access meter readings" ON public.room_meter_readings
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Admins full access bills" ON public.bills
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Admins full access payments" ON public.payments
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Admins full access receipts" ON public.receipts
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- ─── Storage bucket ──────────────────────────────────────────────────
INSERT INTO storage.buckets (id, name, public)
VALUES ('receipts', 'receipts', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Admins read receipts storage"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'receipts');

CREATE POLICY "Admins upload receipts storage"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'receipts');

CREATE POLICY "Admins update receipts storage"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'receipts');

CREATE POLICY "Admins delete receipts storage"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'receipts');
