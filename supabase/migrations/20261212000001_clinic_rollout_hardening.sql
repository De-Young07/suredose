-- 5th Migration: Clinic Rollout Hardening
-- 1. Harden handle_new_user(): ignore client-supplied role metadata (always assign 'pharmacist' by default).
-- 2. Close empty-phone bypass in claim_treatment().
-- 3. Validate _to_phone in patient_schedule_reminders() against treatment's patient_phone or caregiver_phone.
-- 4. Allow 'processing' status on reminder_jobs and add atomic claim_due_reminder_jobs() RPC.
-- 5. Add bulk_create_treatments() RPC for single-round-trip bulk code generation (max 20).

-- 1. Harden handle_new_user()
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (user_id, full_name, phone)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', ''),
    COALESCE(NEW.raw_user_meta_data->>'phone', '')
  )
  ON CONFLICT (user_id) DO NOTHING;

  -- Never trust client-supplied role metadata; admins elevate roles via service role SQL.
  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'pharmacist'::public.app_role)
  ON CONFLICT (user_id, role) DO NOTHING;

  RETURN NEW;
END;
$$;

-- 2. Close empty-phone bypass in claim_treatment()
CREATE OR REPLACE FUNCTION public.claim_treatment(_code TEXT, _phone TEXT)
RETURNS public.treatments
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  t public.treatments;
  clean_phone TEXT := trim(COALESCE(_phone, ''));
BEGIN
  SELECT tr.* INTO t
  FROM public.treatments tr
  JOIN public.treatment_codes tc ON tc.treatment_id = tr.id
  WHERE tc.code = upper(trim(_code))
    AND (tr.patient_phone IS NULL OR (clean_phone <> '' AND tr.patient_phone = clean_phone));

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid code or phone' USING ERRCODE = 'P0001';
  END IF;

  -- Bind phone if not yet set
  IF t.patient_phone IS NULL AND clean_phone <> '' THEN
    UPDATE public.treatments SET patient_phone = clean_phone, updated_at = now() WHERE id = t.id;
    t.patient_phone := clean_phone;
  END IF;

  RETURN t;
END;
$$;

-- 3. Validate _to_phone in patient_schedule_reminders()
CREATE OR REPLACE FUNCTION public.patient_schedule_reminders(
  _code text,
  _phone text,
  _channel text,
  _to_phone text,
  _items jsonb  -- [{dose_index:int, scheduled_at:timestamptz, body:text}, ...]
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  t public.treatments;
  inserted integer := 0;
  item jsonb;
  clean_phone text := trim(COALESCE(_phone, ''));
  clean_to text := trim(COALESCE(_to_phone, ''));
BEGIN
  IF _channel NOT IN ('sms','whatsapp') THEN
    RAISE EXCEPTION 'Invalid channel';
  END IF;

  IF clean_to = '' THEN
    RAISE EXCEPTION 'Destination phone required';
  END IF;

  SELECT tr.* INTO t FROM public.treatments tr
  JOIN public.treatment_codes tc ON tc.treatment_id = tr.id
  WHERE tc.code = upper(trim(_code))
    AND (tr.patient_phone IS NULL OR (clean_phone <> '' AND tr.patient_phone = clean_phone));

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid code or phone';
  END IF;

  -- Prevent arbitrary SMS relay: _to_phone must match bound patient_phone or caregiver_phone
  IF t.patient_phone IS NOT NULL AND clean_to <> t.patient_phone AND (t.caregiver_phone IS NULL OR clean_to <> t.caregiver_phone) THEN
    RAISE EXCEPTION 'Destination phone does not match treatment phone';
  END IF;

  -- Cancel any existing pending jobs for this treatment+channel to avoid duplicates
  UPDATE public.reminder_jobs
  SET status = 'cancelled', updated_at = now()
  WHERE treatment_id = t.id AND channel = _channel AND status = 'pending';

  FOR item IN SELECT * FROM jsonb_array_elements(_items)
  LOOP
    INSERT INTO public.reminder_jobs (treatment_id, dose_index, scheduled_at, channel, to_phone, body)
    VALUES (
      t.id,
      (item->>'dose_index')::int,
      (item->>'scheduled_at')::timestamptz,
      _channel,
      clean_to,
      item->>'body'
    )
    ON CONFLICT (treatment_id, dose_index, channel) DO UPDATE
      SET scheduled_at = EXCLUDED.scheduled_at,
          to_phone = EXCLUDED.to_phone,
          body = EXCLUDED.body,
          status = 'pending',
          attempts = 0,
          last_error = NULL,
          updated_at = now();
    inserted := inserted + 1;
  END LOOP;

  RETURN inserted;
END;
$$;

-- 4. Allow 'processing' status on reminder_jobs + atomic claim RPC
ALTER TABLE public.reminder_jobs DROP CONSTRAINT IF EXISTS reminder_jobs_status_check;
ALTER TABLE public.reminder_jobs
  ADD CONSTRAINT reminder_jobs_status_check
  CHECK (status IN ('pending', 'processing', 'sent', 'failed', 'cancelled'));

CREATE OR REPLACE FUNCTION public.claim_due_reminder_jobs(
  _limit integer DEFAULT 50,
  _job_id uuid DEFAULT NULL
)
RETURNS SETOF public.reminder_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT rj.id
    FROM public.reminder_jobs rj
    WHERE rj.status = 'pending'
      AND rj.attempts < 3
      AND (_job_id IS NULL OR rj.id = _job_id)
      AND (_job_id IS NOT NULL OR rj.scheduled_at <= now())
    ORDER BY rj.scheduled_at ASC
    LIMIT LEAST(GREATEST(_limit, 1), 100)
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.reminder_jobs rj
  SET status = 'processing',
      updated_at = now()
  FROM picked
  WHERE rj.id = picked.id
  RETURNING rj.*;
END;
$$;

-- 5. Batch bulk code generation RPC (capped at 20 per call)
CREATE OR REPLACE FUNCTION public.bulk_create_treatments(
  _condition text,
  _drug_name text,
  _drug_strength text,
  _dose_per_intake text,
  _frequency_hours integer,
  _total_doses integer,
  _duration_days integer,
  _activator_role public.app_role,
  _codes text[]
)
RETURNS TABLE(code text, treatment_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  c text;
  tid uuid;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF array_length(_codes, 1) IS NULL OR array_length(_codes, 1) > 20 THEN
    RAISE EXCEPTION 'Batch size must be between 1 and 20';
  END IF;

  FOREACH c IN ARRAY _codes
  LOOP
    INSERT INTO public.treatments (
      activated_by, activator_role, condition, drug_name, drug_strength,
      dose_per_intake, frequency_hours, total_doses, duration_days, schedule
    )
    VALUES (
      uid, _activator_role, _condition, _drug_name, _drug_strength,
      _dose_per_intake, _frequency_hours, _total_doses, _duration_days, '[]'::jsonb
    )
    RETURNING id INTO tid;

    INSERT INTO public.treatment_codes (code, treatment_id)
    VALUES (upper(trim(c)), tid);

    code := upper(trim(c));
    treatment_id := tid;
    RETURN NEXT;
  END LOOP;
END;
$$;
