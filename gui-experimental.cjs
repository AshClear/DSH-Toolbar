"use strict";
/*
 * DSH-Toolbar (dsh-toolbar) — OpenCode Desktop GUI plugin (GUI-only, hand-written CJS, no build step).
 *
 * Adds three pills above the composer, mirroring the dsh session-stats display:
 *   1. "2 轮 16 步 · 43 tok/s"  → popup: model time / tool time / avg TTFT / TPS
 *   2. "400K tok · 缓存命中 93%" → popup: cache hit / uncached input / cache read / output (dsh style)
 *   3. "4%" (context ring)       → popup: estimated system/tools vs conversation split (dsh style)
 *
 * All figures are computed reactively from the server's message store:
 *   - rounds = user messages, steps = assistant messages
 *   - TTFT   = avg(time.firstToken - time.created)
 *   - TPS    = Σ(output+reasoning) / Σ((time.streamed ?? time.completed) - time.firstToken)
 *   - model time = Σ(completed - created) minus merged tool-execution intervals
 *   - tool time  = Σ(tool.time.completed - tool.time.ran)
 *   - cache hit  = Σcache.read / Σ(input + cache.read + cache.write)
 *   - context %  = last assistant usage tokens / model limit.context
 */

const { Plugin, ComposerPill } = require("@opencode/plugin/gui");
const { lastAssistantWithUsage } = require("@opencode/client/solid");

/* ---------- small helpers ---------- */

// Timestamps are epoch ms; tolerate seconds just in case.
function ts(v) {
  if (typeof v !== "number" || !isFinite(v) || v <= 0) return undefined;
  return v < 1e11 ? v * 1000 : v;
}

// Accept both the flat 2.4.x message shape and the legacy { info, parts } shape.
function normMsg(m) {
  if (!m || typeof m !== "object") return undefined;
  if (m.info && typeof m.info === "object") {
    const out = Object.assign({}, m.info);
    out.content = m.parts || m.info.content || [];
    return out;
  }
  return m;
}

function msgType(m) {
  return m && (m.type || m.role);
}

function contentItems(m) {
  const c = m && (m.content || m.parts);
  return Array.isArray(c) ? c : [];
}

// Execution interval of a tool content item, if it finished.
function toolInterval(item) {
  if (!item || item.type !== "tool") return undefined;
  const t = item.time || {};
  const st = (item.state && item.state.time) || {};
  const start = ts(t.ran != null ? t.ran : t.start != null ? t.start : st.start);
  const end = ts(t.completed != null ? t.completed : t.end != null ? t.end : st.end);
  if (start == null || end == null || end <= start) return undefined;
  return [start, end];
}

// Total length of a set of intervals after merging overlaps (parallel tools).
function mergedLength(intervals) {
  if (!intervals.length) return 0;
  const sorted = intervals.slice().sort((a, b) => a[0] - b[0]);
  let total = 0;
  let curStart = sorted[0][0];
  let curEnd = sorted[0][1];
  for (let i = 1; i < sorted.length; i++) {
    const s = sorted[i][0];
    const e = sorted[i][1];
    if (s <= curEnd) {
      if (e > curEnd) curEnd = e;
    } else {
      total += curEnd - curStart;
      curStart = s;
      curEnd = e;
    }
  }
  total += curEnd - curStart;
  return total;
}

function tokenSums(tokens) {
  const t = tokens || {};
  const cache = t.cache || {};
  const input = num(t.input);
  const output = num(t.output);
  const reasoning = num(t.reasoning);
  const read = num(cache.read);
  const write = num(cache.write);
  return { input, output, reasoning, read, write, total: input + output + reasoning + read + write };
}

function num(v) {
  return typeof v === "number" && isFinite(v) && v > 0 ? v : 0;
}

// Rough token estimate for a string (only used for the context breakdown, shown with "~").
// CJK chars ~1 token each, other chars ~4 per token.
function estTokens(str) {
  if (typeof str !== "string" || str.length === 0) return 0;
  const cjk = (str.match(/[\u2E80-\uFFFF]/g) || []).length;
  return cjk + (str.length - cjk) / 4;
}

// Text of a content item that counts toward the conversation (text/reasoning/tool output).
function itemText(item) {
  if (!item) return "";
  if (item.type === "text" || item.type === "reasoning") return typeof item.text === "string" ? item.text : "";
  if (item.type === "tool") {
    const st = item.state || {};
    const o = st.output != null ? st.output : st.result != null ? st.result : st.text;
    return typeof o === "string" ? o : "";
  }
  return "";
}

