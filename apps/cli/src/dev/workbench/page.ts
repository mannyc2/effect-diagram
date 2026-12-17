/**
 * The workbench's page: one HTML file with its style, its script (`./script.ts`) and its data inline, and nothing it
 * loads from elsewhere. Served at `/` by `dev viz`, and written by `dev viz --html <file>` as a report to keep or
 * attach (a reproducer holds one too: `repro`).
 *
 * Everything that comes from a run is escaped where it goes: the report is JSON in a `<script type="application/json">`
 * with `<`, `>`, `&` and the line separators written as `\u` escapes, so no string in it can end the element; the title
 * is escaped as HTML; and the script puts every value into the page as text. A Content-Security-Policy allows the
 * inline script and style and nothing from outside (`connect-src 'self'` for the API when served).
 */
import * as Effect from "effect/Effect"
import { pipe } from "effect/Function"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Report from "./report.ts"
import { SCRIPT } from "./script.ts"

/** The ids of the page's sections, in order: what a test or a link (`#passes`) finds them by. */
export const SECTIONS = ["anomalies", "passes", "stats", "critical", "flame", "ab", "live"] as const

/** Text as HTML holds it in an element or an attribute. */
export const escapeHtml = (text: string): string =>
  pipe(
    text,
    String.replaceAll("&", "&amp;"),
    String.replaceAll("<", "&lt;"),
    String.replaceAll(">", "&gt;"),
    String.replaceAll("\"", "&quot;"),
    String.replaceAll("'", "&#39;")
  )

/** JSON as a `<script>` element holds it: every character that could end the element or the line escaped. */
export const escapeJson = (json: string): string =>
  pipe(
    json,
    String.replaceAll("<", "\\u003c"),
    String.replaceAll(">", "\\u003e"),
    String.replaceAll("&", "\\u0026"),
    String.replaceAll("\u2028", "\\u2028"),
    String.replaceAll("\u2029", "\\u2029")
  )

const STYLE = `
:root { color-scheme: light dark; --fg: #1d1f23; --bg: #fbfbfc; --muted: #6b7079; --line: #d9dce1; --panel: #f1f3f5;
  --box: #3b82f6; --moved: #f59e0b; --sel: #db2777; --route: #64748b; --ray: #10b981; --bad: #dc2626; --good: #2563eb; }
@media (prefers-color-scheme: dark) { :root { --fg: #e6e8eb; --bg: #15171a; --muted: #9aa1ab; --line: #30343a;
  --panel: #1d2025; --route: #94a3b8; } }
* { box-sizing: border-box; }
body { margin: 0; font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--fg); background: var(--bg); }
header { padding: 16px 24px 8px; border-bottom: 1px solid var(--line); }
header h1 { margin: 0; font-size: 20px; }
header p { margin: 4px 0 0; color: var(--muted); }
nav { padding: 8px 24px; display: flex; gap: 16px; flex-wrap: wrap; border-bottom: 1px solid var(--line); }
nav a { color: inherit; }
main { padding: 0 24px 48px; }
section { margin-top: 24px; }
h2 { font-size: 17px; margin: 0 0 8px; }
h3 { font-size: 14px; margin: 16px 0 6px; }
.muted { color: var(--muted); }
.error { color: var(--bad); }
table { border-collapse: collapse; font-variant-numeric: tabular-nums; margin: 4px 0; }
th, td { padding: 3px 8px; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
th { font-weight: 600; background: var(--panel); position: sticky; top: 0; }
td.num, th.num { text-align: right; }
.controls { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 8px; }
.controls input[type=range] { width: min(480px, 60vw); }
.split { display: grid; grid-template-columns: minmax(0, 3fr) minmax(280px, 2fr); gap: 16px; }
@media (max-width: 900px) { .split { grid-template-columns: 1fr; } }
.scene-host { border: 1px solid var(--line); background: var(--panel); min-height: 320px; }
svg.scene { width: 100%; height: 62vh; display: block; }
.box { fill: color-mix(in srgb, var(--box) 18%, transparent); stroke: var(--box); stroke-width: 1; vector-effect: non-scaling-stroke; cursor: pointer; }
.box.moved { stroke: var(--moved); fill: color-mix(in srgb, var(--moved) 18%, transparent); }
.box.selected { stroke: var(--sel); stroke-width: 2.5; }
.box:focus { outline: none; stroke: var(--sel); }
.route { fill: none; stroke: var(--route); stroke-width: 1.2; vector-effect: non-scaling-stroke; }
.vector { stroke: var(--moved); stroke-width: 1.5; vector-effect: non-scaling-stroke; }
.arrowhead { fill: var(--moved); }
.ray { stroke: var(--ray); stroke-width: 1; stroke-dasharray: 4 3; vector-effect: non-scaling-stroke; }
.ray.exhausted { stroke: var(--bad); }
.label { font-size: 9px; fill: var(--fg); pointer-events: none; }
pre { background: var(--panel); padding: 8px; overflow: auto; max-height: 420px; font-size: 12px; }
.diff .add { color: #16a34a; } .diff .del { color: var(--bad); } .diff .hunk { color: var(--muted); }
.bar { display: inline-block; position: relative; width: 120px; height: 16px; background: var(--panel); }
.bar .fill { position: absolute; inset: 0 auto 0 0; background: color-mix(in srgb, var(--good) 45%, transparent); }
.bar .bar-text { position: relative; padding-left: 4px; font-size: 12px; }
.sev.error, .verdict.slower { color: var(--bad); font-weight: 600; }
.sev.warning { color: var(--moved); font-weight: 600; }
.verdict.faster { color: var(--good); font-weight: 600; }
svg.waterfall { width: 100%; max-width: 960px; display: block; }
.wf-total { fill: color-mix(in srgb, var(--box) 30%, transparent); }
.wf-self { fill: var(--box); }
.wf-label, .wf-ms { font-size: 11px; fill: var(--fg); }
.flame { overflow-x: auto; }
.flame svg { max-width: 100%; height: auto; }
#live-status.on { color: #16a34a; } #live-status.off { color: var(--muted); }
#live-tail { font: 12px ui-monospace, monospace; max-height: 260px; overflow: auto; }
`

