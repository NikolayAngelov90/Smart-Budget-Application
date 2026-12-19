-- =============================================================================
-- Currencies: ONLY change_base_currency() may change the currency setting
-- (spec-currencies-goals-pdf.md 17; Niki 2026-12-19).
--
-- The setting says which currency every stored amount is in. Changing it alone
-- would leave the amounts behind, and the person's dashboard at 0. Until now only
-- the app's code kept to that; a signed-in session could still write the setting
-- through the API directly. Now the database refuses, whoever asks: a signed-in
-- user, the server's key, or a direct connection.
--
-- HOW: change_base_currency() marks its own UPDATE (one statement, one person's
-- row, inside its transaction), and a trigger refuses a changed currency without
-- that mark. No API request can set the mark. The function is otherwise the one of
-- 20261219150000, line for line.
--
-- DELETE, too: a person could delete their own profile row, and no profile means
-- EUR: for someone on USD that is a currency change without a conversion. The app
-- never deletes a profile as the person (an account deletion cascades, as the
-- database itself), so the right is taken away.
--
-- APP-FIRST: this RESTRICTS what may be written. The app that no longer writes the
-- setting any other way is #172, merged and deployed 2026-12-19.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. The function marks its own write (the two set_config lines are the change).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.change_base_currency(p_user uuid, p_to text, p_rates jsonb)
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
  -- The marker private.guard_base_currency() asks for: this row, this statement.
  PERFORM set_config('app.base_currency_change', p_user::text, true);
  UPDATE public.user_profiles up
     SET preferences = COALESCE(up.preferences, '{}'::jsonb) || jsonb_build_object('currency_format', p_to)
   WHERE up.id = p_user;
  PERFORM set_config('app.base_currency_change', '', true);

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

-- -----------------------------------------------------------------------------
-- 2. The guard.
-- -----------------------------------------------------------------------------
CREATE FUNCTION private.guard_base_currency()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  -- No profile, or no choice, is EUR: private.user_base_currency().
  old_cur text := 'EUR';
  new_cur text := COALESCE(NEW.preferences->>'currency_format', 'EUR');
BEGIN
  IF TG_OP = 'UPDATE' THEN
    old_cur := COALESCE(OLD.preferences->>'currency_format', 'EUR');
  END IF;
  IF new_cur IS DISTINCT FROM old_cur
     AND current_setting('app.base_currency_change', true) IS DISTINCT FROM NEW.id::text THEN
    RAISE EXCEPTION 'BASE_CURRENCY_GUARD: % to %: only change_base_currency() changes it, with every stored amount',
      old_cur, new_cur
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_base_currency() FROM PUBLIC;

CREATE TRIGGER guard_base_currency
  BEFORE INSERT OR UPDATE ON public.user_profiles
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_base_currency();

-- -----------------------------------------------------------------------------
-- 3. Deleting the profile is not a way around it.
-- -----------------------------------------------------------------------------
REVOKE DELETE ON public.user_profiles FROM authenticated, anon;
