-- ============================================================================
-- Production and the migrations agree on four constraints and indexes
-- (2026-12-16). Found by the drift check's new CONSTRAINT and INDEX kinds on
-- their first run; until then nothing compared them.
--
-- Each statement is written to leave BOTH sides in the same state: a no-op where
-- the object is already right, a change where it drifted. Measured in production
-- right before this file was written (read-only):
--   streaks: 2 rows, 0 with longest_streak < current_streak
--   detected_subscriptions: 5 rows, 0 with estimated_amount = 0
--   household_invitations: 0 pending, 0 emails with capitals, 0 case duplicates
--
-- migration-order: app-first. Two of these restrict writes in production. The app
-- already writes within them (streakEngine keeps longest >= current; every
-- invitation write lowercases the email), so this ships alone, with no app code.
-- ============================================================================

-- 1. streaks: production had only (longest_streak >= 0). 034 also requires
--    longest_streak >= current_streak. Production's constraint has another name,
--    because its expression differs, so both names are dropped first.
ALTER TABLE public.streaks DROP CONSTRAINT IF EXISTS streaks_longest_streak_check;
ALTER TABLE public.streaks DROP CONSTRAINT IF EXISTS streaks_check;
ALTER TABLE public.streaks
  ADD CONSTRAINT streaks_check CHECK (longest_streak >= 0 AND longest_streak >= current_streak);

-- 2. detected_subscriptions: production requires estimated_amount > 0, 012 said
--    >= 0. 012 never ran in production (the table already existed), so production's
--    rule is the one that has always held. A detected subscription of 0 is not a
--    subscription, so the stricter rule becomes the repo's too.
ALTER TABLE public.detected_subscriptions
  DROP CONSTRAINT IF EXISTS detected_subscriptions_estimated_amount_check;
ALTER TABLE public.detected_subscriptions
  ADD CONSTRAINT detected_subscriptions_estimated_amount_check CHECK (estimated_amount > 0);

-- 3. household_invitations: production's idx_invitations_active was on (household_id,
--    email); 021 defines it on lower(email). The migrations' version is the intent:
--    one pending invitation per address in a household, whatever its capitals.
DROP INDEX IF EXISTS public.idx_invitations_active;
CREATE UNIQUE INDEX idx_invitations_active
  ON public.household_invitations (household_id, lower(email))
  WHERE status = 'pending';

-- 4. wishlist_items: production had an extra idx_wishlist_items_user on (user_id),
--    made by hand. 033's idx_wishlist_items_user_status on (user_id, status) serves
--    every query on user_id, so the extra one only slowed writes.
DROP INDEX IF EXISTS public.idx_wishlist_items_user;
