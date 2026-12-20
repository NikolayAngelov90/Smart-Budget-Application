-- =============================================================================
-- Currencies: a currency change also converts an ACTIVE recovery plan
-- (spec-currencies-goals-pdf.md 18; Niki 2026-12-20).
--
-- A recovery plan stores its targets as amounts. Until now a change left them behind:
-- a 300 EUR target would have read as 300 USD. Now they convert like budget limits:
-- once, at that day's rate, in the same transaction as everything else. What the plan
-- was made with stays in the log, so EUR -> USD -> EUR restores it exactly, and the
-- person keeps the plan and its progress. Plans that ended are history: no screen
-- shows their targets, and they stay as they were.
--
-- Two functions, replaced: currency_change_needs (20261219150000) and
-- change_base_currency (20261219170000), otherwise line for line as they were. One
-- comparison changes with them: the log's "to" is now compared as it is stored, not
-- cast to a number. A plan's "to" is a list, which has no number; the cast is only
-- reached after the table name matched, but SQL does not promise that order.
--
-- APPLY-FIRST: the deployed app calls both functions as before, with the same
-- arguments and answers.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.currency_change_needs(p_user uuid, p_to text)
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT COALESCE(array_agg(DISTINCT c.cur ORDER BY c.cur), '{}')
    FROM (
      -- what budget limits, wishlist prices and an active recovery plan are in. Only
      -- when there are any: a new person choosing a currency has nothing to convert,
      -- so needs no rate.
      SELECT private.user_base_currency(p_user) AS cur
       WHERE EXISTS (SELECT 1 FROM public.wishlist_items w WHERE w.user_id = p_user)
          OR EXISTS (SELECT 1 FROM public.recovery_plans p WHERE p.user_id = p_user AND p.status = 'active')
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
  v_targets jsonb;
  v_entered_targets jsonb;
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
       WHERE s->>'table' = r.tbl AND s->>'id' = r.id::text AND s->'to' = to_jsonb(r.amount);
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

  -- The targets of an active recovery plan: a list, one entry per category, each with
  -- its amounts. Converted and logged whole, by the same rule as the numbers above:
  -- from what was made, if that is still what the last change wrote.
  FOR r IN
    SELECT p.id, p.targets FROM public.recovery_plans p
     WHERE p.user_id = p_user AND p.status = 'active'
  LOOP
    v_entered_targets := NULL;
    IF v_last.to_currency = v_from THEN
      SELECT s->'entered', s->>'entered_currency'
        INTO v_entered_targets, v_entered_currency
        FROM jsonb_array_elements(v_last.settings) s
       WHERE s->>'table' = 'recovery_plans' AND s->>'id' = r.id::text AND s->'to' = r.targets;
    END IF;
    IF v_entered_targets IS NULL THEN
      v_entered_targets := r.targets;
      v_entered_currency := v_from;
    END IF;

    IF v_entered_currency = p_to THEN
      v_targets := v_entered_targets;
    ELSE
      SELECT COALESCE(jsonb_agg(t.target || a.amounts ORDER BY t.position), '[]'::jsonb)
        INTO v_targets
        FROM jsonb_array_elements(v_entered_targets) WITH ORDINALITY AS t(target, position)
       CROSS JOIN LATERAL (
         SELECT COALESCE(jsonb_object_agg(k, CASE
                  WHEN (t.target->>k)::numeric = 0 THEN 0
                  ELSE GREATEST(round((t.target->>k)::numeric * (p_rates->v_entered_currency->>'rate')::numeric, 2), 0.01)
                END), '{}'::jsonb) AS amounts
           FROM unnest(ARRAY['historical_avg', 'historical_min', 'monthly_target',
                             'weekly_target', 'daily_target', 'current_spend']) k
          WHERE t.target ? k
       ) a;
    END IF;

    UPDATE public.recovery_plans SET targets = v_targets WHERE id = r.id;
    v_settings := v_settings || jsonb_build_object(
      'table', 'recovery_plans', 'id', r.id, 'from', r.targets, 'to', v_targets,
      'entered', v_entered_targets, 'entered_currency', v_entered_currency);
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

COMMENT ON COLUMN public.currency_changes.settings IS
  'Each budget limit, wishlist price, allowance and active recovery plan: {table, id, from, to, entered, entered_currency}. "entered" is what the person typed (or the plan was made with); the next change converts from it. For a plan, from, to and entered are its whole list of targets.';
