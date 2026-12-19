-- =============================================================================
-- Currencies, step 5: changing the base currency
-- (spec-currencies-goals-pdf.md 7.1 and 15; Niki 2026-12-17 and 2026-12-19).
--
-- ONE function, ONE transaction. It moves the person's currency setting AND
-- everything stored in it, or nothing at all:
--   - transactions: base_* from the ORIGINAL amount and currency, never from the
--     previous base amount, so there is never a conversion of a conversion. A row
--     whose entry base currency is the new one gets its ENTRY rate back, which is
--     why EUR -> USD -> EUR restores every row exactly;
--   - the household amounts of the households this person owns (option A);
--   - budget limits, wishlist prices and the allowance. Those three overwrite the
--     number the person typed, so the log keeps it ("entered"): the next change
--     converts from it, and coming back to its currency restores it exactly;
--   - goals do not convert: they keep the currency they were created in.
-- Every change is logged with the rates it used.
--
-- THE SERVER ONLY. The rates come from the ECB through the app's server; no
-- signed-in user can call the function or see the log.
--
-- TWO CORRECTIONS TO THE STEP 1 TRIGGER, both about a row saved WHILE its owner
-- changes currency:
--   - it now reads the currency setting with a lock (FOR SHARE), so a save and a
--     change can never interleave: the save finishes first and is converted, or it
--     waits and is stored in the new currency;
--   - a conversion into a currency that is no longer the person's base is dropped
--     (the row becomes pending and converts again), never stored as if current.
--
-- PRODUCTION, read-only, 2026-12-19: 3 people, all EUR; 0 transactions stored in
-- a base other than their owner's; 0 budgets; 0 wishlist items; 1 allowance.
--
-- APPLY-FIRST: additive. The deployed app calls none of it, and the trigger
-- stores the same values as before for everything the deployed app writes.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. The log.
-- -----------------------------------------------------------------------------
CREATE TABLE public.currency_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  changed_at timestamptz NOT NULL DEFAULT now(),
  from_currency varchar(3) NOT NULL,
  to_currency varchar(3) NOT NULL,
  rates jsonb NOT NULL,
  transactions_converted integer NOT NULL,
  household_transactions_converted integer NOT NULL,
  settings jsonb NOT NULL,
  CHECK (from_currency <> to_currency)
);

CREATE INDEX idx_currency_changes_user ON public.currency_changes (user_id, changed_at DESC);

COMMENT ON TABLE public.currency_changes IS
  'One row per base currency change, written only by change_base_currency(). Server only: RLS is on with no policy.';
COMMENT ON COLUMN public.currency_changes.rates IS
  '{"EUR": {"rate": 1.0704, "date": "2026-12-18"}}: 1 EUR = 1.0704 to_currency, as the ECB published it that day.';
COMMENT ON COLUMN public.currency_changes.settings IS
  'Each budget limit, wishlist price and allowance: {table, id, from, to, entered, entered_currency}. "entered" is what the person typed; the next change converts from it.';

ALTER TABLE public.currency_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.currency_changes FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.currency_changes TO service_role;

-- -----------------------------------------------------------------------------
-- 2. Reading the currency setting so that a change waits for this transaction.
-- -----------------------------------------------------------------------------
CREATE FUNCTION private.lock_base_currency(p_user uuid)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  cur text;
BEGIN
  SELECT up.preferences->>'currency_format' INTO cur
    FROM public.user_profiles up
   WHERE up.id = p_user
     FOR SHARE;
  RETURN COALESCE(cur, 'EUR');
END;
$$;

CREATE FUNCTION private.lock_household_currency(p_household uuid)
RETURNS text
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT private.lock_base_currency(h.created_by)
    FROM public.households h
   WHERE h.id = p_household;
$$;