// Flatten whatever shape data.location.model.list returns into model entries.
function modelItems(list) {
  if (!list) return [];
  if (Array.isArray(list)) return list.filter((x) => x && typeof x === "object");
  if (typeof list !== "object") return [];
  const out = [];
  for (const v of Object.values(list)) {
    if (Array.isArray(v)) {
      for (const x of v) if (x && typeof x === "object") out.push(x);
    } else if (v && typeof v === "object") {
      if (v.id != null && (v.limit || v.providerID != null)) out.push(v);
      else for (const x of Object.values(v)) if (x && typeof x === "object" && x.id != null) out.push(x);
    }
  }
  return out;
}

function modelProvider(m) {
  return m.providerID || (m.provider && m.provider.id) || m.provider;
}

function findModel(list, ref) {
  if (!ref || ref.id == null) return undefined;
  const items = modelItems(list);
  let fallback;
  for (const m of items) {
    if (m.id !== ref.id) continue;
    const p = modelProvider(m);
    if (ref.providerID == null || p == null || p === ref.providerID) return m;
    if (!fallback) fallback = m;
  }
  return fallback;
}

/* ---------- stats ---------- */

function computeStats(session) {
  const data = session.server.data;
  const raw = data.session.message.list(session.id) || [];

  let rounds = 0;
  let steps = 0;
  let modelMs = 0;
  let toolMs = 0;
  let ttftSum = 0;
  let ttftN = 0;
  let genSum = 0;
  let streamMs = 0;
  let msgTokensEst = 0;
  const tok = { input: 0, output: 0, reasoning: 0, read: 0, write: 0, total: 0 };

  for (const rawMsg of raw) {
    const m = normMsg(rawMsg);
    if (!m) continue;
    const type = msgType(m);
    if (type === "user") {
      rounds++;
      msgTokensEst += estTokens(m.text);
      continue;
    }
    if (type !== "assistant") continue;
    steps++;

    const time = m.time || {};
    const created = ts(time.created);
    const completed = ts(time.completed);
    const first = ts(time.firstToken);
    const streamed = ts(time.streamed);

    const intervals = [];
    for (const item of contentItems(m)) {
      msgTokensEst += estTokens(itemText(item));
      const iv = toolInterval(item);
      if (!iv) continue;
      toolMs += iv[1] - iv[0];
      if (created != null && completed != null) {
        const s = Math.max(iv[0], created);
        const e = Math.min(iv[1], completed);
        if (e > s) intervals.push([s, e]);
      }
    }

    if (created != null && completed != null && completed > created) {
      modelMs += Math.max(0, completed - created - mergedLength(intervals));
    }
    if (created != null && first != null && first >= created) {
      ttftSum += first - created;
      ttftN++;
    }

    const sums = tokenSums(m.tokens);
    tok.input += sums.input;
    tok.output += sums.output;
    tok.reasoning += sums.reasoning;
    tok.read += sums.read;
    tok.write += sums.write;
    tok.total += sums.total;

    const gen = sums.output + sums.reasoning;
    const streamEnd = streamed != null ? streamed : completed;
    if (first != null && streamEnd != null && streamEnd > first && gen > 0) {
      genSum += gen;
      streamMs += streamEnd - first;
    }
  }

  const ttftAvg = ttftN > 0 ? ttftSum / ttftN : undefined;
  const tps = streamMs > 0 ? genSum / (streamMs / 1000) : undefined;
  const cacheDen = tok.input + tok.read + tok.write;
  const cacheHit = cacheDen > 0 ? tok.read / cacheDen : undefined;

  // Context usage: same source the app's context ring uses.
  let contextUsed;
  let contextLimit;
  let modelName;
  try {
    const info = data.session.get(session.id);
    const step = normMsg(lastAssistantWithUsage(raw, info && info.revert ? info.revert.messageID : undefined));
    if (step) {
      const sums = tokenSums(step.tokens);
      if (sums.total > 0) contextUsed = sums.total;
      const ref = step.model || {};
      modelName = ref.id;
      const model = findModel(session.location ? data.location.model.list(session.location) : undefined, ref);
      const limit = model && model.limit ? num(model.limit.context) : 0;
      if (limit > 0) contextLimit = limit;
    }
  } catch (e) {
    // Context figures are best-effort; the other pills still work.
  }

  let cost;
  try {
    const c = data.session.cost(session.id);
    if (typeof c === "number" && isFinite(c)) cost = c;
  } catch (e) {}

  return { rounds, steps, modelMs, toolMs, ttftAvg, tps, tok, cacheHit, contextUsed, contextLimit, modelName, cost, msgTokensEst };
}

/* ---------- plugin ---------- */

/* Progress rings: one icon per 2% step, so the pill's ring matches the real usage. */
function ringIcon(arc) {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none">' +
    '<circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-opacity="0.25" stroke-width="1.5"/>' +
    '<circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" pathLength="100" stroke-dasharray="' +
    arc +
    ' 100" transform="rotate(-90 8 8)"/>' +
    '</svg>'
  );
}

