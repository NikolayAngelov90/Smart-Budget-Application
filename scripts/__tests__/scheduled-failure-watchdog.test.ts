/**
 * @jest-environment node
 *
 * The scheduled-failure watchdog's state machine
 * (.github/actions/scheduled-failure-watchdog/watchdog.sh), run against a fake
 * `gh` that keeps one issue's state in a JSON file.
 *
 * Issue #111 (2026-11-27 .. 12-03) is the case it got wrong. The real sequence
 * of scheduled runs was: fail 27 Nov, pass 28, fail 29, pass 30, fail 1 Dec, no
 * run started on 2 Dec, fail 3 Dec. The issue said "failing for 4 consecutive
 * nights (since 2026-11-27) ... every one since 2026-11-27", and a later
 * failure had overwritten the 30 Nov "passed" comment. Each claim the issue
 * makes is checked here against that sequence.
 */

export {};

const fs = jest.requireActual('fs') as typeof import('fs');
const os = jest.requireActual('os') as typeof import('os');
const path = jest.requireActual('path') as typeof import('path');
const { spawnSync } = jest.requireActual('child_process') as typeof import('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const SCRIPT = path.join(ROOT, '.github', 'actions', 'scheduled-failure-watchdog', 'watchdog.sh');

/** A fake gh for exactly the calls watchdog.sh makes; anything else fails loudly. */
const FAKE_GH = `
const fs = require('fs');
const file = process.env.FAKE_STATE;
const st = JSON.parse(fs.readFileSync(file, 'utf8'));
const a = process.argv.slice(2);
const opt = (n) => { const i = a.indexOf(n); return i < 0 ? undefined : a[i + 1]; };
const save = () => fs.writeFileSync(file, JSON.stringify(st, null, 2));
const die = (m) => { process.stderr.write('fake gh: ' + m + ': ' + a.join(' ') + '\\n'); process.exit(1); };
const out = (s) => process.stdout.write(s);
const [c1, c2] = a;
if (c1 === 'label' && c2 === 'create') process.exit(0);
if (c1 === 'issue' && c2 === 'list') { out(st.issue ? String(st.issue.number) : ''); process.exit(0); }
if (c1 === 'issue' && c2 === 'create') {
  st.issue = { number: 111, title: opt('--title'), body: opt('--body') ?? fs.readFileSync(opt('--body-file'), 'utf8'), state: 'OPEN', labels: [opt('--label')] };
  st.comments = []; st.nextId = 1; save(); out('https://example/issues/111\\n'); process.exit(0);
}
if (!st.issue) die('no issue');
const I = st.issue;
if (c1 === 'issue' && c2 === 'view') {
  const j = opt('--json');
  if (j === 'state') out(I.state + '\\n');
  else if (j === 'body') out(I.body + '\\n');
  else if (j === 'labels') out(I.labels.join(',') + '\\n');
  else die('view');
  process.exit(0);
}
if (c1 === 'issue' && c2 === 'edit') {
  if (opt('--title')) I.title = opt('--title');
  if (opt('--body-file')) I.body = fs.readFileSync(opt('--body-file'), 'utf8');
  if (opt('--body') !== undefined) I.body = opt('--body');
  if (opt('--remove-label')) I.labels = I.labels.filter((l) => l !== opt('--remove-label'));
  save(); process.exit(0);
}
if (c1 === 'issue' && c2 === 'comment') { st.comments.push({ id: st.nextId++, body: opt('--body') }); save(); process.exit(0); }
if (c1 === 'issue' && c2 === 'close') { I.state = 'CLOSED'; I.closes = (I.closes || 0) + 1; save(); process.exit(0); }
if (c1 === 'issue' && c2 === 'reopen') { I.state = 'OPEN'; save(); process.exit(0); }
if (c1 === 'api' && /\\/issues\\/\\d+\\/comments$/.test(c2)) {
  // The script's --jq: PASS for a success comment, the id for a failure comment.
  for (const c of st.comments) {
    if (c.body.includes('watchdog-success-comment')) out('PASS\\n');
    else if (c.body.includes('watchdog-failure-comment')) out(c.id + '\\n');
  }
  process.exit(0);
}
if (c1 === 'api' && /\\/issues\\/comments\\/\\d+$/.test(c2) && opt('-X') === 'PATCH') {
  const id = Number(c2.split('/').pop());
  const c = st.comments.find((x) => x.id === id) || die('no comment ' + id);
  c.body = fs.readFileSync(opt('-F').replace(/^body=@/, ''), 'utf8'); c.edited = (c.edited || 0) + 1;
  save(); process.exit(0);
}
die('unhandled call');
`;

type Issue = { title: string; body: string; state: string; labels: string[]; closes?: number };
type State = { issue?: Issue; comments: Array<{ id: number; body: string; edited?: number }> };

function harness() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'watchdog-'));
  const fake = path.join(dir, 'gh.js');
  const stateFile = path.join(dir, 'state.json');
  fs.writeFileSync(fake, FAKE_GH);
  fs.writeFileSync(stateFile, JSON.stringify({ comments: [] }));
  const run = (day: string, outcome: 'failure' | 'success', extra: Record<string, string> = {}) => {
    const r = spawnSync(
      'bash',
      ['-c', 'gh() { node "$FAKE_GH_JS" "$@"; }; export -f gh; bash "$WATCHDOG_SH"'],
      {
        cwd: dir,
        encoding: 'utf8',
        env: {
          ...process.env,
          FAKE_GH_JS: fake,
          FAKE_STATE: stateFile,
          WATCHDOG_SH: SCRIPT,
          WATCHDOG_TODAY: day,
          WATCHDOG_RETRY_SLEEP: '0',
          CHECK_NAME: 'Nightly random test order',
          WD_LABEL: 'watchdog/random-test-order',
          OUTCOME: outcome,
          SIGNATURE: outcome === 'failure' ? 'f32ddef007d1' : 'unclassified',
          DETAILS: 'Seed: -343413088',
          RUN_URL: `https://example/runs/${day}`,
          CADENCE: 'nights',
          SILENCE_LABEL: 'watchdog-silenced',
          MAX_COMMENTS: '3',
          REPO: 'owner/repo',
          ...extra,
        },
      }
    );
    if (r.status !== 0) throw new Error(`watchdog.sh failed on ${day}: ${r.stdout}\n${r.stderr}`);
    return r.stdout;
  };
  const state = (): State => JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  const field = (name: string) =>
    (state().issue!.body.match(new RegExp(`^- ${name}: *(.+)$`, 'm')) || [])[1];
  const setState = (st: State) => fs.writeFileSync(stateFile, JSON.stringify(st));
  return {
    run,
    state,
    setState,
    field,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

describe('scheduled-failure watchdog (watchdog.sh)', () => {
  test("issue #111's real sequence: each streak starts after a pass, a day with no run is named, every pass stays on record", () => {
    const h = harness();
    try {
      h.run('2026-11-27', 'failure');
      expect(h.state().issue!.title).toBe('Nightly random test order failing (since 2026-11-27)');

      h.run('2026-11-28', 'success');
      expect(h.state().issue!.state).toBe('CLOSED');
      expect(h.field('consecutive failures')).toBe('0');
      expect(h.field('last passed')).toBe('2026-11-28');

      h.run('2026-11-29', 'failure');
      expect(h.state().issue!.state).toBe('OPEN');
      expect(h.field('first failure')).toBe('2026-11-29'); // NOT 2026-11-27: 28 Nov passed
      expect(h.field('consecutive failures')).toBe('1');
      expect(h.state().comments.at(-1)!.body).toContain(
        'Failing again on 2026-11-29**, after passing on 2026-11-28'
      );

      h.run('2026-11-30', 'success');
      h.run('2026-12-01', 'failure');
      h.run('2026-12-03', 'failure'); // no scheduled run started on 2 Dec

      const issue = h.state().issue!;
      expect(issue.title).toBe(
        'Nightly random test order failing on 2 consecutive scheduled runs (since 2026-12-01) - no run started on 1 day(s)'
      );
      expect(h.field('first failure')).toBe('2026-12-01');
      expect(h.field('consecutive failures')).toBe('2');
      expect(h.field('days with no run')).toBe('2026-12-02');
      expect(h.field('last passed')).toBe('2026-11-30');
      expect(issue.title).not.toMatch(/nights/); // a count of runs, not of days

      // Both passes are still on record, unedited, in the thread.
      const passes = h.state().comments.filter((c) => c.body.includes('watchdog-success-comment'));
      expect(passes.map((c) => c.body.match(/passed on (\S+?)\./)?.[1])).toEqual([
        '2026-11-28',
        '2026-11-30',
      ]);
      expect(passes.every((c) => !c.edited)).toBe(true);
      expect(passes[1]!.body).toContain(
        'It had been failing since 2026-11-29 (1 consecutive scheduled runs)'
      );
      expect(h.state().comments.at(-1)!.body).toContain('No run started on: 2026-12-02.');
    } finally {
      h.cleanup();
    }
  });

  test('a long streak edits only ITS OWN newest failure comment once the cap is reached; earlier records survive', () => {
    const h = harness();
    try {
      h.run('2026-11-01', 'failure'); // opens; the body is the first record
      h.run('2026-11-02', 'success');
      for (const d of ['03', '04', '05', '06', '07', '08']) h.run(`2026-11-${d}`, 'failure');
      const comments = h.state().comments;
      const streak = comments.slice(comments.findIndex((c) => c.body.includes('success')) + 1);
      expect(streak).toHaveLength(3); // the cap, for THIS streak
      expect(streak.slice(0, 2).every((c) => !c.edited)).toBe(true);
      expect(streak[2]!.edited).toBeGreaterThan(0);
      expect(streak[2]!.body).toContain(
        'This streak has now failed **6** consecutive scheduled runs, since **2026-11-03**'
      );
      expect(comments[0]!.body).toContain('passed on 2026-11-02'); // the pass is untouched
      expect(comments[0]!.edited).toBeUndefined();
    } finally {
      h.cleanup();
    }
  });

  test('a HAND close is not a pass: the next failure reopens the same issue and continues the streak', () => {
    const h = harness();
    try {
      h.run('2026-11-10', 'failure');
      h.run('2026-11-11', 'failure');
      const s = h.state();
      s.issue!.state = 'CLOSED'; // someone closed it by hand; no run passed
      h.setState(s);
      expect(h.run('2026-11-12', 'failure')).toContain('closed while the failure persisted');
      expect(h.state().issue!.state).toBe('OPEN');
      expect(h.field('first failure')).toBe('2026-11-10');
      expect(h.field('consecutive failures')).toBe('3');
    } finally {
      h.cleanup();
    }
  });

  test('silenced for this signature: still counted, not reopened; a different signature reopens', () => {
    const h = harness();
    try {
      h.run('2026-11-14', 'failure');
      const s = h.state();
      s.issue!.state = 'CLOSED';
      s.issue!.labels.push('watchdog-silenced');
      h.setState(s);
      h.run('2026-11-15', 'failure');
      expect(h.state().issue!.state).toBe('CLOSED');
      expect(h.field('consecutive failures')).toBe('2');
      h.run('2026-11-16', 'failure', { SIGNATURE: 'another-cause' });
      expect(h.state().issue!.state).toBe('OPEN');
      expect(h.state().issue!.labels).not.toContain('watchdog-silenced');
    } finally {
      h.cleanup();
    }
  });

  test("an issue body written by the OLD version (#111's: count 4, since 2026-11-27): a pass records the streak as ended", () => {
    const h = harness();
    try {
      h.run('2026-11-27', 'failure');
      const s = h.state();
      s.issue!.body = [
        '**Nightly random test order has been failing since 2026-11-27.**',
        '',
        '- first failure: 2026-11-27',
        '- consecutive failures: 4',
        '- signature: f32ddef007d1',
        '- latest run: https://example/runs/old',
      ].join(String.fromCharCode(10));
      h.setState(s);
      h.run('2026-12-04', 'success');
      expect(h.field('consecutive failures')).toBe('0');
      expect(h.field('last passed')).toBe('2026-12-04');
      h.run('2026-12-05', 'failure');
      expect(h.field('first failure')).toBe('2026-12-05');
      expect(h.field('consecutive failures')).toBe('1');
    } finally {
      h.cleanup();
    }
  });

  test('a success with no open streak changes nothing', () => {
    const h = harness();
    try {
      expect(h.run('2026-11-20', 'success')).toContain('no watchdog issue exists');
      expect(h.state().issue).toBeUndefined();
    } finally {
      h.cleanup();
    }
  });
});
