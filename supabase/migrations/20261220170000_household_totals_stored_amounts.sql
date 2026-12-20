-- =============================================================================
-- Currencies, step 6: the household totals add the STORED household amounts
-- (spec-currencies-goals-pdf.md 7.5, option A).
--
-- The three household totals added the amounts as they were entered: 12 USD counted as
-- 12 euro. Since 20261217100000 every transaction saved into a household also stores
-- its amount in the OWNER's base currency (household_amount). Now the totals add that.
--
--   - Each answer names its currency: a member cannot read the owner's setting, and
--     the member's own currency may be another one.
--   - A transaction with no household amount in that currency yet is left out and
--     COUNTED (pending_count), so the screen can say so (T10).
--
-- WHEN OWNERSHIP MOVES (the owner deletes their account) to a person with another base
-- currency, the household's currency changes with it. The household amounts are then
-- derived again by the same trigger that fills them at save, from the original amount
-- and the rates already stored: the new owner's own rows, and every row in their
-- currency. The others wait for their entry day's rate, like any new transaction.
-- Nothing here asks for a rate, so an account deletion never depends on the ECB.
-- With the same currency on both sides, nothing is touched.
--
-- DROP and CREATE, because the answers get two columns. The grants are those of 038.
--
-- PRODUCTION, read-only, 2026-12-20: 2 households, 3 people, all on EUR; 188 household
-- transactions, 1 of them in another currency, none without a household amount. That
-- one is 12.00 USD, stored as 10.30 EUR: the all-time total comes out 1.70 EUR lower.
--
-- APPLY-FIRST: the deployed app reads the same columns under the same names, and
-- ignores the two new ones.
-- =============================================================================

-- 1. The totals per shared category.
DROP FUNCTION public.household_category_totals(uuid);
CREATE FUNCTION public.household_category_totals(p_household_id uuid)
RETURNS TABLE(category_id uuid, category_name text, visibility_level visibility_level, total numeric,
              currency text, pending_count bigint)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $function$
DECLARE
  v_currency text := private.household_currency(p_household_id);
BEGIN
  IF NOT private.is_household_member(p_household_id, auth.uid()) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT c.id, c.name::text, c.visibility_level,
           COALESCE(SUM(t.household_amount) FILTER (WHERE t.household_currency = v_currency), 0)::numeric,
           v_currency,
           COUNT(t.id) FILTER (WHERE t.household_currency IS DISTINCT FROM v_currency)
    FROM categories c
    LEFT JOIN transactions t
      ON t.category_id = c.id
     AND t.household_id = p_household_id
    WHERE c.household_id = p_household_id
      AND c.visibility_level IN ('shared', 'category_only')
    GROUP BY c.id, c.name, c.visibility_level;
END;
$function$;

REVOKE ALL ON FUNCTION public.household_category_totals(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.household_category_totals(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.household_category_totals(uuid) IS
  'Member-gated totals per shared + category_only category, in the household owner''s base currency (sums, never rows; private excluded). Counts only transactions saved while the category was shared with this household, as the members'' list does. pending_count: those with no household amount yet, not in the total.';

DROP FUNCTION public.household_category_period_totals(uuid, date, date);
CREATE FUNCTION public.household_category_period_totals(
  p_household_id uuid,
  p_start date,
  p_end date
)
RETURNS TABLE(category_id uuid, category_name text, visibility_level visibility_level, total numeric,
              currency text, pending_count bigint)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $function$
DECLARE
  v_currency text := private.household_currency(p_household_id);
BEGIN
  IF NOT private.is_household_member(p_household_id, auth.uid()) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT c.id, c.name::text, c.visibility_level,
           COALESCE(SUM(t.household_amount) FILTER (WHERE t.household_currency = v_currency), 0)::numeric,
           v_currency,
           COUNT(t.id) FILTER (WHERE t.household_currency IS DISTINCT FROM v_currency)
    FROM categories c
    LEFT JOIN transactions t
      ON t.category_id = c.id
     AND t.household_id = p_household_id
     AND t.type = 'expense'
     AND t.date >= p_start
     AND t.date < p_end
    WHERE c.household_id = p_household_id
      AND c.visibility_level IN ('shared', 'category_only')
    GROUP BY c.id, c.name, c.visibility_level;
END;
$function$;

REVOKE ALL ON FUNCTION public.household_category_period_totals(uuid, date, date) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.household_category_period_totals(uuid, date, date) TO authenticated, service_role;
COMMENT ON FUNCTION public.household_category_period_totals(uuid, date, date) IS
  'household_category_totals for expenses in [p_start, p_end): member-gated, sums only, private excluded, in the household owner''s base currency, and only transactions saved while the category was shared with this household.';

-- 2. What each member contributed.
DROP FUNCTION public.household_contributions(uuid);
CREATE FUNCTION public.household_contributions(p_household_id uuid)
RETURNS TABLE(user_id uuid, email text, contribution_percentage numeric, contributed numeric,
              currency text, pending_count bigint)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $function$
DECLARE
  v_currency text := private.household_currency(p_household_id);
BEGIN
  IF NOT private.is_household_member(p_household_id, auth.uid()) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT
      hm.user_id,
      u.email::text,
      hm.contribution_percentage,
      COALESCE(spent.amount, 0)::numeric,
      v_currency,
      spent.pending
    FROM household_members hm
    JOIN auth.users u ON u.id = hm.user_id
    CROSS JOIN LATERAL (
      SELECT SUM(t.household_amount) FILTER (WHERE t.household_currency = v_currency) AS amount,
             COUNT(*) FILTER (WHERE t.household_currency IS DISTINCT FROM v_currency) AS pending
        FROM transactions t
        JOIN categories c ON c.id = t.category_id
       WHERE t.user_id = hm.user_id
         AND t.household_id = p_household_id
         AND c.household_id = p_household_id
         AND t.type = 'expense'
         AND c.visibility_level IN ('shared', 'category_only')
    ) spent
    WHERE hm.household_id = p_household_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.household_contributions(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.household_contributions(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.household_contributions(uuid) IS
  'Story 13.7: per-member percentage + contributed total to the shared pot, in the household owner''s base currency (sums, never rows). Membership-gated. pending_count: transactions with no household amount yet, not in the total.';

-- 3. Ownership moves: the household amounts follow the new owner's currency.
CREATE FUNCTION private.household_amounts_follow_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_currency text := private.household_currency(NEW.id);
BEGIN
  -- In id order, as change_base_currency() takes them.
  PERFORM 1 FROM public.transactions t
    WHERE t.household_id = NEW.id AND t.household_currency IS DISTINCT FROM v_currency
    ORDER BY t.id
    FOR UPDATE;
  -- An update that changes nothing itself: transactions_fill_conversion sees that the
  -- stored household amount is in another currency, and derives it again.
  UPDATE public.transactions t
     SET household_id = t.household_id
   WHERE t.household_id = NEW.id AND t.household_currency IS DISTINCT FROM v_currency;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.household_amounts_follow_owner() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER households_amounts_follow_owner
  AFTER UPDATE OF created_by ON public.households
  FOR EACH ROW
  WHEN (OLD.created_by IS DISTINCT FROM NEW.created_by)
  EXECUTE FUNCTION private.household_amounts_follow_owner();