const ringIcons = {};
for (let p = 0; p <= 100; p += 2) ringIcons["ring" + p] = ringIcon(p);

// Gauge needle tilt: 0deg points straight up, negative leans left, positive leans right.
function gaugeIcon(deg) {
  const a = (deg * Math.PI) / 180;
  const x = (8 + 5.4 * Math.sin(a)).toFixed(2);
  const y = (12 - 5.4 * Math.cos(a)).toFixed(2);
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12a6.5 6.5 0 1 1 12 0"/><path d="M8 12L' +
    x +
    " " +
    y +
    '"/></svg>'
  );
}

// Output speed tiers: below 30 tok/s, 30-79, and 80+.
function speedTier(tps) {
  if (tps == null || !isFinite(tps)) return "gaugeMid";
  if (tps < 30) return "gaugeLow";
  if (tps < 80) return "gaugeMid";
  return "gaugeHigh";
}


const definition = Plugin.define({
  icons: {
    gauge: gaugeIcon(0),
    gaugeLow: gaugeIcon(-45),
    gaugeMid: gaugeIcon(0),
    gaugeHigh: gaugeIcon(45),
    database:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="8" cy="3.5" rx="5.5" ry="2"/><path d="M2.5 3.5v9c0 1.1 2.46 2 5.5 2s5.5-.9 5.5-2v-9"/><path d="M2.5 8c0 1.1 2.46 2 5.5 2s5.5-.9 5.5-2"/></svg>',
    ...ringIcons,
    squareGray:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect x="3" y="3" width="10" height="10" rx="2.5" fill="#9ca3af"/></svg>',
    squareBlue:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect x="3" y="3" width="10" height="10" rx="2.5" fill="#60a5fa"/></svg>',
  },
  i18n: {
    en: {
      title: "Session stats",
      rounds: "rounds",
      steps: "steps",
      cacheHit: "cache hit",
      "row.model": "Model time",
      "row.tool": "Tool time",
      "row.ttft": "Avg first token (TTFT)",
      "row.tps": "Output speed (TPS)",
      "token.title": "Token usage",
      "row.cacheHit": "Cache hit",
      "row.uncached": "Uncached input",
      "row.output": "Output",
      "row.cacheRead": "Cache read",
      "context.used": "Context used",
      "row.messages": "Conversation",
      "row.systemTools": "System & tools",
      "row.used": "Context used",
      "row.limit": "Model limit",
      "row.modelName": "Model",
      "context.title": "Context usage",
      "unit.h": "h",
      "unit.m": "m",
      "unit.s": "s",
    },
    zh: {
      title: "会话统计",
      rounds: "轮",
      steps: "步",
      cacheHit: "缓存命中",
      "row.model": "模型用时",
      "row.tool": "工具调用用时",
      "row.ttft": "首 token 平均（TTFT）",
      "row.tps": "输出速度（TPS）",
      "token.title": "Token 用量",
      "row.cacheHit": "缓存命中",
      "row.uncached": "未缓存输入",
      "row.output": "输出",
      "row.cacheRead": "缓存读取",
      "context.used": "上下文已用",
      "row.messages": "对话消息",
      "row.systemTools": "系统与工具",
      "row.used": "已用上下文",
      "row.limit": "模型上限",
      "row.modelName": "模型",
      "context.title": "上下文占用",
      "unit.h": "时",
      "unit.m": "分",
      "unit.s": "秒",
    },
  },
  setup(ctx) {
    const t = (key) => ctx.t(key);

    function fmtDur(ms) {
      if (ms == null || !isFinite(ms) || ms < 0) return "—";
      const s = ms / 1000;
      if (s < 60) {
        const v = s < 10 ? Math.round(s * 10) / 10 : Math.round(s);
        return v + t("unit.s");
      }
      const m = Math.floor(s / 60);
      const rs = Math.round(s % 60);
      if (m < 60) return m + t("unit.m") + rs + t("unit.s");
      const h = Math.floor(m / 60);
      return h + t("unit.h") + (m % 60) + t("unit.m");
    }

    function fmtTokens(n) {
      if (n == null || !isFinite(n)) return "—";
      if (n >= 1e6) {
        const v = Math.round((n / 1e6) * 10) / 10;
        return (v % 1 === 0 ? v.toFixed(0) : v.toFixed(1)) + "M";
      }
      if (n >= 1000) return Math.round(n / 1000) + "K";
      return String(Math.round(n));
    }

    function fmtSec(ms) {
      if (ms == null || !isFinite(ms)) return "—";
      return (Math.round(ms / 100) / 10) + t("unit.s");
    }

    function fmtTps(tps) {
      return tps == null || !isFinite(tps) ? "—" : Math.round(tps) + " tok/s";
    }

    function fmtPct(x) {
      return x == null || !isFinite(x) ? "—" : Math.round(x * 100) + "%";
    }

    // Full number with thousands separators, e.g. "399,600 tok" (dsh popup style).
    function fmtComma(n) {
      return n == null || !isFinite(n) ? "—" : Math.round(n).toLocaleString("en-US") + " tok";
    }

    // Abbreviated with one decimal for K, e.g. "36.9K" / "1M" (dsh context style).
    function fmtFine(n) {
      if (n == null || !isFinite(n)) return "—";
      if (n >= 1e6) {
        const v = Math.round(n / 1e5) / 10;
        return (v % 1 === 0 ? v.toFixed(0) : v.toFixed(1)) + "M";
      }
      if (n >= 1000) return (Math.round(n / 100) / 10).toFixed(1) + "K";
      return String(Math.round(n));
    }

    // Pill 1: rounds/steps/TPS, popup with the four timing figures.
    ctx.add(ComposerPill, {
      id: "stats",
      order: 10,
      show(input) {
        const s = computeStats(input.session);
        if (s.steps === 0) return undefined;
        let label = s.rounds + " " + t("rounds") + " " + s.steps + " " + t("steps");
        if (s.tps != null) label += " · " + fmtTps(s.tps);
        return {
          icon: ctx.icons[speedTier(s.tps)],
          label,
          title: t("title"),
          rows: [
            { id: "model", label: t("row.model"), detail: fmtDur(s.modelMs) },
            { id: "tool", label: t("row.tool"), detail: fmtDur(s.toolMs) },
            { id: "ttft", label: t("row.ttft"), detail: fmtSec(s.ttftAvg) },
            { id: "tps", label: t("row.tps"), detail: fmtTps(s.tps) },
          ],
        };
      },
    });

    // Pill 2: total tokens + cache hit rate, popup with the breakdown.
    ctx.add(ComposerPill, {
      id: "tokens",
      order: 11,
      show(input) {
        const s = computeStats(input.session);
        if (s.steps === 0 || s.tok.total === 0) return undefined;
        const parts = [fmtTokens(s.tok.total) + " tok"];
        if (s.cacheHit != null) parts.push(t("cacheHit") + " " + fmtPct(s.cacheHit));
        return {
          icon: ctx.icons.database,
          label: parts.join(" · "),
          title: t("token.title") + " · " + fmtComma(s.tok.total),
          rows: [
            { id: "cacheHit", label: t("row.cacheHit"), detail: fmtPct(s.cacheHit) },
            { id: "uncached", label: t("row.uncached"), detail: fmtComma(s.tok.input + s.tok.write) },
            { id: "cacheRead", label: t("row.cacheRead"), detail: fmtComma(s.tok.read) },
            { id: "output", label: t("row.output"), detail: fmtComma(s.tok.output + s.tok.reasoning) },
          ],
        };
      },
    });

    // Pill 3: context window usage percent.
    ctx.add(ComposerPill, {
      id: "context",
      order: 12,
      show(input) {
        const s = computeStats(input.session);
        if (s.contextUsed == null || s.contextLimit == null) return undefined;
        const pct = Math.min(100, Math.round((s.contextUsed / s.contextLimit) * 100));
        const title = t("context.used") + " " + pct + "% · ~" + fmtFine(s.contextUsed) + " / " + fmtTokens(s.contextLimit);
        // Estimated split (shown with "~", like dsh): conversation text vs the rest (system & tools).
        const msgEst = Math.min(s.msgTokensEst || 0, s.contextUsed);
        const rows =
          msgEst > 0
            ? [
                {
                  id: "systemTools",
                  label: t("row.systemTools"),
                  icon: ctx.icons.squareGray,
                  detail: "~" + fmtFine(Math.max(0, s.contextUsed - msgEst)),
                },
                { id: "messages", label: t("row.messages"), icon: ctx.icons.squareBlue, detail: "~" + fmtFine(msgEst) },
              ]
            : [
                { id: "used", label: t("row.used"), detail: fmtTokens(s.contextUsed) + " tok" },
                { id: "limit", label: t("row.limit"), detail: fmtTokens(s.contextLimit) + " tok" },
                { id: "model", label: t("row.modelName"), detail: s.modelName || "—" },
              ];
        return {
          icon: ctx.icons["ring" + Math.min(100, Math.round(pct / 2) * 2)],
          label: pct + "%",
          tone: pct >= 90 ? "danger" : pct >= 70 ? "warning" : undefined,
          title,
          rows,
        };
      },
    });
  },
});

module.exports = definition;
module.exports.default = definition;
