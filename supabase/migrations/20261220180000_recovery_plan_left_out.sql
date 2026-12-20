-- =============================================================================
-- A recovery plan remembers the categories it left out
-- (spec-currencies-goals-pdf.md 18; Niki 2026-12-20).
--
-- A category with an amount still waiting for its rate in the last three months gets
-- no target: the target is kept for 30 days, and a month that was only half counted
-- would make it too low. A plan that leaves a category out without saying so claims
-- more than it knows. So it says how many, "until their amounts are converted", and to
-- keep that word it must still know WHICH ones once they are.
--
-- One column: the ids of those categories. The app empties it as their amounts convert.
-- Every plan that exists was made before a category could be left out, so '{}' is true
-- for it.
--
-- RLS and grants are the table's own (018): the person reads and updates their own plan.
--
-- PRODUCTION, read-only, 2026-12-20: 3 plans, all of them abandoned.
--
-- APPLY-FIRST: additive; the deployed app neither reads nor writes the column.
-- =============================================================================

ALTER TABLE public.recovery_plans
  ADD COLUMN left_out_category_ids uuid[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.recovery_plans.left_out_category_ids IS
  'Categories left out because an amount in their last three months was not converted yet. Emptied by the app as they convert; a category over its usual spending then gets its target.';
