/*
 * 公式字段：只支持数字、字段标识、+ - * / 和括号，例如 "quantity * unit_price"。
 * 手写递归下降解析，不用 eval，避免执行任意代码。浏览器（App.Formula）和 scaffold.js（require）共用。
 */
(function (root) {
  const TOKEN_RE = /\s*(?:(\d+(?:\.\d+)?)|([a-z][a-z0-9_]{0,39})|([-+*/()]))/y;

  function tokenize(src) {
    const s = String(src || '');
    const out = [];
    TOKEN_RE.lastIndex = 0;
    let pos = 0;
    while (pos < s.length) {
      if (/^\s*$/.test(s.slice(pos))) break;
      TOKEN_RE.lastIndex = pos;
      const m = TOKEN_RE.exec(s);
      if (!m) throw new Error(`公式「${s}」第 ${pos + 1} 个字符附近不合法，只能用数字、字段标识、+ - * / 和括号`);
      if (m[1] !== undefined) out.push({ t: 'num', v: Number(m[1]) });
      else if (m[2] !== undefined) out.push({ t: 'id', v: m[2] });
      else out.push({ t: 'op', v: m[3] });
      pos = TOKEN_RE.lastIndex;
    }
    if (!out.length) throw new Error('公式不能为空');
    return out;
  }

  /** 解析成语法树：{num} | {id} | {neg, a} | {op, a, b} */
  function parse(src) {
    const tokens = tokenize(src);
    let i = 0;
    const peek = () => tokens[i];
    const take = (v) => (peek() && peek().t === 'op' && peek().v === v ? (i++, true) : false);

    function expr() {
      let node = term();
      for (;;) {
        if (take('+')) node = { op: '+', a: node, b: term() };
        else if (take('-')) node = { op: '-', a: node, b: term() };
        else return node;
      }
    }
    function term() {
      let node = unary();
      for (;;) {
        if (take('*')) node = { op: '*', a: node, b: unary() };
        else if (take('/')) node = { op: '/', a: node, b: unary() };
        else return node;
      }
    }
    function unary() {
      if (take('-')) return { neg: true, a: unary() };
      if (take('+')) return unary();
      return primary();
    }
    function primary() {
      const tk = tokens[i++];
      if (!tk) throw new Error(`公式「${src}」不完整`);
      if (tk.t === 'num') return { num: tk.v };
      if (tk.t === 'id') return { id: tk.v };
      if (tk.v === '(') {
        const node = expr();
        if (!take(')')) throw new Error(`公式「${src}」缺少右括号`);
        return node;
      }
      throw new Error(`公式「${src}」中「${tk.v}」位置不对`);
    }

    const tree = expr();
    if (i < tokens.length) throw new Error(`公式「${src}」中「${tokens[i].v}」位置不对`);
    return tree;
  }

  /** 公式里引用到的字段标识 */
  function fieldsOf(src) {
    const out = new Set();
    (function walk(n) {
      if (!n) return;
      if (n.id) out.add(n.id);
      walk(n.a);
      walk(n.b);
    })(parse(src));
    return [...out];
  }

  /** 计算结果，空值按 0 处理；除零或非数字返回 null；结果保留两位小数，避免 0.1+0.2 这类误差 */
  function evaluate(src, vars) {
    const tree = typeof src === 'string' ? parse(src) : src;
    const num = (v) => {
      const n = Number(v);
      return v === '' || v === null || v === undefined || !Number.isFinite(n) ? 0 : n;
    };
    function ev(n) {
      if (n.num !== undefined) return n.num;
      if (n.id) return num(vars ? vars[n.id] : 0);
      if (n.neg) return -ev(n.a);
      const a = ev(n.a);
      const b = ev(n.b);
      if (n.op === '+') return a + b;
      if (n.op === '-') return a - b;
      if (n.op === '*') return a * b;
      return b === 0 ? NaN : a / b;
    }
    const r = ev(tree);
    return Number.isFinite(r) ? round2(r) : null;
  }

  function round2(n) {
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }

  const Formula = { parse, fieldsOf, evaluate, round2 };
  if (typeof module === 'object' && module.exports) module.exports = Formula;
  if (root) {
    root.App = root.App || {};
    root.App.Formula = Formula;
  }
})(typeof window !== 'undefined' ? window : null);
