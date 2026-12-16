// =============================================================================
// no-silent-catch (silent-catch story, Niki 2026-12-16). BLOCKING, landed at 0.
//
// A catch must do something a person or a reviewer can see. Every `catch`
// clause, and every `.catch(callback)`, in product code must do at least one of:
//
//   - rethrow                    (a `throw` in the catch itself)
//   - return the error           (a return - or an arrow's expression body -
//                                 that names the caught value, or is an error
//                                 response / an { ok: false } / a 4xx-5xx status)
//   - tell the person            (toast, setError / set*Error, setFailed,
//                                 reject, onError, errorText, fail)
//   - log it                     (logger.error|warn|info|debug, console.error|warn)
//
// or carry, inside the catch, a comment
//
//     // swallow-ok: <a reason a reviewer can check against the code>
//
// A swallow-ok with no reason, or a token one ("intentional", "ignore", "ok"),
// fails too. These are the definitions of the census Niki accepted
// (_bmad-output/implementation-artifacts/spec-silent-catches.md), so the gate
// and the census count the same thing.
//
// OUTSIDE ITS REACH, so its 0 is not full coverage:
//   - Code inside a STRING, such as the inline <script> in src/app/layout.tsx
//     (dangerouslySetInnerHTML). No syntax tree sees it. That script's catches
//     are handled by hand and guarded by
//     src/app/__tests__/layout-inline-script-catches.test.ts.
//   - Tests, test-utils and __mocks__ (a test may swallow on purpose).
//   - Whether a logged failure is the RIGHT thing to do: the rule only proves
//     that the failure is not silent.
//
// Loaded by scripts/ci/lint.mjs through ESLint's `rulePaths`, which also
// self-tests it in every product directory. It is not in .eslintrc.json, so
// `next build` and editors do not run it; `npm run lint` (CI) does.
// =============================================================================
'use strict';

const LOGS = /^(logger\.(error|warn|info|debug)|console\.(error|warn))$/;
const SIGNALS = /(^|\.)(set[A-Z]\w*Error|setError|toast|setFailed|reject|onError|captureException|errorText|fail)$/;
const ERRORISH = /status:\s*[45]\d\d|\berror\b|Error\(|'failed'|"failed"|'error'|ok:\s*false|Response\.json\([^)]*\b(error|status)/i;
const TOKEN_REASONS = /^(intentional(ly)?|ignored?|ok|okay|expected|n\/?a|none|todo|fine|safe|nothing)\.?$/i;
const MIN_REASON = 15;

const FUNCTION_TYPES = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration']);

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'A catch must rethrow, return the error, tell the person, log, or say swallow-ok: <reason>.' },
    schema: [],
    messages: {
      silent:
        'Silent catch: it neither rethrows, returns the error, tells the person, nor logs. Do one of those (logger.warn(tag, "[CODE] context", error)), or add "// swallow-ok: <reason a reviewer can check>" inside it.',
      noReason:
        'Silent catch: "swallow-ok" needs a reason a reviewer can check against the code (at least ' +
        MIN_REASON +
        ' characters, not just "intentional").',
    },
  },

  create(context) {
    const source = context.getSourceCode();
    const text = (node) => source.getText(node);

    /** 'ok' | 'no-reason' | null for the comments inside `node`. */
    function swallowOk(node) {
      const marks = source
        .getCommentsInside(node)
        .map((c) => /swallow-ok\b:?([\s\S]*)/.exec(c.value))
        .filter(Boolean);
      if (marks.length === 0) return null;
      const reason = marks[0][1].replace(/\s+/g, ' ').trim();
      return reason.length >= MIN_REASON && !TOKEN_REASONS.test(reason) ? 'ok' : 'no-reason';
    }

    function returnsError(expr, param) {
      if (!expr) return false;
      const t = text(expr);
      return (param && new RegExp(`\\b${param}\\b`).test(t)) || ERRORISH.test(t);
    }

    /** Does the catch body (not nested functions) handle the error? */
    function handles(body, param) {
      let found = false;
      const visit = (node, depth) => {
        if (found || !node || typeof node.type !== 'string') return;
        if (depth > 0 && FUNCTION_TYPES.has(node.type)) return; // not this catch's code
        if (node.type === 'ThrowStatement') found = true;
        else if (node.type === 'ReturnStatement' && returnsError(node.argument, param)) found = true;
        else if (node.type === 'CallExpression') {
          const callee = text(node.callee);
          if (LOGS.test(callee) || SIGNALS.test(callee)) found = true;
        }
        for (const key of Object.keys(node)) {
          if (key === 'parent') continue;
          const child = node[key];
          if (Array.isArray(child)) child.forEach((c) => visit(c, depth + 1));
          else if (child && typeof child.type === 'string') visit(child, depth + 1);
        }
      };
      visit(body, 0);
      return found;
    }

    function check(body, paramNode, reportNode) {
      const ok = swallowOk(body);
      if (ok === 'ok') return;
      if (ok === 'no-reason') return context.report({ node: reportNode, messageId: 'noReason' });
      const param = paramNode && paramNode.type === 'Identifier' ? paramNode.name : null;
      // An arrow's expression body is the value handed back to the promise chain.
      const isExpression = body.type !== 'BlockStatement';
      if (handles(body, param) || (isExpression && returnsError(body, param))) return;
      context.report({ node: reportNode, messageId: 'silent' });
    }

    return {
      CatchClause(node) {
        check(node.body, node.param, node);
      },
      CallExpression(node) {
        const callee = node.callee;
        if (callee.type !== 'MemberExpression' || callee.computed) return;
        if (callee.property.type !== 'Identifier' || callee.property.name !== 'catch') return;
        const fn = node.arguments[0];
        if (!fn || (fn.type !== 'ArrowFunctionExpression' && fn.type !== 'FunctionExpression')) return;
        check(fn.body, fn.params[0], node);
      },
    };
  },
};
