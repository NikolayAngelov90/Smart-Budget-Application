// =============================================================================
// no-original-amount-arithmetic (currencies, Niki 2026-12-17; spec 7.6).
// BLOCKING, landed at 0.
//
// `amount` is what the person typed, in whatever currency they typed it. Adding or
// comparing such amounts treats dollars as euro, which is what most screens did. What
// may be added up is an amount STORED in one currency: base_amount, household_amount,
// goal_amount, and the totals made of them. SQL has the same rule in
// scripts/ci/migration-original-amounts.mjs: no TypeScript type reaches SQL.
//
// In product code it reports a property called `amount`, or a variable taken out of one
// by destructuring in the same function's parameters, when it is
//
//   - an operand of + or -, or on the right of += or -=, however deep in that operand
//     (sum + t.amount, sum + Number(t.amount ?? 0), total + t.amount * rate), or
//   - picked out of a list for somebody else to add up: rows.map((t) => t.amount).
//
// An exception carries, on the same line or the line above,
//
//     // original-amount-ok: <a reason a reviewer can check against the code>
//
// Not reported: a minus in front of ONE amount (-t.amount, shown in its own currency),
// and an amount inside a function nested in the operand.
//
// OUTSIDE ITS REACH, so its 0 is not full coverage:
//   - an amount put in a variable of another name first (const x = t.amount; sum + x);
//   - amounts multiplied, divided or compared: `t.amount > limit` in two currencies is
//     as wrong as a sum, and looks like every valid check of a form.
//
// Loaded by scripts/ci/lint.mjs like no-silent-catch, and self-tested there in every
// product directory.
// =============================================================================
'use strict';

const MIN_REASON = 15;
const FUNCTIONS = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration']);

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'Never add up `amount`: it may be in different currencies.' },
    schema: [],
    messages: {
      original:
        'Arithmetic on an original `amount`, which may be in another currency. Use base_amount, household_amount or goal_amount, or add "// original-amount-ok: <reason a reviewer can check>".',
      noReason:
        '"original-amount-ok" needs a reason a reviewer can check against the code (at least ' +
        MIN_REASON +
        ' characters).',
    },
  },

  create(context) {
    const source = context.getSourceCode();
    /** Names destructured from a parameter: ({ amount }) and ({ amount: paid }). */
    const taken = [];

    const unwrap = (node) => {
      let n = node;
      while (n && /^(ChainExpression|TSNonNullExpression|TSAsExpression)$/.test(n.type)) n = n.expression;
      return n;
    };
    const isAmount = (node) => {
      const n = unwrap(node);
      if (!n) return false;
      if (n.type === 'Identifier') return taken.some((names) => names.has(n.name));
      if (n.type !== 'MemberExpression') return false;
      return n.computed ? n.property.value === 'amount' : n.property.name === 'amount';
    };

    /** Does this operand read an amount, outside any nested function? */
    function reads(node) {
      if (!node || typeof node.type !== 'string' || FUNCTIONS.has(node.type)) return false;
      if (isAmount(node)) return true;
      return Object.keys(node).some((key) => {
        if (key === 'parent') return false;
        const child = node[key];
        return Array.isArray(child) ? child.some(reads) : !!child && typeof child.type === 'string' && reads(child);
      });
    }

    function report(node) {
      const line = node.loc.start.line;
      const mark = source
        .getAllComments()
        .filter((c) => c.loc.end.line === line || c.loc.end.line === line - 1 || c.loc.start.line === node.loc.end.line)
        .map((c) => /original-amount-ok\b:?([\s\S]*)/.exec(c.value))
        .find(Boolean);
      if (!mark) return context.report({ node, messageId: 'original' });
      if (mark[1].replace(/\s+/g, ' ').trim().length < MIN_REASON) context.report({ node, messageId: 'noReason' });
    }

    const adds = (node) => /^[-+]=?$/.test(node.operator);
    /** Is this part of a longer sum that is reported already? */
    const inReported = (node) => {
      const p = node.parent;
      return p && p.type === 'BinaryExpression' && adds(p) && (reads(p.left) || reads(p.right));
    };

    const enter = (node) => {
      const names = new Set();
      for (const param of node.params) {
        const pattern = param.type === 'AssignmentPattern' ? param.left : param;
        if (pattern.type !== 'ObjectPattern') continue;
        for (const p of pattern.properties) {
          if (p.type !== 'Property' || (p.key.name ?? p.key.value) !== 'amount') continue;
          const value = p.value.type === 'AssignmentPattern' ? p.value.left : p.value;
          if (value.type === 'Identifier') names.add(value.name);
        }
      }
      taken.push(names);
    };
    const leave = () => taken.pop();

    return {
      FunctionDeclaration: enter,
      FunctionExpression: enter,
      ArrowFunctionExpression: enter,
      'FunctionDeclaration:exit': leave,
      'FunctionExpression:exit': leave,
      'ArrowFunctionExpression:exit'(node) {
        const call = node.parent;
        const picks =
          call.type === 'CallExpression' &&
          call.arguments[0] === node &&
          call.callee.type === 'MemberExpression' &&
          /^(map|flatMap)$/.test(call.callee.property.name) &&
          isAmount(node.body);
        leave();
        if (picks) report(node);
      },
      BinaryExpression(node) {
        if (adds(node) && (reads(node.left) || reads(node.right)) && !inReported(node)) report(node);
      },
      AssignmentExpression(node) {
        if (adds(node) && reads(node.right)) report(node);
      },
    };
  },
};