REVOKE ALL ON FUNCTION private.lock_base_currency(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.lock_household_currency(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.lock_base_currency(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.lock_household_currency(uuid) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. The trigger of 20261217100000, with the two corrections (marked STEP 5).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.transactions_fill_conversion()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  trusted boolean := private.conversion_trusted();
  -- STEP 5: locked, so a currency change cannot run between this read and the write.
  base text := private.lock_base_currency(NEW.user_id);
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

  -- STEP 5: a conversion into a currency that is not the person's base (any more)
  -- is not a base amount. This is what a pending row gets when its conversion was
  -- fetched before a currency change and arrives after it.
  IF NEW.base_currency IS DISTINCT FROM base THEN
    NEW.base_currency := NULL;       NEW.base_rate := NULL;          NEW.base_rate_date := NULL;
  END IF;

  -- A row in a currency it is already in converts at exactly 1.
  IF NEW.entry_rate IS NULL AND NEW.currency = NEW.entry_base_currency THEN
    NEW.entry_rate := 1;
    NEW.entry_rate_date := COALESCE(NEW.entry_rate_date, CURRENT_DATE);
  END IF;
  IF NEW.base_rate IS NULL AND NEW.currency = base THEN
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
    hh := private.lock_household_currency(NEW.household_id);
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

-- -----------------------------------------------------------------------------
-- 4. Which currencies a change needs a rate from (into p_to).
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.currency_change_needs(p_user uuid, p_to text)
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT COALESCE(array_agg(DISTINCT c.cur ORDER BY c.cur), '{}')
    FROM (
      -- what budget limits and wishlist prices are in. Only when there are any: a
      -- new person choosing a currency has nothing to convert, so needs no rate.
      SELECT private.user_base_currency(p_user) AS cur
       WHERE EXISTS (SELECT 1 FROM public.wishlist_items w WHERE w.user_id = p_user)
          OR EXISTS (SELECT 1 FROM public.category_budgets b
                      WHERE (b.user_id = p_user AND b.household_id IS NULL)
                         OR b.household_id IN (SELECT h.id FROM public.households h WHERE h.created_by = p_user))
      UNION ALL
      SELECT a.currency FROM public.personal_allowances a WHERE a.user_id = p_user
      UNION ALL
      -- what they were typed in, before an earlier change
      SELECT s->>'entered_currency'
        FROM (SELECT cc.settings FROM public.currency_changes cc
               WHERE cc.user_id = p_user ORDER BY cc.changed_at DESC LIMIT 1) last,
             jsonb_array_elements(last.settings) s
      UNION ALL
      -- transactions, except those that get their entry rate back
      SELECT t.currency
        FROM public.transactions t
       WHERE (t.user_id = p_user
              OR t.household_id IN (SELECT h.id FROM public.households h WHERE h.created_by = p_user))
         AND t.conversion_status = 'converted'
         AND NOT (t.entry_base_currency = p_to AND t.entry_rate IS NOT NULL)
    ) c
   WHERE c.cur <> p_to;
$$;

REVOKE ALL ON FUNCTION public.currency_change_needs(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.currency_change_needs(uuid, text) TO service_role;

-- -----------------------------------------------------------------------------
-- 5. The change.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.change_base_currency(p_user uuid, p_to text, p_rates jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_from text;
  v_owned uuid[];
  v_missing text;
  v_last public.currency_changes%ROWTYPE;
  v_settings jsonb := '[]'::jsonb;
  v_rows integer;
  v_household_rows integer;
  v_entered numeric;
  v_entered_currency text;
  v_new numeric;
  r record;
BEGIN
  IF p_to !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'CURRENCY_INVALID: %', p_to USING ERRCODE = 'invalid_parameter_value';
  END IF;

  SELECT COALESCE(array_agg(h.id), '{}') INTO v_owned
    FROM public.households h WHERE h.created_by = p_user;

  -- Rows first, then the setting: the order in which an edit of a row takes them
  -- (its trigger reads the setting), so the two wait for each other, never deadlock.
  PERFORM 1 FROM public.transactions t
    WHERE t.user_id = p_user OR t.household_id = ANY (v_owned)
    ORDER BY t.id
    FOR UPDATE;

  SELECT COALESCE(up.preferences->>'currency_format', 'EUR') INTO v_from
    FROM public.user_profiles up WHERE up.id = p_user
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PROFILE_NOT_FOUND' USING ERRCODE = 'no_data_found';
  END IF;
  -- Already there (a second click, two open tabs): nothing to convert or to log.
  IF v_from = p_to THEN
    RETURN jsonb_build_object('changed', false);
  END IF;

  -- No rate, no change: refused before anything is written.
  SELECT string_agg(n, ', ') INTO v_missing
    FROM unnest(public.currency_change_needs(p_user, p_to)) n
   WHERE COALESCE((p_rates->n->>'rate')::numeric, 0) <= 0
      OR (p_rates->n->>'date')::date IS NULL;
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'CURRENCY_RATE_REQUIRED: % to %', v_missing, p_to USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_last FROM public.currency_changes cc
   WHERE cc.user_id = p_user ORDER BY cc.changed_at DESC LIMIT 1;

  -- The setting goes first: the trigger reads it for every row below.
  UPDATE public.user_profiles up
     SET preferences = COALESCE(up.preferences, '{}'::jsonb) || jsonb_build_object('currency_format', p_to)
   WHERE up.id = p_user;

  -- This person's transactions, from the original amount. The trigger computes
  -- base_amount, and household_amount for the households they own. A pending row
  -- stays pending (it waits for its entry day's rate), unless it is now in the
  -- base currency. exchange_rate is the old column, still read by the screens that
  -- have not moved to base_amount: NULL means "already in the base currency".
  UPDATE public.transactions t
     SET base_currency = p_to,
         base_rate = x.rate,
         base_rate_date = x.rate_date,
         exchange_rate = CASE WHEN t.currency = p_to THEN NULL ELSE x.rate END
    FROM (
      SELECT i.id,
             CASE WHEN i.entry_base_currency = p_to AND i.entry_rate IS NOT NULL THEN i.entry_rate
                  WHEN i.currency = p_to THEN 1
                  ELSE (p_rates->i.currency->>'rate')::numeric END AS rate,
             CASE WHEN i.entry_base_currency = p_to AND i.entry_rate IS NOT NULL THEN i.entry_rate_date
                  WHEN i.currency = p_to THEN CURRENT_DATE
                  ELSE (p_rates->i.currency->>'date')::date END AS rate_date
        FROM public.transactions i
       WHERE i.user_id = p_user
         AND (i.conversion_status = 'converted' OR i.currency = p_to)
    ) x
   WHERE t.id = x.id;
  GET DIAGNOSTICS v_rows = ROW_COUNT;

  -- Other members' transactions in the households this person owns: only the
  -- household amount is in this person's currency.
  UPDATE public.transactions t
     SET household_currency = p_to,
         household_rate = CASE WHEN t.currency = p_to THEN 1
                               WHEN t.entry_base_currency = p_to AND t.entry_rate IS NOT NULL THEN t.entry_rate
                               ELSE (p_rates->t.currency->>'rate')::numeric END,
         household_rate_date = CASE WHEN t.currency = p_to THEN CURRENT_DATE
                                    WHEN t.entry_base_currency = p_to AND t.entry_rate IS NOT NULL THEN t.entry_rate_date
                                    ELSE (p_rates->t.currency->>'date')::date END
   WHERE t.household_id = ANY (v_owned)
     AND t.user_id <> p_user
     AND (t.conversion_status = 'converted' OR t.currency = p_to);
  GET DIAGNOSTICS v_household_rows = ROW_COUNT;

  -- Budget limits, wishlist prices and the allowance.
  FOR r IN
    SELECT 'category_budgets' AS tbl, b.id, b.limit_amount AS amount, v_from AS cur
      FROM public.category_budgets b
     WHERE (b.user_id = p_user AND b.household_id IS NULL) OR b.household_id = ANY (v_owned)
    UNION ALL
    SELECT 'wishlist_items', w.id, w.price, v_from FROM public.wishlist_items w WHERE w.user_id = p_user
    UNION ALL
    SELECT 'personal_allowances', a.id, a.monthly_amount, a.currency
      FROM public.personal_allowances a WHERE a.user_id = p_user
  LOOP
    v_entered := NULL;
    -- Still the number the last change wrote? Then what the person typed is in its
    -- log. Any other number was typed since, and IS what the person typed.
    IF v_last.to_currency = r.cur THEN
      SELECT (s->>'entered')::numeric, s->>'entered_currency'
        INTO v_entered, v_entered_currency
        FROM jsonb_array_elements(v_last.settings) s
       WHERE s->>'table' = r.tbl AND s->>'id' = r.id::text AND (s->>'to')::numeric = r.amount;
    END IF;
    IF v_entered IS NULL THEN
      v_entered := r.amount;
      v_entered_currency := r.cur;
    END IF;

    -- The tables require more than 0 (the allowance also takes 0): an amount that
    -- would round to nothing becomes the smallest one, 0.01.
    v_new := CASE
      WHEN v_entered_currency = p_to OR v_entered = 0 THEN v_entered
      ELSE GREATEST(round(v_entered * (p_rates->v_entered_currency->>'rate')::numeric, 2), 0.01)
    END;

    IF r.tbl = 'category_budgets' THEN
      UPDATE public.category_budgets SET limit_amount = v_new WHERE id = r.id;
    ELSIF r.tbl = 'wishlist_items' THEN
      UPDATE public.wishlist_items SET price = v_new WHERE id = r.id;
    ELSE
      UPDATE public.personal_allowances SET monthly_amount = v_new, currency = p_to WHERE id = r.id;
    END IF;

    v_settings := v_settings || jsonb_build_object(
      'table', r.tbl, 'id', r.id, 'from', r.amount, 'to', v_new,
      'entered', v_entered, 'entered_currency', v_entered_currency);
  END LOOP;

  INSERT INTO public.currency_changes
    (user_id, from_currency, to_currency, rates, transactions_converted,
     household_transactions_converted, settings)
  VALUES (p_user, v_from, p_to, p_rates, v_rows, v_household_rows, v_settings);

  RETURN jsonb_build_object(
    'changed', true, 'from', v_from, 'to', p_to, 'transactions', v_rows,
    'household_transactions', v_household_rows, 'settings', jsonb_array_length(v_settings));
END;
$$;

REVOKE ALL ON FUNCTION public.change_base_currency(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_base_currency(uuid, text, jsonb) TO service_role;
