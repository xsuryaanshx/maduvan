-- Apply on existing projects that used the earlier schema (before meter readings).
-- New projects: use the full supabase/schema.sql instead.

-- 1) Meter readings (cumulative reading on the 1st of each month, per room)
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

ALTER TABLE public.room_meter_readings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins full access meter readings" ON public.room_meter_readings;
CREATE POLICY "Admins full access meter readings" ON public.room_meter_readings
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- 2) Bills: miscellaneous + draft status
ALTER TABLE public.bills ADD COLUMN IF NOT EXISTS misc_amount int NOT NULL DEFAULT 0;
ALTER TABLE public.bills ADD COLUMN IF NOT EXISTS misc_description text;

-- If this errors with "already exists", skip — your enum already has 'draft'.
ALTER TYPE public.bill_status ADD VALUE 'draft';
