#!/usr/bin/env bash
# =============================================================================
# Finds failures that a PASSING test suite absorbed.
#
#   detect-masked-failures.sh [jest args...]
#
# WHY THIS EXISTS, AND WHY MIGRATION ALONE DOES NOT REPLACE IT
# =============================================================================
# A hand-rolled Supabase chain mock lists the methods the production code
# happened to call on the day it was written. When production later reaches for
# one more, the call throws `TypeError: ... is not a function` - and if that
# throw lands in a `catch` that logs and continues, NO ASSERTION EVER SEES IT.
# The test passes. The code path it claims to cover never ran.
#
# Migrating to the shared chain mock does NOT find these. Measured on
# goalService, the one confirmed instance: before migration the savings-logging
# path died on a missing `maybeSingle`; after migration the Proxy let execution
# continue, the path failed for a different reason, and production's non-fatal
# catch absorbed THAT just as completely. 23/23 passed both ways. The migration
# removes the hand-rolled SHAPE so the class cannot recur; it is not a detector.
#
# This is the detector, and it is the only thing that has ever found an instance.
#
# WHAT IT LOOKS FOR, two shapes:
#   1. `is not a function`  - a chain reaching a method the mock does not have.
#   2. `(non-fatal)`        - this codebase's marker for a deliberately
#                             swallowed best-effort failure. 30 occurrences in
#                             src, 6 files logging one. A non-fatal line in a
#                             PASSING suite means a best-effort path failed and
#                             nothing asserted on it.
#
# A SWALLOW THAT IS THE POINT OF A TEST is exempted by a marker directly above
# that it()/test():   // detector: expected-swallow — <reason>
# and the exemption must keep being USED: a marker whose test ran and produced
# no swallow is STALE and fails the run, so fixing the deliberate swallow away
# cannot leave a hiding place behind. Attribution and markers live in
# masked-failures-scan.mjs, which reads each swallow's test-file stack frame.
#
# ABSENCE ASSERTIONS FAIL OPEN, so this script is PAIRED WITH A MUST-FIND
# CONTROL. "0 masked failures" from a script that read nothing looks identical
# to "0 masked failures" from a script that worked. Before reporting a clean
# result it runs a FIXTURE that contains one of each shape and requires both to
# be found; if the fixture comes back clean the script fails instead, because at
# that point it cannot tell you anything.
#
# A RUN THAT FAILS ITS TESTS IS NOT THIS SCRIPT'S BUSINESS. Jest's own exit
# status covers that. This looks only at what a run ABSORBED.
# =============================================================================
set -uo pipefail

# --reporters=default on BOTH runs below. The scanner reads the PASS/FAIL lines
# to know which files ran (and so which markers to read). Jest 30 switches to a
# summary-only reporter when it detects an AI agent (CLAUDECODE / AI_AGENT in the
# environment), and the control then failed NOT MEASURED for any agent-run scan
# (found 2026-12-17). Naming the reporter makes the output independent of who runs it.

SELF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FIXTURE="$SELF_DIR/__tests__/masked-failure-fixture.test.ts"
# The logger half: a swallow through a MOCKED logger (jest.logger-bridge.js).
FIXTURE_LOGGER="$SELF_DIR/__tests__/masked-failure-fixture-logger.test.ts"
# ...and a swallow through the REAL logger's warn, which tests never print.
FIXTURE_REALWARN="$SELF_DIR/__tests__/masked-failure-fixture-realwarn.test.ts"
SCANNER="$SELF_DIR/masked-failures-scan.mjs"

# -----------------------------------------------------------------------------
# THE MUST-FIND CONTROL, first. Nothing below is admissible without it.
# -----------------------------------------------------------------------------
echo "=== must-find control: a fixture with one instance of every behaviour ==="
if [ ! -f "$FIXTURE" ] || [ ! -f "$FIXTURE_LOGGER" ] || [ ! -f "$FIXTURE_REALWARN" ]; then
  echo "::error::NOT MEASURED - the control fixture $FIXTURE is missing, so this script cannot show it detects anything. A clean result from it would mean nothing."
  exit 1
fi

