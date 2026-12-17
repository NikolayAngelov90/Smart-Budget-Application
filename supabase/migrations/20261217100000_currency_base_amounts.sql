-- =============================================================================
-- Currencies, step 1: the schema (spec-currencies-goals-pdf.md, Niki 2026-12-17).
--
-- NEVER LOSE THE ORIGINAL. A transaction keeps what happened (amount, currency)
-- and the rate fixed at entry WITH THE CURRENCY IT CONVERTS INTO (entry_*), and
-- separately a STORED amount in the person's base currency (base_*). Every sum
-- will add base_amount. Only a currency change (a later step) recomputes base_*.
-- The old exchange_rate column is left as it is for the deployed app and is
-- removed in a later step.
--
-- THE DATABASE OWNS THE CONVERSION COLUMNS. A trigger fills them on every write:
-- a row in the person's base currency gets rate 1; any other row is 'pending'.
-- A signed-in user can never store a rate (the browser is never trusted); only
-- the server (service_role) may, and a CHECK keeps the arithmetic true. So every
-- write path is covered, including ones the app has not been changed for yet.
--
-- HOUSEHOLD AMOUNTS (option A): a transaction saved into a household also stores
-- its amount in the household OWNER's base currency. When that cannot be derived
-- here (another currency, no rate yet), household_amount stays NULL and the
-- household totals step treats the row as not yet converted.
--
-- GOALS: a goal has one currency, fixed at creation (the creator's base). A
-- contribution stores what the person paid (amount, currency) and the amount in
-- the goal's currency (goal_amount) with its rate. A contribution in another
-- currency without a rate is REFUSED (Niki), so it can never be added raw.
-- The #103 invariant moves to the new unit: a shared goal's current_amount is
-- SUM(goal_amount).
--
-- PRODUCTION, read-only, 2026-12-17: 3 users, all EUR; 395 transactions (391 EUR,
-- 4 USD, each with a stored exchange_rate); 0 goals; 0 contributions; no user
-- shows any sign of having changed their currency (a foreign row without a rate,
-- or a rate on a row in the current currency, would prove one). So each row's
-- entry base currency is its owner's current currency, the 4 USD rows convert at
-- their stored rate, and goals have nothing to backfill.
--
-- APPLY-FIRST. The deployed app writes none of the new columns: the triggers fill
-- them. It keeps reading amount and exchange_rate, which do not change.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. Helpers (private schema, pinned search_path, per 038).
-- -----------------------------------------------------------------------------

-- A person's base currency: their currency setting, EUR when none is stored
-- (the default every account is created with, see handle_new_user()).
CREATE FUNCTION private.user_base_currency(p_user uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT COALESCE(
    (SELECT up.preferences->>'currency_format' FROM public.user_profiles up WHERE up.id = p_user),
    'EUR'
  );
$$;

-- A household's currency: its owner's base currency (option A).
CREATE FUNCTION private.household_currency(p_household uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT private.user_base_currency(h.created_by)
    FROM public.households h
   WHERE h.id = p_household;
$$;

-- Whether this write may store rates: the server (service_role) or a direct
-- database connection (migrations, maintenance), never a signed-in user.
CREATE FUNCTION private.conversion_trusted()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO ''
AS $$
  SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '')
         IN ('service_role', '');
$$;

REVOKE ALL ON FUNCTION private.user_base_currency(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.household_currency(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.conversion_trusted() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.user_base_currency(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.household_currency(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.conversion_trusted() TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 1. transactions: the columns.
-- -----------------------------------------------------------------------------
ALTER TABLE public.transactions
  ADD COLUMN conversion_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN entry_base_currency varchar(3),
  ADD COLUMN entry_rate numeric(16, 8),
  ADD COLUMN entry_rate_date date,
  ADD COLUMN base_currency varchar(3),
  ADD COLUMN base_rate numeric(16, 8),
  ADD COLUMN base_rate_date date,
  ADD COLUMN base_amount numeric(14, 2),
  ADD COLUMN household_currency varchar(3),
  ADD COLUMN household_rate numeric(16, 8),
  ADD COLUMN household_rate_date date,
  ADD COLUMN household_amount numeric(14, 2);

COMMENT ON COLUMN public.transactions.conversion_status IS
  '''converted'' when base_* hold the amount in the base currency; ''pending'' while no real rate was available. Sums add converted rows only and report the pending count.';
COMMENT ON COLUMN public.transactions.entry_base_currency IS
  'The owner''s base currency when the transaction was saved. Never changes.';
COMMENT ON COLUMN public.transactions.entry_rate IS
  '1 unit of currency = entry_rate units of entry_base_currency, at entry. Never changes once set.';
COMMENT ON COLUMN public.transactions.entry_rate_date IS
  'The date the rate source reported for entry_rate (a weekend entry gets the last published day).';
COMMENT ON COLUMN public.transactions.base_amount IS
  'round(amount * base_rate, 2), in base_currency. The only column money totals add.';
COMMENT ON COLUMN public.transactions.household_amount IS
  'round(amount * household_rate, 2), in the household owner''s base currency (household_currency). NULL while not derivable.';

-- -----------------------------------------------------------------------------
-- 2. transactions: the backfill (before the trigger and the CHECKs exist).
-- -----------------------------------------------------------------------------
WITH owner AS (
  SELECT t.id, private.user_base_currency(t.user_id) AS base
    FROM public.transactions t
)
UPDATE public.transactions t
   SET entry_base_currency = o.base,
       entry_rate = CASE WHEN t.currency = o.base THEN 1 ELSE t.exchange_rate END,
       entry_rate_date = CASE WHEN t.currency = o.base OR t.exchange_rate IS NOT NULL
                              THEN t.created_at::date END,
       base_currency = CASE WHEN t.currency = o.base OR t.exchange_rate IS NOT NULL THEN o.base END,
       base_rate = CASE WHEN t.currency = o.base THEN 1 ELSE t.exchange_rate END,
       base_rate_date = CASE WHEN t.currency = o.base OR t.exchange_rate IS NOT NULL
                             THEN t.created_at::date END,
       base_amount = CASE WHEN t.currency = o.base THEN t.amount
                          WHEN t.exchange_rate IS NOT NULL THEN round(t.amount * t.exchange_rate, 2) END,
       conversion_status = CASE WHEN t.currency = o.base OR t.exchange_rate IS NOT NULL
                                THEN 'converted' ELSE 'pending' END
  FROM owner o
 WHERE o.id = t.id;

-- Household amounts, where derivable: the row is in the household's currency, or
-- its base amount already is.
UPDATE public.transactions t
   SET household_currency = h.cur,
       household_rate = CASE WHEN t.currency = h.cur THEN 1 ELSE t.base_rate END,
       household_rate_date = CASE WHEN t.currency = h.cur THEN t.created_at::date ELSE t.base_rate_date END,
       household_amount = CASE WHEN t.currency = h.cur THEN t.amount ELSE t.base_amount END
  FROM (SELECT id, private.household_currency(id) AS cur FROM public.households) h
 WHERE t.household_id = h.id
   AND (t.currency = h.cur OR (t.conversion_status = 'converted' AND t.base_currency = h.cur));

ALTER TABLE public.transactions ALTER COLUMN entry_base_currency SET NOT NULL;

-- -----------------------------------------------------------------------------
-- 3. transactions: the invariants.
-- -----------------------------------------------------------------------------
ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_conversion_status_check
    CHECK (conversion_status IN ('converted', 'pending')),
  ADD CONSTRAINT transactions_base_amount_check CHECK (
    (conversion_status = 'converted'
      AND base_currency IS NOT NULL AND base_rate > 0 AND base_rate_date IS NOT NULL
      AND base_amount = round(amount * base_rate, 2))
    OR
    (conversion_status = 'pending'
      AND base_currency IS NULL AND base_rate IS NULL AND base_rate_date IS NULL
      AND base_amount IS NULL)
  ),
  ADD CONSTRAINT transactions_entry_rate_check CHECK (
    (entry_rate IS NULL AND entry_rate_date IS NULL)
    OR (entry_rate > 0 AND entry_rate_date IS NOT NULL)
  ),
  ADD CONSTRAINT transactions_household_amount_check CHECK (
    (household_amount IS NULL AND household_rate IS NULL AND household_rate_date IS NULL
      AND household_currency IS NULL)
    OR (household_id IS NOT NULL AND household_currency IS NOT NULL AND household_rate > 0
      AND household_rate_date IS NOT NULL
      AND household_amount = round(amount * household_rate, 2))
  );

-- -----------------------------------------------------------------------------
-- 4. transactions: the trigger that owns the conversion columns.
-- -----------------------------------------------------------------------------
CREATE FUNCTION private.transactions_fill_conversion()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  trusted boolean := private.conversion_trusted();
  base text := private.user_base_currency(NEW.user_id);
  hh text;
BEGIN
  -- The entry base currency is a fact about the moment of saving: set once.
  IF TG_OP = 'INSERT' THEN
    IF NOT trusted OR NEW.entry_base_currency IS NULL THEN
      NEW.entry_base_currency := base;
    END IF;
  ELSE
    NEW.entry_base_currency := OLD.entry_base_currency;
  END IF;

  -- A signed-in user never sets a rate. Start from what was stored (an edit of
  -- the notes or the amount keeps the rates), or from nothing for a new row or a
  -- new currency.
  IF NOT trusted THEN
    IF TG_OP = 'UPDATE' AND NEW.currency = OLD.currency THEN
      NEW.entry_rate := OLD.entry_rate;            NEW.entry_rate_date := OLD.entry_rate_date;
      NEW.base_currency := OLD.base_currency;      NEW.base_rate := OLD.base_rate;
      NEW.base_rate_date := OLD.base_rate_date;
      NEW.household_currency := OLD.household_currency;
      NEW.household_rate := OLD.household_rate;    NEW.household_rate_date := OLD.household_rate_date;
    ELSE
      NEW.entry_rate := NULL;          NEW.entry_rate_date := NULL;
      NEW.base_currency := NULL;       NEW.base_rate := NULL;          NEW.base_rate_date := NULL;
      NEW.household_currency := NULL;  NEW.household_rate := NULL;     NEW.household_rate_date := NULL;
    END IF;
  ELSIF TG_OP = 'UPDATE' AND NEW.currency IS DISTINCT FROM OLD.currency AND NEW.base_rate IS NOT DISTINCT FROM OLD.base_rate THEN
    -- The server changed the currency without giving a new rate: the old rate
    -- belongs to the old currency.
    NEW.entry_rate := NULL;          NEW.entry_rate_date := NULL;
    NEW.base_currency := NULL;       NEW.base_rate := NULL;          NEW.base_rate_date := NULL;
    NEW.household_currency := NULL;  NEW.household_rate := NULL;     NEW.household_rate_date := NULL;
  END IF;

  -- A row in a currency it is already in converts at exactly 1.
  IF NEW.entry_rate IS NULL AND NEW.currency = NEW.entry_base_currency THEN
    NEW.entry_rate := 1;
    NEW.entry_rate_date := COALESCE(NEW.entry_rate_date, CURRENT_DATE);
  END IF;
  IF NEW.base_rate IS NULL AND NEW.currency = COALESCE(NEW.base_currency, base) THEN
    NEW.base_currency := NEW.currency;
    NEW.base_rate := 1;
    NEW.base_rate_date := COALESCE(NEW.base_rate_date, CURRENT_DATE);
  END IF;

  IF NEW.base_rate IS NOT NULL THEN
    NEW.base_amount := round(NEW.amount * NEW.base_rate, 2);
    NEW.conversion_status := 'converted';
  ELSE
    NEW.base_currency := NULL; NEW.base_rate_date := NULL; NEW.base_amount := NULL;
    NEW.conversion_status := 'pending';
  END IF;

  -- The household amount, in the household owner's currency.
  IF NEW.household_id IS NULL THEN
    NEW.household_currency := NULL; NEW.household_rate := NULL;
    NEW.household_rate_date := NULL; NEW.household_amount := NULL;
  ELSE
    hh := private.household_currency(NEW.household_id);
    IF NEW.household_currency IS DISTINCT FROM hh THEN
      NEW.household_rate := NULL; NEW.household_rate_date := NULL;
    END IF;
    IF NEW.household_rate IS NULL THEN
      IF NEW.currency = hh THEN
        NEW.household_rate := 1;
        NEW.household_rate_date := CURRENT_DATE;
      ELSIF NEW.conversion_status = 'converted' AND NEW.base_currency = hh THEN
        NEW.household_rate := NEW.base_rate;
        NEW.household_rate_date := NEW.base_rate_date;
      END IF;
    END IF;
    IF NEW.household_rate IS NOT NULL THEN
      NEW.household_currency := hh;
      NEW.household_amount := round(NEW.amount * NEW.household_rate, 2);
    ELSE
      NEW.household_currency := NULL; NEW.household_rate_date := NULL; NEW.household_amount := NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.transactions_fill_conversion() FROM PUBLIC;

CREATE TRIGGER transactions_fill_conversion
  BEFORE INSERT OR UPDATE ON public.transactions
  FOR EACH ROW
  EXECUTE FUNCTION private.transactions_fill_conversion();

CREATE INDEX idx_transactions_pending_conversion
  ON public.transactions (user_id)
  WHERE conversion_status = 'pending';

-- -----------------------------------------------------------------------------
-- 5. goals: one currency, fixed at creation.
-- -----------------------------------------------------------------------------
ALTER TABLE public.goals ADD COLUMN currency varchar(3);
UPDATE public.goals g SET currency = private.user_base_currency(g.user_id) WHERE currency IS NULL;
ALTER TABLE public.goals ALTER COLUMN currency SET NOT NULL;
COMMENT ON COLUMN public.goals.currency IS
  'Fixed at creation: the creator''s base currency. target_amount and current_amount are in it. Never changes.';

CREATE FUNCTION private.goals_fix_currency()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.currency IS NULL OR NOT private.conversion_trusted() THEN
      NEW.currency := private.user_base_currency(NEW.user_id);
    END IF;
  ELSIF NEW.currency IS DISTINCT FROM OLD.currency THEN
    RAISE EXCEPTION 'GOAL_CURRENCY_FIXED: a goal keeps the currency it was created in'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.goals_fix_currency() FROM PUBLIC;

CREATE TRIGGER goals_fix_currency
  BEFORE INSERT OR UPDATE ON public.goals
  FOR EACH ROW
  EXECUTE FUNCTION private.goals_fix_currency();

-- -----------------------------------------------------------------------------
-- 6. goal_contributions: what was paid, and the amount in the goal's currency.
-- -----------------------------------------------------------------------------
ALTER TABLE public.goal_contributions
  ADD COLUMN currency varchar(3),
  ADD COLUMN rate numeric(16, 8),
  ADD COLUMN rate_date date,
  ADD COLUMN goal_amount numeric(14, 2);

-- Production has no contributions; this keeps the migration honest anywhere.
UPDATE public.goal_contributions gc
   SET currency = g.currency, rate = 1, rate_date = gc.created_at::date, goal_amount = gc.amount
  FROM public.goals g
 WHERE g.id = gc.goal_id AND gc.goal_amount IS NULL;

ALTER TABLE public.goal_contributions
  ALTER COLUMN currency SET NOT NULL,
  ALTER COLUMN rate SET NOT NULL,
  ALTER COLUMN rate_date SET NOT NULL,
  ALTER COLUMN goal_amount SET NOT NULL,
  ADD CONSTRAINT goal_contributions_goal_amount_check
    CHECK (rate > 0 AND goal_amount = round(amount * rate, 2));

COMMENT ON COLUMN public.goal_contributions.goal_amount IS
  'round(amount * rate, 2), in the goal''s currency. Goal totals add this, never amount.';

CREATE FUNCTION private.goal_contributions_fill_conversion()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  trusted boolean := private.conversion_trusted();
  goal_cur text;
BEGIN
  SELECT g.currency INTO goal_cur FROM public.goals g WHERE g.id = NEW.goal_id;

  IF TG_OP = 'INSERT' THEN
    IF NOT trusted OR NEW.currency IS NULL THEN
      NEW.currency := private.user_base_currency(NEW.user_id);
    END IF;
    IF NOT trusted THEN
      NEW.rate := NULL; NEW.rate_date := NULL;
    END IF;
  ELSE
    -- What was paid, and at which rate, does not change.
    NEW.currency := OLD.currency; NEW.rate := OLD.rate; NEW.rate_date := OLD.rate_date;
  END IF;

  IF NEW.rate IS NULL AND NEW.currency = goal_cur THEN
    NEW.rate := 1;
    NEW.rate_date := CURRENT_DATE;
  END IF;

  -- Niki: no rate, no contribution. Never add an amount in another currency raw.
  IF NEW.rate IS NULL THEN
    RAISE EXCEPTION 'CONTRIBUTION_RATE_REQUIRED: % to % needs an exchange rate', NEW.currency, goal_cur
      USING ERRCODE = 'check_violation';
  END IF;

  NEW.goal_amount := round(NEW.amount * NEW.rate, 2);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.goal_contributions_fill_conversion() FROM PUBLIC;

CREATE TRIGGER goal_contributions_fill_conversion
  BEFORE INSERT OR UPDATE ON public.goal_contributions
  FOR EACH ROW
  EXECUTE FUNCTION private.goal_contributions_fill_conversion();

-- -----------------------------------------------------------------------------
-- 7. The #103 invariant, in the goal's currency: a shared goal's current_amount
--    is SUM(goal_amount). Same function and trigger name, so the trigger keeps
--    pointing at it.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.recompute_shared_goal_totals()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.goals g
     SET current_amount = COALESCE(
           (SELECT SUM(gc.goal_amount) FROM public.goal_contributions gc WHERE gc.goal_id = g.id), 0),
         updated_at = now()
   WHERE g.id IN (SELECT DISTINCT goal_id FROM deleted_contributions)
     AND g.household_id IS NOT NULL;
  RETURN NULL;
END;
$$;

-- -----------------------------------------------------------------------------
-- 8. The per-member breakdown of a shared goal, in the goal's currency.
-- -----------------------------------------------------------------------------
-- Copied from the LIVE definition (038 moved is_household_member to private and
-- set this search_path), not from 027; only the summed column changes.
CREATE OR REPLACE FUNCTION public.household_goal_breakdown(p_goal_id uuid)
 RETURNS TABLE(user_id uuid, email text, contributed numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
DECLARE
  v_household_id UUID;
BEGIN
  SELECT household_id INTO v_household_id FROM goals WHERE id = p_goal_id;
  IF v_household_id IS NULL OR NOT private.is_household_member(v_household_id, auth.uid()) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT hm.user_id,
           u.email::text,
           COALESCE((
             SELECT SUM(gc.goal_amount)
             FROM goal_contributions gc
             WHERE gc.goal_id = p_goal_id AND gc.user_id = hm.user_id
           ), 0)::numeric AS contributed
    FROM household_members hm
    JOIN auth.users u ON u.id = hm.user_id
    WHERE hm.household_id = v_household_id;
END;
$function$;