const BODY = `
<nav aria-label="sections">
  <a href="#anomalies">Anomalies</a><a href="#passes">Passes</a><a href="#stats">Match stats</a>
  <a href="#critical">Critical path</a><a href="#flame">Flamegraph</a><a href="#ab">A/B</a><a href="#live">Live</a>
</nav>
<main>
<noscript><p>This report draws itself with its inline script.</p></noscript>
<section id="anomalies"><h2>Anomalies</h2><div id="anomalies-table"></div></section>
<section id="passes"><h2>Passes</h2>
  <div class="controls">
    <button id="prev" type="button">Prev</button>
    <input id="scrub" type="range" min="0" max="0" value="0" aria-label="pass">
    <button id="next" type="button">Next</button>
    <button id="play" type="button">Play</button>
    <select id="stage" aria-label="stage"></select>
    <label><input id="show-routes" type="checkbox" checked> routes</label>
    <label><input id="show-vectors" type="checkbox" checked> moves (dx, dy)</label>
    <label><input id="show-rays" type="checkbox" checked> obstacle rays</label>
    <label><input id="show-labels" type="checkbox"> labels</label>
  </div>
  <div class="split">
    <div id="scene" class="scene-host"></div>
    <aside>
      <div id="frame-info"></div>
      <h3>Slice of <span id="slice-target">a mark</span></h3>
      <div id="slice"><p class="muted">Click a box to see why it is where it is.</p></div>
    </aside>
  </div>
</section>
<section id="stats"><h2>Match stats</h2><h3>Rules</h3><div id="rules"></div><h3>Caches</h3><div id="caches"></div></section>
<section id="critical"><h2>Critical path</h2><div id="critical-path"></div></section>
<section id="flame"><h2>Flamegraph</h2><div id="flamegraph" class="flame"></div></section>
<section id="ab"><h2 id="ab-title">A/B</h2><div id="ab-view"></div></section>
<section id="live"><h2>Live <span id="live-status" class="off">connecting</span></h2><p id="live-counts"></p>
  <ul id="live-tail"></ul></section>
</main>
`

/** The policy the page runs under: its own inline script and style, and nothing from anywhere else. */
const policy = (served: boolean): string =>
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; " +
  `connect-src ${served ? "'self'" : "'none'"}; base-uri 'none'; form-action 'none'`

const encodeReport = Schema.encodeEffect(Schema.fromJsonString(Report.Report))

/** The page of a report, as one HTML file. */
export const render = Effect.fn("effect-diagram/dev/workbench/render")(function*(report: Report.Report) {
  const json = yield* Effect.orDie(encodeReport(report))
  const title = escapeHtml(report.title)
  return "<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n" +
    "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n" +
    `<meta http-equiv="Content-Security-Policy" content="${policy(report.served)}">\n` +
    `<meta name="generator" content="effect-diagram dev viz">\n<title>${title}</title>\n<style>${STYLE}</style>\n` +
    `</head>\n<body>\n<header><h1 id="title">${title}</h1><p id="summary"></p></header>\n${BODY}\n` +
    `<script type="application/json" id="ed-data">${escapeJson(json)}</script>\n<script>\n${SCRIPT}</script>\n` +
    "</body>\n</html>\n"
})