# WHO RUNS THE TOOL IS PART OF THE PROOF (2026-12-17). Jest 30 shortens its
# output when it detects an AI agent (any of the variables below), and the
# scanner then read no PASS lines: this detector was blind when an agent ran it,
# while CI and Niki saw it working. The reporter is pinned on every run, and the
# control runs TWICE - as a person/CI would (none of the variables set) and as
# an agent would (AI_AGENT=1) - and must find every planted swallow both times.
# Jest's list, from @jest/core detectAgent():
AGENT_VARS=(AI_AGENT AUGMENT_AGENT CLAUDE_CODE CLAUDECODE CODEX_SANDBOX CODEX_THREAD_ID CURSOR_AGENT GEMINI_CLI GOOSE_PROVIDER OPENCODE REPL_ID)
UNSET_AGENT=()
for v in "${AGENT_VARS[@]}"; do UNSET_AGENT+=(-u "$v"); done

run_control() { # $1 = label; the rest = the env(1) arguments for this run
  local label="$1"; shift
  local log; log=$(mktemp)
  # --testPathIgnorePatterns OVERRIDES jest.config.js's ignore of the fixtures,
  # which is what lets the control run at all.
  env "$@" npx jest "$FIXTURE" "$FIXTURE_LOGGER" "$FIXTURE_REALWARN" --reporters=default --testPathIgnorePatterns '/node_modules/' --silent=false > "$log" 2>&1 || true
  echo "  -- run $label"
  # Eight must-finds: an unmarked missing method, an unmarked swallow, a MARKED
  # swallow explained, a STALE marker caught, and - through jest.logger-bridge.js -
  # a swallow behind a MOCKED logger found, a marked one explained, a swallow
  # through the REAL logger's warn (never printed in tests) found, and a marked
  # swallow with no test-file frame attributed by test name. Any one missing and
  # nothing below can be trusted.
  if ! node "$SCANNER" --mode control "$log" | sed 's/^/    /'; then
    echo "::error::NOT MEASURED - run $label: the control fixture did not demonstrate every behaviour, so this detector is not reading what it claims to read. Fix the detector or the fixture; do NOT treat a clean scan as clean."
    echo "--- control output ---"
    tail -40 "$log"
    rm -f "$log"
    exit 1
  fi
  rm -f "$log"
}

run_control "as a person or CI would (no agent variable set)" "${UNSET_AGENT[@]}"
run_control "as an AI agent would (AI_AGENT=1)" AI_AGENT=1

# Non-vacuity of the agent run, informational: does THIS Jest still shorten its
# output for an agent? (If a future Jest stops, the run above proves less, and
# this line says so instead of the run looking like a test of something.)
PROBE=$(mktemp)
env AI_AGENT=1 npx jest "$FIXTURE_REALWARN" --testPathIgnorePatterns '/node_modules/' > "$PROBE" 2>&1 || true
if grep -qE '^(PASS|FAIL) ' "$PROBE"; then
  echo "  note: this Jest no longer shortens its output for agents, so the agent run proves only that pinning does no harm"
else
  echo "  agent mode is live in this Jest: without --reporters=default an agent run prints no PASS lines (the hazard the pin closes)"
fi
rm -f "$PROBE"
echo "  ok: all eight behaviours demonstrated in BOTH runs, so a clean scan below is meaningful"

# -----------------------------------------------------------------------------
# THE REAL SCAN
# -----------------------------------------------------------------------------
echo
echo "=== scanning: npx jest ${*:-<whole suite>} ==="
RUN_LOG=$(mktemp)
# jest.config.js already ignores the fixture, so the real scan needs no
# exclusion of its own - one definition, in the config.
npx jest "$@" --reporters=default > "$RUN_LOG" 2>&1
JEST_EXIT=$?

TALLY=$(grep -E '^Tests:' "$RUN_LOG" | tail -1 || true)
echo "  jest exit : $JEST_EXIT"
echo "  ${TALLY:-<no Tests: line - the run did not summarise>}"

if [ -z "$TALLY" ]; then
  echo "::error::NOT MEASURED - the run produced no Tests: summary, so there is no run to scan."
  tail -20 "$RUN_LOG"
  rm -f "$RUN_LOG"
  exit 1
fi

echo
if ! node "$SCANNER" --mode main "$RUN_LOG"; then
  echo
  echo "::error::Masked failures, or a stale/misplaced marker. A finding is a PASSING test whose production code hit a failure path nothing asserted on - diagnose it; do not silence the log. If the swallow IS the point of the test, assert on it and mark the test (see the header)."
  rm -f "$RUN_LOG"
  exit 1
fi

echo "  none unexplained"
rm -f "$RUN_LOG"
exit 0
