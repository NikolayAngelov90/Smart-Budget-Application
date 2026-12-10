-- =============================================================================
-- A transaction is visible to the household only while its category is shared.
--
-- transactions.household_id is written once, when the transaction is saved. The
-- read policy and household_contributions() trusted it alone, so it outlived the
-- sharing. Un-share a category, or delete it and move its transactions to a
-- personal one, and the household could still read the rows; their amounts also
-- still counted in what each member "contributed" on the household screen.
-- Found 2026-12-10. On that day production held no such row.
--
-- The rule now asks the CATEGORY, at read time: it must be shared with the same
-- household the transaction was saved for. Nothing has to remember to clear
-- household_id, in the app or in a later function, and a row that is already
-- stale is covered too. Sharing the category again shows its rows again.
--
-- WHO IS AFFECTED: only other members' reads. A person always sees their own
-- rows, and nothing here changes what anybody may write.
--
-- APPLY-FIRST: it only narrows what co-members read. The deployed app never
-- depends on reading a row whose category is not shared.
-- =============================================================================

-- ALTER POLICY waits for an ACCESS EXCLUSIVE lock on transactions, and everything
-- else queues behind a waiting lock. If it is not free within 2 s the apply fails
-- cleanly, nothing changed, and can be run again.
SET lock_timeout = '2s';

-- -----------------------------------------------------------------------------
-- 1. The question the policy asks.
--    SECURITY DEFINER, as private.category_visibility is: the answer must not
--    depend on what the reader may see in categories. It returns one boolean
--    about a category, and the private schema is not exposed by the API.
--    anon keeps EXECUTE because a policy's functions are checked for whoever
--    runs the query: without it an anonymous read would be an error instead of
--    an empty list.
-- -----------------------------------------------------------------------------
CREATE FUNCTION private.category_shared_with(p_category_id uuid, p_household_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.categories c
     WHERE c.id = p_category_id
       AND c.household_id = p_household_id
       AND c.visibility_level = 'shared'::public.visibility_level
  );
$$;

REVOKE ALL ON FUNCTION private.category_shared_with(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.category_shared_with(uuid, uuid)
  TO anon, authenticated, service_role;

COMMENT ON FUNCTION private.category_shared_with(uuid, uuid) IS
  'True while the category is shared, rows included, with exactly this household. Read by the SELECT policy on transactions.';

-- -----------------------------------------------------------------------------
-- 2. The read policy. ALTER, not DROP and CREATE: the table is never without it,
--    and a different name fails the apply loudly.
--    category_shared_with() replaces category_visibility(...) = 'shared' and
--    includes it.
-- -----------------------------------------------------------------------------
ALTER POLICY "Users can view their own transactions" ON public.transactions
  USING (
    (SELECT auth.uid()) = user_id
    OR (
      household_id IS NOT NULL
      AND private.is_household_member(household_id, (SELECT auth.uid()))
      AND private.category_shared_with(category_id, household_id)
    )
  );

COMMENT ON COLUMN public.transactions.household_id IS
  'The household its category was shared with when the transaction was saved (server-derived). Members see the row only while the category is STILL shared with that household: see the SELECT policy.';

-- -----------------------------------------------------------------------------
-- 3. The contributions on the household screen. One line added: the category
--    must still belong to this household. The rest is unchanged.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.household_contributions(p_household_id uuid)
RETURNS TABLE(user_id uuid, email text, contribution_percentage numeric, contributed numeric)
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
    SELECT
      hm.user_id,
      u.email::text,
      hm.contribution_percentage,
      COALESCE((
        SELECT SUM(t.amount)
        FROM transactions t
        JOIN categories c ON c.id = t.category_id
        WHERE t.user_id = hm.user_id
          AND t.household_id = p_household_id
          AND c.household_id = p_household_id
          AND t.type = 'expense'
          AND c.visibility_level IN ('shared', 'category_only')
      ), 0)::numeric AS contributed
    FROM household_members hm
    JOIN auth.users u ON u.id = hm.user_id
    WHERE hm.household_id = p_household_id;
END;
$function$;

-- A later migration in the same session must not inherit this.
RESET lock_timeout;
