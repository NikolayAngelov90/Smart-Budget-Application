-- ============================================================================
-- One household per person (Niki, 2027-01-02).
--
-- household_members was unique on (household_id, user_id), not on the person. The
-- app checks "in none yet" and then writes, so two requests at the same moment
-- both passed, and from then on every read of that person's household failed.
--
-- Measured in production right before this file was written (read-only, counts
-- only): 3 memberships, 3 people, 0 people with more than one. If there is one
-- after all, ADD CONSTRAINT fails and nothing of this file is applied.
--
-- migration-order: app-first. It restricts what the app may write. The app that
-- answers the refusal with "you already belong to a household" ships before it.
--
-- Nothing else adds a membership or changes whose it is: removal and account
-- deletion only delete rows or change a role, so leaving one household and
-- joining another still works.
--
-- To undo: drop the constraint and create the index again.
-- ============================================================================

-- The table is small and the work takes milliseconds. Should a long transaction
-- hold it, give up instead of queueing every reader: run the apply again.
SET lock_timeout = '5s';

ALTER TABLE public.household_members
  ADD CONSTRAINT household_members_one_per_person UNIQUE (user_id);

-- Its index serves every lookup by person, so the plain one on the same column
-- (020) only costs writes.
DROP INDEX IF EXISTS public.idx_household_members_user;

COMMENT ON TABLE public.household_members IS
  'Household membership with role. One household per person: household_members_one_per_person.';

RESET lock_timeout;
