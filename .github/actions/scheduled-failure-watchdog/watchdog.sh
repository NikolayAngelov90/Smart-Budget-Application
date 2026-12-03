#!/usr/bin/env bash
# The scheduled-failure watchdog's state machine. See action.yml for WHY it
# exists and the design of each case; this file is the code, moved out of
# action.yml so it can be tested (scripts/__tests__/scheduled-failure-watchdog.test.ts
# runs it against a fake `gh`).
#
# Inputs come from the environment: CHECK_NAME WD_LABEL OUTCOME SIGNATURE DETAILS
# RUN_URL CADENCE SILENCE_LABEL MAX_COMMENTS REPO. WATCHDOG_TODAY (yyyy-mm-dd)
# overrides today's date - a test seam only.
#
# THE STREAK, corrected after issue #111 (2026-12-03). The first version read the
# first-failure date and the count back from the issue body on every failure,
# and a SUCCESS closed the issue without touching the body. So a failure after a
# pass continued the OLD streak: #111 said "4 consecutive nights, every one since
# 2026-11-27" when 28 and 30 November had passed. Now:
#   - a success writes `- consecutive failures: 0` and `- last passed: <date>`
#     into the body, so the next failure starts a NEW streak (first failure =
#     that day, count 1). A hand close is not a pass, so it does not reset the
#     streak - closing is a signal that someone looked, not that anything is fixed;
#   - the count is of SCHEDULED RUNS. GitHub does not start every scheduled run
#     (no run started on 2026-12-02), so "nights" would claim days that never
#     ran. Days inside the streak on which no run started are named;
#   - success comments carry their own marker and are never edited in place: the
#     first version counted them toward the comment cap and overwrote the
#     30 November "passed" comment with a later failure, erasing the record that
#     it had passed.
set -euo pipefail

TODAY=${WATCHDOG_TODAY:-$(date -u '+%Y-%m-%d')}
FAIL_MARKER='<!-- watchdog-failure-comment -->'
PASS_MARKER='<!-- watchdog-success-comment -->'

days_between() { # whole days from $1 to $2 (yyyy-mm-dd)
  echo $(( ( $(date -u -d "$2" +%s) - $(date -u -d "$1" +%s) ) / 86400 ))
}
days_without_run() { # the dates strictly between $1 and $2, space-separated
  local d out=''
  d=$(date -u -d "$1 + 1 day" '+%Y-%m-%d')
  while [ "$d" \< "$2" ]; do
    out="$out${out:+ }$d"
    d=$(date -u -d "$d + 1 day" '+%Y-%m-%d')
  done
  printf '%s' "$out"
}

# ------------------------------------------------------------------- find
gh label create "$WD_LABEL" --color ededed \
  --description "Tracks consecutive scheduled failures of $CHECK_NAME" \
  --force >/dev/null
gh label create "$SILENCE_LABEL" --color fbca04 \
  --description "Suppress the watchdog for the CURRENT failure signature only; a different failure still reopens" \
  --force >/dev/null

NUMBER=''
for ATTEMPT in 1 2 3 4; do
  NUMBER=$(gh issue list --repo "$REPO" --label "$WD_LABEL" --state all \
             --limit 1 --json number --jq '.[0].number // empty')
  [ -n "$NUMBER" ] && break
  if [ "$ATTEMPT" -lt 4 ]; then
    echo "no issue found for label $WD_LABEL (attempt $ATTEMPT) - retrying, a freshly created issue is not listed immediately"
    sleep "${WATCHDOG_RETRY_SLEEP:-3}"
  fi
done

field() { printf '%s' "$BODY" | sed -n "s/^- $1: *//p" | head -1; }
if [ -n "$NUMBER" ]; then
  STATE=$(gh issue view "$NUMBER" --repo "$REPO" --json state --jq '.state')
  BODY=$(gh issue view "$NUMBER" --repo "$REPO" --json body --jq '.body // ""')
  LABELS=$(gh issue view "$NUMBER" --repo "$REPO" --json labels \
             --jq '[.labels[].name] | join(",")')
  case ",$LABELS," in
    *",$SILENCE_LABEL,"*) SILENCED=true ;;
    *) SILENCED=false ;;
  esac
  PREV_FIRST=$(field 'first failure')
  PREV_COUNT=$(field 'consecutive failures')
  PREV_SIG=$(field 'signature')
  PREV_LAST=$(field 'last failure')
  PREV_GAPS=$(field 'days with no run')
  LAST_PASSED=$(field 'last passed')
else
  STATE=''; BODY=''; SILENCED=false
  PREV_FIRST=''; PREV_COUNT=''; PREV_SIG=''; PREV_LAST=''; PREV_GAPS=''; LAST_PASSED=''
