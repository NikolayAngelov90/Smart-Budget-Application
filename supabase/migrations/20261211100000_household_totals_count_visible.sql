-- =============================================================================
-- The household total counts only what members can see (Niki, 2026-12-11).
--
-- household_category_totals() and household_category_period_totals() added up
-- every transaction in a shared category, including those saved before it was
-- shared. Members cannot see those (household_id is NULL, see the SELECT policy
-- on transactions), so the total was larger than the list it stands above.
-- household_contributions() already counted only the rows saved for the household.
--
-- One line added to each, the same one:  AND t.household_id = p_household_id
-- It sits in the JOIN, not in the WHERE: a shared category with nothing to count
-- is still listed, with 0.
--
-- A category set to 'category_only' shows its total and never its rows; that is
-- what the setting is for. It keeps a total, also without the earlier spending.
--
-- APPLY-FIRST: the same names, arguments and columns, so the deployed app keeps
-- working. CREATE OR REPLACE keeps the grants from 038.
--
-- MEASURED in production on 2026-12-11, read-only. Current month, what the
-- household screen shows: no household changes. All time, which no screen shows:
-- 1 household, 68 transactions, 9,866.77 of 20,539.39 (EUR and USD added up).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.household_category_totals(p_household_id uuid)
RETURNS TABLE(category_id uuid, category_name text, visibility_level visibility_level, total numeric)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $function$
BEGIN
  IF NOT private.is_household_member(p_household_id, auth.uid()) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT c.id, c.name::text, c.visibility_level,
           COALESCE(SUM(t.amount), 0)::numeric AS total
    FROM categories c
    LEFT JOIN transactions t
      ON t.category_id = c.id
     AND t.household_id = p_household_id
    WHERE c.household_id = p_household_id
      AND c.visibility_level IN ('shared', 'category_only')
    GROUP BY c.id, c.name, c.visibility_level;
END;
$function$;

CREATE OR REPLACE FUNCTION public.household_category_period_totals(
  p_household_id uuid,
  p_start date,
  p_end date
)
RETURNS TABLE(category_id uuid, category_name text, visibility_level visibility_level, total numeric)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $function$
BEGIN
  IF NOT private.is_household_member(p_household_id, auth.uid()) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT c.id, c.name::text, c.visibility_level,
           COALESCE(SUM(t.amount), 0)::numeric AS total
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

COMMENT ON FUNCTION public.household_category_totals(uuid) IS
  'Member-gated totals per shared + category_only category (sums, never rows; private excluded). Counts only transactions saved while the category was shared with this household, as the members'' list does.';
COMMENT ON FUNCTION public.household_category_period_totals(uuid, date, date) IS
  'household_category_totals for expenses in [p_start, p_end): member-gated, sums only, private excluded, and only transactions saved while the category was shared with this household.';
