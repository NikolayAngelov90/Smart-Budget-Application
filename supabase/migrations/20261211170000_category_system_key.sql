-- =============================================================================
-- categories.system_key: which categories OUR CODE made (Phase D, part 1).
-- Spec: _bmad-output/implementation-artifacts/spec-default-category-names.md
--
-- The app will show the 11 default categories and our "Savings" in the reader's
-- language. To do that it must KNOW that a category is ours, and neither the name
-- nor the colour proves it: production's one "Savings" has our name and our colour,
-- and a person made it, before our code existed. So the code that creates such a
-- category writes this key, and nothing else does.
--
-- NOTHING STORED CHANGES: no name, no colour, no uniqueness rule. Nothing visible
-- changes either; the display is the next PR.
--
-- APPLY-FIRST: one new nullable column that the deployed app never reads.
--
-- BACKFILL, measured in production on 2026-12-11, read-only:
--   defaults: 33 of 33 marked. "Savings": 0 of 1 marked, 1 left (a person's own).
-- =============================================================================

SET lock_timeout = '2s';

-- -----------------------------------------------------------------------------
-- 1. The column. The list is src/lib/categories/systemCategories.ts; the RLS test
--    compares the two.
-- -----------------------------------------------------------------------------
ALTER TABLE public.categories ADD COLUMN system_key text
  CONSTRAINT categories_system_key_known CHECK (system_key IN (
    'dining', 'transport', 'entertainment', 'utilities', 'shopping', 'healthcare',
    'rent', 'salary', 'freelance', 'investment', 'gift', 'savings'
  ));

COMMENT ON COLUMN public.categories.system_key IS
  'Which category of ours this is; NULL for one a person made. Written only by the code that creates it (seeding, goal contributions, the copy in account deletion). The app shows a translated name only while `name` is still the one our code wrote.';

-- -----------------------------------------------------------------------------
-- 2. Backfill: only rows that PROVABLY came from our code.
-- -----------------------------------------------------------------------------
-- backfill:begin (the RLS test runs this part on look-alikes)
WITH seed(key, name, color, type) AS (
  VALUES
    ('dining', 'Dining', '#f56565', 'expense'),
    ('transport', 'Transport', '#4299e1', 'expense'),
    ('entertainment', 'Entertainment', '#9f7aea', 'expense'),
    ('utilities', 'Utilities', '#48bb78', 'expense'),
    ('shopping', 'Shopping', '#ed8936', 'expense'),
    ('healthcare', 'Healthcare', '#38b2ac', 'expense'),
    ('rent', 'Rent', '#e53e3e', 'expense'),
    ('salary', 'Salary', '#38a169', 'income'),
    ('freelance', 'Freelance', '#4299e1', 'income'),
    ('investment', 'Investment', '#9f7aea', 'income'),
    ('gift', 'Gift', '#f56565', 'income')
),
-- The seeding is one INSERT, so all 11 of a person have one creation time.
seeded AS (
  SELECT c.user_id, c.created_at
    FROM public.categories c
    JOIN seed s ON s.name = c.name AND s.color = c.color AND s.type = c.type::text
   WHERE c.is_predefined
   GROUP BY c.user_id, c.created_at
  HAVING count(*) = 11
)
UPDATE public.categories c
   SET system_key = s.key
  FROM seed s, seeded d
 WHERE c.is_predefined AND c.system_key IS NULL
   AND s.name = c.name AND s.color = c.color AND s.type = c.type::text
   AND d.user_id = c.user_id AND d.created_at = c.created_at;

-- Our code makes "Savings" for a contribution and logs that contribution at once.
UPDATE public.categories c
   SET system_key = 'savings'
 WHERE NOT c.is_predefined AND c.system_key IS NULL
   AND c.name = 'Savings' AND c.color = '#38a169' AND c.type = 'expense'
   AND EXISTS (
     SELECT 1 FROM public.transactions t
      WHERE t.category_id = c.id AND t.user_id = c.user_id
        AND t.notes LIKE 'Savings: %'
        AND t.created_at BETWEEN c.created_at AND c.created_at + interval '10 seconds'
   );
-- backfill:end

DO $$
DECLARE
  v record;
BEGIN
  SELECT count(*) FILTER (WHERE is_predefined AND system_key IS NOT NULL) AS defaults_marked,
         count(*) FILTER (WHERE is_predefined AND system_key IS NULL) AS defaults_left,
         count(*) FILTER (WHERE name = 'Savings' AND system_key IS NOT NULL) AS savings_marked,
         count(*) FILTER (WHERE name = 'Savings' AND system_key IS NULL) AS savings_left
    INTO v FROM public.categories;
  RAISE NOTICE 'system_key backfill: defaults % marked, % left; Savings % marked, % left',
    v.defaults_marked, v.defaults_left, v.savings_marked, v.savings_left;
END $$;

-- -----------------------------------------------------------------------------
-- 3. The seeding at the first sign-in writes the keys. This function was only in
--    supabase/seed.sql until now, without the pinned search_path that 038 gave it
--    in production. Here it has both, so the entry in the drift allowlist goes.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.seed_user_categories(target_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  INSERT INTO categories (user_id, name, color, type, is_predefined, system_key) VALUES
    (target_user_id, 'Dining', '#f56565', 'expense', true, 'dining'),
    (target_user_id, 'Transport', '#4299e1', 'expense', true, 'transport'),
    (target_user_id, 'Entertainment', '#9f7aea', 'expense', true, 'entertainment'),
    (target_user_id, 'Utilities', '#48bb78', 'expense', true, 'utilities'),
    (target_user_id, 'Shopping', '#ed8936', 'expense', true, 'shopping'),
    (target_user_id, 'Healthcare', '#38b2ac', 'expense', true, 'healthcare'),
    (target_user_id, 'Rent', '#e53e3e', 'expense', true, 'rent'),
    (target_user_id, 'Salary', '#38a169', 'income', true, 'salary'),
    (target_user_id, 'Freelance', '#4299e1', 'income', true, 'freelance'),
    (target_user_id, 'Investment', '#9f7aea', 'income', true, 'investment'),
    (target_user_id, 'Gift', '#f56565', 'income', true, 'gift');
END;
$$;

REVOKE ALL ON FUNCTION public.seed_user_categories(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seed_user_categories(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.seed_user_categories(uuid) IS
  'Seeds the 11 default categories of a new user, with their system_key. The same list: DEFAULT_CATEGORIES in src/lib/utils/constants.ts.';

-- -----------------------------------------------------------------------------
-- 4. A member's shared categories move to the owner (removal, account deletion).
--    20261127190000's definition; only the UPDATE of categories is changed.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.move_member_shared_objects(
  p_household UUID,
  p_member UUID,
  p_cause TEXT
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner UUID;
  v_household_name TEXT;
  v_departing UUID := CASE WHEN p_cause = 'account_deleted' THEN p_member END;
  v_cat RECORD;
  v_name TEXT;
  v_n INTEGER;
  v_moved INTEGER := 0;
  v_budgets INTEGER := 0;
  v_goals INTEGER := 0;
  v_renamed_from TEXT[] := '{}';
  v_renamed_to TEXT[] := '{}';
  v_i INTEGER;
  v_kind TEXT;
  v_state TEXT;
  v_message TEXT;
BEGIN
  SELECT created_by, name INTO v_owner, v_household_name
    FROM public.households WHERE id = p_household;
  -- No household, or the member IS the owner (ownership must be transferred
  -- before calling this): nothing to move.
  IF v_owner IS NULL OR v_owner = p_member THEN
    RETURN 0;
  END IF;

  -- Shared categories. categories is UNIQUE(user_id, name, type), so a name the
  -- owner already uses gets a LANGUAGE-NEUTRAL numeric suffix ("Name 2") - never
  -- a translated word frozen into stored data. Base truncated to fit VARCHAR(100).
  FOR v_cat IN
    SELECT id, name, type FROM public.categories
     WHERE user_id = p_member AND household_id = p_household
     ORDER BY created_at, id
     FOR UPDATE
  LOOP
    v_name := v_cat.name;
    v_n := 1;
    WHILE EXISTS (
      SELECT 1 FROM public.categories
       WHERE user_id = v_owner AND name = v_name AND type = v_cat.type
    ) LOOP
      v_n := v_n + 1;
      -- rtrim (spec-cyrillic-names): a cut just after a space would otherwise
      -- leave a DOUBLED space before the suffix, which public.is_clean_name refuses.
      v_name := rtrim(left(v_cat.name, 100 - length(' ' || v_n)), ' ') || ' ' || v_n;
    END LOOP;
    UPDATE public.categories c
       SET user_id = v_owner,
           name = v_name,
           -- system_key: the owner's goal contributions must keep going where they
           -- go now. So a Savings that moves here stays one only while it has that
           -- name (an owner with their own "Savings" makes it "Savings 2") and the
           -- owner has no marked one.
           system_key = CASE
             WHEN c.system_key = 'savings' AND (v_name <> 'Savings' OR EXISTS (
               SELECT 1 FROM public.categories own
                WHERE own.user_id = v_owner AND own.system_key = 'savings'
             )) THEN NULL
             ELSE c.system_key
           END
     WHERE c.id = v_cat.id;
    v_moved := v_moved + 1;

    -- A renamed category is the surprise worth a notice; an unrenamed one keeps
    -- the name the owner already saw. Remembered here, told below.
    IF v_name <> v_cat.name THEN
      v_renamed_from := v_renamed_from || v_cat.name::text;
      v_renamed_to := v_renamed_to || v_name;
    END IF;
  END LOOP;

  -- Shared budgets: the personal-budget unique index is WHERE household_id IS
  -- NULL, so shared budgets cannot collide.
  UPDATE public.category_budgets SET user_id = v_owner
   WHERE user_id = p_member AND household_id = p_household;
  GET DIAGNOSTICS v_budgets = ROW_COUNT;

  UPDATE public.goals SET user_id = v_owner, updated_at = now()
   WHERE user_id = p_member AND household_id = p_household;
  GET DIAGNOSTICS v_goals = ROW_COUNT;

  v_moved := v_moved + v_budgets + v_goals;

  -- The owner's notices, OFF THE CRITICAL PATH: a failure here - even the writer
  -- missing - rolls back these notices alone and is recorded (section 3).
  IF p_cause IS NOT NULL THEN
    BEGIN
      v_kind := 'category_renamed';
      FOR v_i IN 1 .. coalesce(array_length(v_renamed_from, 1), 0) LOOP
        PERFORM private.record_account_notice(
          v_owner, 'category_renamed', p_cause, p_household,
          jsonb_build_object('household', v_household_name,
                             'from', v_renamed_from[v_i], 'to', v_renamed_to[v_i]),
          v_departing
        );
      END LOOP;

      v_kind := 'shared_plans_received';
      IF v_budgets + v_goals > 0 THEN
        PERFORM private.record_account_notice(
          v_owner, 'shared_plans_received', p_cause, p_household,
          jsonb_build_object('household', v_household_name, 'goals', v_goals, 'budgets', v_budgets),
          v_departing
        );
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_state := SQLSTATE;
      v_message := SQLERRM;
      BEGIN
        INSERT INTO private.account_notice_failures (stage, kind, sqlstate)
        VALUES (CASE WHEN v_departing IS NULL THEN 'write' ELSE 'stage' END, v_kind, v_state);
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'account notice failure could not be recorded: % (%)', SQLERRM, SQLSTATE;
      END;
      RAISE WARNING 'owner notices not recorded (kind %): % (%)', v_kind, v_message, v_state;
    END;
  END IF;

  RETURN v_moved;
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Account deletion gives people copies of the categories they used.
--    20261125100000's definition; only the copy's INSERT and its SELECT changed.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prepare_account_deletion(p_user UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_household UUID;
  v_household_name TEXT;
  v_new_owner UUID;
  v_seniority BOOLEAN;
  v_transferred BOOLEAN := false;
  v_moved INTEGER := 0;
  v_copied INTEGER := 0;
  v_repointed INTEGER := 0;
  v_count INTEGER;
  v_target UUID;
  r RECORD;
  -- What was COPIED, to whom: two parallel arrays, appended to on the critical
  -- path (an append cannot fail) and turned into notices in a guarded block.
  v_copy_to UUID[] := '{}';
  v_copy_name TEXT[] := '{}';
  v_recipient UUID;
  v_names JSONB;
  v_state TEXT;
  v_message TEXT;
BEGIN
  -- (a) OWNERSHIP + (b) SHARED OBJECTS, per household the user belongs to.
  -- One household per user is enforced in the service; looping is defensive.
  FOR v_household IN
    SELECT household_id FROM public.household_members WHERE user_id = p_user
  LOOP
    PERFORM 1 FROM public.households WHERE id = v_household FOR UPDATE;

    IF EXISTS (SELECT 1 FROM public.households WHERE id = v_household AND created_by = p_user) THEN
      -- P1: the household continues under the longest-standing remaining member.
      SELECT user_id INTO v_new_owner
        FROM public.household_members
       WHERE household_id = v_household AND user_id <> p_user
       ORDER BY joined_at ASC NULLS LAST, user_id ASC
       LIMIT 1;

      IF v_new_owner IS NOT NULL THEN
        UPDATE public.households SET created_by = v_new_owner, updated_at = now()
         WHERE id = v_household
         RETURNING name INTO v_household_name;
        UPDATE public.household_members SET role = 'admin'
         WHERE household_id = v_household AND user_id = v_new_owner;
        -- Keep "the admin IS the owner" true even if the auth delete is then
        -- refused: without this a failed deletion leaves a two-admin household,
        -- and "the admin" and created_by could name different people.
        UPDATE public.household_members SET role = 'member'
         WHERE household_id = v_household AND user_id = p_user;
        v_transferred := true;

        -- The new owner's notice, OFF THE CRITICAL PATH: everything it needs is
        -- computed in here, and a failure - even the writer missing - rolls back
        -- this block alone and is recorded (section 3).
        BEGIN
          -- "Longest-standing" is only KNOWN when every candidate has a join
          -- date; otherwise the pick fell back to id order and the text must not
          -- claim it. (joined_at is untouched by the role updates above.)
          v_seniority := NOT EXISTS (
            SELECT 1 FROM public.household_members
             WHERE household_id = v_household AND user_id <> p_user AND joined_at IS NULL
          );
          PERFORM private.record_account_notice(
            v_new_owner, 'household_transferred', 'account_deleted', v_household,
            jsonb_build_object('household', v_household_name, 'seniority', v_seniority),
            p_user
          );
        EXCEPTION WHEN OTHERS THEN
          v_state := SQLSTATE;
          v_message := SQLERRM;
          BEGIN
            INSERT INTO private.account_notice_failures (stage, kind, sqlstate)
            VALUES ('stage', 'household_transferred', v_state);
          EXCEPTION WHEN OTHERS THEN
            RAISE WARNING 'account notice failure could not be recorded: % (%)', SQLERRM, SQLSTATE;
          END;
          RAISE WARNING 'new-owner notice not staged: % (%)', v_message, v_state;
        END;
      END IF;
      -- Sole member: nothing to transfer. The auth.users cascade deletes the
      -- household, as before (P2).
    END IF;

    -- Creator (now a member of a household owned by someone else) or plain
    -- member alike: their shared objects go to the owner. Returns 0 for a sole
    -- member, who is still the owner.
    v_moved := v_moved + private.move_member_shared_objects(v_household, p_user, 'account_deleted');
  END LOOP;

  -- (c) P1 for categories: every category the user STILL owns that another
  -- user's row references is copied to that user - or that user's existing
  -- same name+type category is reused (same user, type and name IS the same
  -- category for them) - and their rows repointed. Without this the auth.users
  -- cascade either deletes those rows (category_budgets, value_categories),
  -- detaches them (wishlist_items), or is REFUSED by transactions.category_id
  -- ON DELETE RESTRICT.
  FOR r IN
    SELECT DISTINCT c.id AS cat_id, ref.user_id AS other_user,
           c.name, c.type, c.color, c.visibility_level, c.system_key
      FROM public.categories c
      JOIN (
        SELECT user_id, category_id FROM public.transactions WHERE user_id <> p_user
        UNION
        SELECT user_id, category_id FROM public.category_budgets WHERE user_id <> p_user
        UNION
        SELECT user_id, category_id FROM public.value_categories WHERE user_id <> p_user
        UNION
        SELECT user_id, category_id FROM public.wishlist_items
         WHERE user_id <> p_user AND category_id IS NOT NULL
      ) ref ON ref.category_id = c.id
     WHERE c.user_id = p_user
  LOOP
    SELECT id INTO v_target FROM public.categories
     WHERE user_id = r.other_user AND name = r.name AND type = r.type;
    IF v_target IS NULL THEN
      -- system_key: the copy is what this person has been seeing, so it keeps the
      -- key and with it the shown name. For a Savings, the move's rule (above).
      INSERT INTO public.categories (user_id, name, color, type, is_predefined, household_id, visibility_level, system_key)
      VALUES (r.other_user, r.name, r.color, r.type, false, NULL, r.visibility_level,
        CASE
          WHEN r.system_key = 'savings' AND (r.name <> 'Savings' OR EXISTS (
            SELECT 1 FROM public.categories own
             WHERE own.user_id = r.other_user AND own.system_key = 'savings'
          )) THEN NULL
          ELSE r.system_key
        END)
      RETURNING id INTO v_target;
      v_copied := v_copied + 1;
      -- Only a real COPY is reported: a reused same-name category was already theirs.
      v_copy_to := v_copy_to || r.other_user;
      v_copy_name := v_copy_name || r.name::text;
    END IF;

    UPDATE public.transactions SET category_id = v_target
     WHERE user_id = r.other_user AND category_id = r.cat_id;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_repointed := v_repointed + v_count;

    -- A personal budget for the same period on the target already exists ->
    -- leave this one; the user keeps an equivalent budget, and the duplicate
    -- goes with the deleted category.
    UPDATE public.category_budgets b SET category_id = v_target
     WHERE b.user_id = r.other_user AND b.category_id = r.cat_id
       AND NOT (b.household_id IS NULL AND EXISTS (
         SELECT 1 FROM public.category_budgets x
          WHERE x.user_id = r.other_user AND x.household_id IS NULL
            AND x.category_id = v_target AND x.period = b.period));
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_repointed := v_repointed + v_count;

    -- value_categories is UNIQUE(value_id, category_id): skip a mapping that
    -- already exists on the target (it is the same mapping).
    UPDATE public.value_categories v SET category_id = v_target
     WHERE v.user_id = r.other_user AND v.category_id = r.cat_id
       AND NOT EXISTS (
         SELECT 1 FROM public.value_categories x
          WHERE x.value_id = v.value_id AND x.category_id = v_target);
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_repointed := v_repointed + v_count;

    UPDATE public.wishlist_items SET category_id = v_target
     WHERE user_id = r.other_user AND category_id = r.cat_id;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_repointed := v_repointed + v_count;
  END LOOP;

  -- One notice per person who received copies: the names sorted and distinct,
  -- and whether they share a household with the person leaving ("a household
  -- member" is only claimed when they do). OFF THE CRITICAL PATH, as above.
  BEGIN
    FOR v_recipient, v_names IN
      SELECT t.recipient, jsonb_agg(DISTINCT t.name ORDER BY t.name)
        FROM unnest(v_copy_to, v_copy_name) AS t(recipient, name)
       GROUP BY t.recipient
       ORDER BY t.recipient
    LOOP
      PERFORM private.record_account_notice(
        v_recipient, 'categories_copied', 'account_deleted', NULL,
        jsonb_build_object(
          'categories', v_names,
          'shared_household', EXISTS (
            SELECT 1 FROM public.household_members a
              JOIN public.household_members b ON b.household_id = a.household_id
             WHERE a.user_id = p_user AND b.user_id = v_recipient
          )
        ),
        p_user
      );
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    v_state := SQLSTATE;
    v_message := SQLERRM;
    BEGIN
      INSERT INTO private.account_notice_failures (stage, kind, sqlstate)
      VALUES ('stage', 'categories_copied', v_state);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'account notice failure could not be recorded: % (%)', SQLERRM, SQLSTATE;
    END;
    RAISE WARNING 'copied-categories notices not staged: % (%)', v_message, v_state;
  END;

  RETURN jsonb_build_object(
    'ownership_transferred', v_transferred,
    'shared_objects_moved', v_moved,
    'categories_copied', v_copied,
    'rows_repointed', v_repointed
  );
END;
$$;

-- A later migration in the same session must not inherit this.
RESET lock_timeout;