fi
[ "$PREV_GAPS" = 'none' ] && PREV_GAPS=''
[ "$LAST_PASSED" = 'never' ] && LAST_PASSED=''

echo "check      : $CHECK_NAME"
echo "outcome    : $OUTCOME"
echo "issue      : ${NUMBER:-<none>} ${STATE:-}"
echo "signature  : ${SIGNATURE:-<none supplied>}"
echo "recorded   : ${PREV_SIG:-<none>}"
echo "silenced   : $SILENCED"

# ---------------------------------------------------------------- SUCCESS
if [ "$OUTCOME" != "failure" ]; then
  if [ -z "$NUMBER" ]; then
    echo "ok: success, and no watchdog issue exists. Nothing to do."
    exit 0
  fi
  # The streak ends HERE, whether or not the issue is open: the body is what the
  # next failure reads, so it must say the streak is over.
  case "$PREV_COUNT" in ''|0|*[!0-9]*) ENDED=false ;; *) ENDED=true ;; esac
  if [ "$ENDED" = true ]; then
    NEW_BODY=$(printf '%s' "$BODY" \
      | sed -e "s/^- consecutive failures: .*/- consecutive failures: 0/" \
            -e '/^- last passed: /d')
    NEW_BODY=$(printf '%s' "$NEW_BODY" | sed -e "s/^- latest run: .*/- last passed: $TODAY\n&/")
    printf '%s' "$NEW_BODY" > wd-body.md
    gh issue edit "$NUMBER" --repo "$REPO" --body-file wd-body.md >/dev/null
    rm -f wd-body.md
  fi
  if [ "$STATE" != "OPEN" ]; then
    echo "ok: success, and the watchdog issue is already closed$([ "$ENDED" = true ] && echo '; its streak is recorded as ended')."
    exit 0
  fi
  RAN="${PREV_COUNT:-?} consecutive scheduled runs"
  [ -n "$PREV_GAPS" ] && RAN="$RAN; no run started on $PREV_GAPS"
  gh issue comment "$NUMBER" --repo "$REPO" --body "$(printf '%s\n\n%s\n' \
    "$PASS_MARKER✅ **$CHECK_NAME passed on $TODAY.**" \
    "It had been failing since ${PREV_FIRST:-an unrecorded date} ($RAN). Closing. Run: $RUN_URL")"
  gh issue close "$NUMBER" --repo "$REPO" --reason completed
  echo "ok: closed issue #$NUMBER after a passing run."
  exit 0
fi

# ---------------------------------------------------------------- FAILURE
if [ -z "$SIGNATURE" ]; then
  echo "::warning::No signature supplied, so silence (if applied) cannot be scoped to a cause and would suppress ANY failure. Pass a signature."
fi

case "$PREV_COUNT" in
  ''|0|*[!0-9]*) CONTINUES=false ;;
  *) CONTINUES=true ;;
esac
[ -z "$NUMBER" ] && CONTINUES=false

if [ "$CONTINUES" = true ]; then
  FIRST=${PREV_FIRST:-$TODAY}
  COUNT=$((PREV_COUNT + 1))
  GAPS=$PREV_GAPS
  if [ -n "$PREV_LAST" ] && [ "$(days_between "$PREV_LAST" "$TODAY")" -gt 1 ]; then
    NEW_GAPS=$(days_without_run "$PREV_LAST" "$TODAY")
    GAPS="$GAPS${GAPS:+ }$NEW_GAPS"
  fi
else
  FIRST=$TODAY; COUNT=1; GAPS=''
fi

if [ "$COUNT" -eq 1 ]; then
  TITLE="$CHECK_NAME failing (since $FIRST)"
else
  TITLE="$CHECK_NAME failing on $COUNT consecutive scheduled runs (since $FIRST)"
fi
[ -n "$GAPS" ] && TITLE="$TITLE - no run started on $(printf '%s' "$GAPS" | wc -w | tr -d ' ') day(s)"

NEW_BODY=$(printf '%s\n' \
  "**$CHECK_NAME has been failing since $FIRST.**" \
  "" \
  "- first failure: $FIRST" \
  "- consecutive failures: $COUNT" \
  "- last failure: $TODAY" \
  "- days with no run: ${GAPS:-none}" \
  "- signature: ${SIGNATURE:-none}" \
  "- last passed: ${LAST_PASSED:-never}" \
  "- latest run: $RUN_URL" \
  "" \
  "<details><summary>What is failing</summary>" \
  "" \
  '```' \
  "${DETAILS:-(no detail supplied)}" \
  '```' \
  "" \
  "</details>" \
  "" \
  "---" \
  "This issue is maintained by \`.github/actions/scheduled-failure-watchdog\`." \
  "It is retitled on each consecutive failure so the duration is visible without opening it," \
  "and it closes itself when a scheduled run next succeeds. The count is of scheduled runs:" \
  "a day on which GitHub started no run is named, not counted." \
  "Closing it by hand does not stop it: the next failure reopens it." \
  "To tolerate a KNOWN failure, add the \`$SILENCE_LABEL\` label — that suppresses reopening" \
  "only while the signature above is unchanged, so a DIFFERENT failure still surfaces.")
printf '%s' "$NEW_BODY" > wd-body.md

# ---- no issue yet: create one
if [ -z "$NUMBER" ]; then
  URL=$(gh issue create --repo "$REPO" --title "$TITLE" --body-file wd-body.md --label "$WD_LABEL")
  rm -f wd-body.md
  echo "ok: opened $URL"
  exit 0
fi

# ---- silenced, and the cause is the one that was silenced
if [ "$SILENCED" = "true" ] && [ -n "$SIGNATURE" ] && [ "$SIGNATURE" = "$PREV_SIG" ]; then
  echo "::notice::$CHECK_NAME is still failing (consecutive runs: $COUNT, since $FIRST) and issue #$NUMBER carries the $SILENCE_LABEL label for THIS signature ($SIGNATURE). Not reopening. Remove the label to hear it again."
  gh issue edit "$NUMBER" --repo "$REPO" --title "$TITLE" --body-file wd-body.md >/dev/null
  rm -f wd-body.md
  echo "ok: issue #$NUMBER updated in place and left closed (silenced for this cause)."
  exit 0
fi

# ---- silenced, but the cause CHANGED: the silence does not carry over
if [ "$SILENCED" = "true" ]; then
  gh issue edit "$NUMBER" --repo "$REPO" --remove-label "$SILENCE_LABEL" >/dev/null
  echo "::warning::Issue #$NUMBER was silenced for signature ${PREV_SIG:-none}, but this failure's signature is ${SIGNATURE:-none}. The cause changed, so the silence does not apply. Reopening and removing the label."
fi

gh issue edit "$NUMBER" --repo "$REPO" --title "$TITLE" --body-file wd-body.md >/dev/null
rm -f wd-body.md
if [ "$STATE" != "OPEN" ]; then
  gh issue reopen "$NUMBER" --repo "$REPO" >/dev/null
  echo "ok: reopened issue #$NUMBER ($([ "$CONTINUES" = true ] && echo 'closed while the failure persisted' || echo 'a new streak after a pass'))."
fi

# ---- comment. Only THIS streak's failure comments count toward the cap, and
# only they are ever edited: a success comment is the record that it passed.
# The comments come oldest first; the streak's comments are the failure comments
# after the newest success comment.
STREAK_IDS=$(gh api "repos/$REPO/issues/$NUMBER/comments" --paginate \
  --jq '.[] | if (.body | contains("watchdog-success-comment")) then "PASS" elif (.body | contains("watchdog-failure-comment")) then (.id | tostring) else empty end' \
  | awk '/^PASS$/ { ids = ""; next } { ids = ids $0 "\n" } END { printf "%s", ids }')
N=$(printf '%s' "$STREAK_IDS" | grep -c . || true)

if [ "$COUNT" -eq 1 ] && [ -n "$LAST_PASSED" ]; then
  LINE1="$FAIL_MARKER❌ **Failing again on $TODAY**, after passing on $LAST_PASSED."
else
  LINE1="$FAIL_MARKER❌ **Still failing on $TODAY.**"
fi
LINE2="Consecutive scheduled runs: **$COUNT**, first failure **$FIRST**.${GAPS:+ No run started on: $GAPS.} Signature \`${SIGNATURE:-none}\`. Run: $RUN_URL"

if [ "$N" -lt "$MAX_COMMENTS" ]; then
  gh issue comment "$NUMBER" --repo "$REPO" \
    --body "$(printf '%s\n\n%s\n' "$LINE1" "$LINE2")"
  echo "ok: appended failure comment ($((N + 1)) of $MAX_COMMENTS for this streak)."
else
  LAST=$(printf '%s' "$STREAK_IDS" | tail -1)
  EDITED=$(printf '%s\n\n%s\n\n%s\n' "$LINE1" "$LINE2" \
    "_This comment is edited in place rather than appended, so the thread stays readable. This streak has now failed **$COUNT** consecutive scheduled runs, since **$FIRST**._")
  printf '%s' "$EDITED" > wd-comment.md
  gh api "repos/$REPO/issues/comments/$LAST" -X PATCH \
    -F "body=@wd-comment.md" >/dev/null
  rm -f wd-comment.md
  echo "ok: edited comment $LAST in place (cap of $MAX_COMMENTS reached for this streak); it carries count $COUNT since $FIRST."
fi
