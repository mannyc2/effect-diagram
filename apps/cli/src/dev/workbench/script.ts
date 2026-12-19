import { OVERLAYS } from "./scriptOverlays.ts"
import { PANELS } from "./scriptPanels.ts"

/**
 * The workbench page's script, inlined in the page (`./page.ts`): plain DOM, no library, nothing fetched but the
 * workbench's own API when served. It reads the report the page inlines (`<script type="application/json"
 * id="ed-data">`) and draws each section: the pass scrubber (boxes, routes, the moves as a vector field, the detours'
 * obstacle rays, and over them the R-tree's bounds, the diff from the pass before and the problems' pins:
 * `./scriptOverlays.ts`), the slice of a clicked box, the leaderboards, the critical path's waterfall, the flamegraph,
 * the A/B view, the swimlanes and the curves (`./scriptPanels.ts`) and, served over a bundle still being written, its
 * live tail.
 *
 * Text goes in as text (`textContent`, `createTextNode`, `setAttribute`), never as markup, and every handler is a
 * listener (`addEventListener`): nothing here needs `'unsafe-inline'` or `eval`, so the page's policy can allow this
 * script by its hash alone. The one SVG made elsewhere (the flamegraphs) is parsed as an SVG document and copied in
 * element by element through an allowlist (`safeSvg`): only the shapes, text and paint a drawing needs, nothing that
 * runs, animates or links outside it. The script holds no backtick, no `${` and no backslash, so it is written here as
 * it runs.
 */
export const SCRIPT = String.raw`(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  var XLINK = "http://www.w3.org/1999/xlink";
  var NL = String.fromCharCode(10);
  var BACKSLASH = String.fromCharCode(92);
  /* The most passes the page keeps: a live tail drops the oldest past it. */
  var KEPT_FRAMES = 1000;
  /* The most lines of the live tail shown. */
  var NOTES = 50;
  var data = JSON.parse(document.getElementById("ed-data").textContent);
  var $ = function (id) { return document.getElementById(id); };
  var make = function (svg, tag, attrs, kids) {
    var e = svg ? document.createElementNS(NS, tag) : document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (attrs[k] !== undefined && attrs[k] !== null) e.setAttribute(k, String(attrs[k]));
    });
    kids.forEach(function (k) {
      if (k === undefined || k === null) return;
      e.appendChild(typeof k === "object" ? k : document.createTextNode(String(k)));
    });
    return e;
  };
  var h = function (tag, attrs) { return make(false, tag, attrs, Array.prototype.slice.call(arguments, 2)); };
  var s = function (tag, attrs) { return make(true, tag, attrs, Array.prototype.slice.call(arguments, 2)); };
  var ms = function (n) { return Math.abs(n) < 10 ? n.toFixed(3) : n.toFixed(1); };
  var muted = function (text) { return h("p", { "class": "muted" }, text); };
  var table = function (head, rows, numeric) {
    var cls = function (i) { return numeric && numeric[i] ? { "class": "num" } : null; };
    return h("table", null,
      h.apply(null, ["thead", null, h.apply(null, ["tr", null].concat(head.map(function (x, i) { return h("th", cls(i), x); })))]),
      h.apply(null, ["tbody", null].concat(rows.map(function (r) {
        return h.apply(null, ["tr", null].concat(r.map(function (c, i) { return h("td", cls(i), c); })));
      }))));
  };
  var bar = function (fraction, text) {
    var fill = h("span", { "class": "fill" });
    fill.style.width = (Math.max(0, Math.min(1, fraction)) * 100).toFixed(1) + "%";
    return h("span", { "class": "bar" }, fill, h("span", { "class": "bar-text" }, text));
  };
  /* JSON read, or undefined: a reply or a line that is not JSON is passed over. */
  var parsed = function (text) {
    try { return JSON.parse(text); } catch (error) { return undefined; }
  };
  var objectOf = function (text) {
    var value = parsed(text);
    return value !== null && typeof value === "object" ? value : undefined;
  };
  /* A section the page has nothing for, hidden with its link. */
  var hide = function (id) {
    $(id).hidden = true;
    Array.prototype.forEach.call(document.querySelectorAll("nav a"), function (a) {
      if (a.getAttribute("href") === "#" + id) a.hidden = true;
    });
  };

  /* An SVG made elsewhere (the flamegraphs), copied into the page element by element: only the elements an SVG draws
     with, each with only the attributes that place and paint it. Nothing that runs, animates, embeds or links goes in;
     a url() or an href must name an element of the same SVG, and its ids are prefixed so that none can shadow the
     page's own. A style sheet goes in only when it can load nothing and each of its rules is scoped to .ed-flame. */
  var SVG_ELEMENTS = new Set(["svg", "g", "defs", "title", "desc", "style", "rect", "circle", "ellipse", "line",
    "polyline", "polygon", "path", "text", "tspan", "linearGradient", "radialGradient", "stop", "clipPath", "marker"]);
  var SVG_ATTRIBUTES = new Set(["id", "class", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "dx",
    "dy", "width", "height", "viewBox", "preserveAspectRatio", "d", "points", "transform", "fill", "fill-opacity",
    "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-dasharray", "stroke-linecap", "stroke-linejoin",
    "opacity", "font-family", "font-size", "font-weight", "text-anchor", "dominant-baseline", "offset", "stop-color",
    "stop-opacity", "gradientUnits", "gradientTransform", "clip-path", "clipPathUnits", "marker-start", "marker-mid",
    "marker-end", "markerWidth", "markerHeight", "refX", "refY", "orient", "role", "aria-label", "href"]);
  var SVG_FUNCTIONS = new Set(["rgb", "rgba", "hsl", "hsla", "translate", "scale", "rotate", "matrix", "skewX", "skewY"]);
  var LOCAL_URL = /^url[(]#([A-Za-z0-9_-]+)[)]$/;
  var LOCAL_HREF = /^#([A-Za-z0-9_-]+)$/;
  var LOCAL_ID = /^[A-Za-z0-9_-]+$/;
  var CALLS = /[A-Za-z0-9_-]*[(]/g;
  var SPACES = new RegExp("[" + String.fromCharCode(9, 10, 12, 13, 32) + "]+", "g");
  var SCOPED = /^[.]ed-flame(?![A-Za-z0-9_-])[A-Za-z0-9_ .:#>*-]*$/;
  var RULE = /^[^{}]*[{][^{}]*[}]/;
  var DEEPEST = 32;
  var svgs = 0;
  /* Whether every function a value calls is one that paints (a colour, a transform): url() is not among them. */
  var paints = function (text) {
    return (text.match(CALLS) || []).every(function (call) { return SVG_FUNCTIONS.has(call.slice(0, -1)); });
  };
  /* An attribute's value as the copy holds it, or undefined when it may not go in. */
  var svgValue = function (name, value, prefix) {
    var v = value.trim();
    if (v.indexOf(BACKSLASH) >= 0) return undefined;
    if (name === "id") return LOCAL_ID.test(v) ? prefix + v : undefined;
    var local = name === "href" ? LOCAL_HREF.exec(v) : LOCAL_URL.exec(v);
    if (local) return name === "href" ? "#" + prefix + local[1] : "url(#" + prefix + local[1] + ")";
    return name !== "href" && paints(v) ? v : undefined;
  };
  /* Whether a style sheet loads nothing, escapes nothing and styles nothing outside a flamegraph. */
  var styleSafe = function (css) {
    if (/[@<]|url|[/][*]/i.test(css) || css.indexOf(BACKSLASH) >= 0 || !paints(css)) return false;
    for (var rest = css.trim(); rest !== ""; ) {
      var rule = RULE.exec(rest);
      if (!rule) return false;
      var scoped = rule[0].slice(0, rule[0].indexOf("{")).split(",").every(function (selector) {
        return SCOPED.test(selector.replace(SPACES, " ").trim());
      });
      if (!scoped) return false;
      rest = rest.slice(rule[0].length).trim();
    }
    return true;
  };
  /* An element of the parsed SVG copied into the page with what it may hold, or null when it may not go in. */
  var copySvg = function (from, prefix, depth) {
    if (from.namespaceURI !== NS || !SVG_ELEMENTS.has(from.localName) || depth > DEEPEST) return null;
    var to = document.createElementNS(NS, from.localName);
    Array.prototype.forEach.call(from.attributes, function (a) {
      var name = a.namespaceURI === null ? a.localName : a.namespaceURI === XLINK && a.localName === "href" ? "href" : "";
      var value = SVG_ATTRIBUTES.has(name) ? svgValue(name, a.value, prefix) : undefined;
      if (value !== undefined) to.setAttribute(name, value);
    });
    Array.prototype.forEach.call(from.childNodes, function (k) {
      var kid = k.nodeType === 3 || k.nodeType === 4 ? document.createTextNode(k.data)
        : k.nodeType === 1 ? copySvg(k, prefix, depth + 1) : null;
      if (kid) to.appendChild(kid);
    });
    return from.localName === "style" && !styleSafe(to.textContent) ? null : to;
  };
  var safeSvg = function (text) {
    if (!text) return muted("No spans.");
    var doc = new DOMParser().parseFromString(text, "image/svg+xml");
    var root = doc.documentElement;
    var copy = root && root.localName === "svg" && doc.getElementsByTagName("parsererror").length === 0
      ? copySvg(root, "ed-svg" + (svgs += 1) + "-", 0) : null;
    return copy || muted("The flamegraph could not be read.");
  };

  document.title = data.title;
  $("title").textContent = data.title;
  $("summary").textContent = data.counts.spans + " spans, " + data.counts.entries + " entries" +
    (data.counts.dropped > 0 ? ", " + data.counts.dropped + " dropped" : "") + ". Source: " + data.source + ".";

  /* Anomalies. */
  $("anomalies-table").replaceChildren(data.anomalies.length === 0 ? muted("No anomalies.") : table(
    ["severity", "kind", "score", "message", "at"],
    data.anomalies.map(function (a) {
      return [h("span", { "class": "sev " + a.severity }, a.severity), a.kind, a.score.toFixed(2), a.message,
        [a.span, a.seq === undefined ? undefined : "#" + a.seq].filter(Boolean).join(" ")];
    }), [0, 0, 1, 0, 0]));

` + OVERLAYS + String.raw`
  /* The pass scrubber. Each pass holds the rays its span's detours cast since that span's pass before it: the routes
     a detour moved are the next pass's, so its rays are drawn over that pass and no other. */
  var frames = [];
  var last = new Map();
  var bounds = new Map();
  var waiting = new Map();
  var state = { at: 0, stage: "", selected: undefined, playing: undefined };
  var spanOf = function (x) { return x.span === undefined ? "" : x.span; };
  var grow = function (f) {
    var b = bounds.get(f.stage) || { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    var take = function (x, y) { b.x0 = Math.min(b.x0, x); b.y0 = Math.min(b.y0, y); b.x1 = Math.max(b.x1, x); b.y1 = Math.max(b.y1, y); };
    var points = function (p) { for (var i = 0; i + 1 < p.length; i += 2) take(p[i], p[i + 1]); };
    f.boxes.forEach(function (box) { take(box.x, box.y); take(box.x + box.w, box.y + box.h); });
    f.routes.forEach(function (r) { points(r.points); });
    f.rays.forEach(function (r) { points(r.rays); });
    bounds.set(f.stage, b);
  };
  /* A detour's rays, held for the next pass of its span. */
  var cast = function (r) {
    var held = waiting.get(spanOf(r)) || [];
    held.push(r);
    waiting.set(spanOf(r), held);
  };
  /* A pass taken in: given the rays held for it, its boxes kept to diff the next pass of its stage against. */
  var admit = function (f, diff) {
    f.diff = diff;
    f.rays = waiting.get(spanOf(f)) || [];
    waiting.delete(spanOf(f));
    last.set(spanOf(f) + "|" + f.stage, f.boxes);
    frames.push(f);
    grow(f);
  };
  /* The last scene as it was checked: the scrubber's last stage, until a pass comes live and it is the last no more. */
  var lint = data.lintStage;
  (function () {
    var r = 0;
    var diffs = new Map(data.geometryDiffs.passes.map(function (d) { return [d.to, d]; }));
    if (lint) {
      lint.rays = [];
      lint.diff = diffs.get(lint.seq);
      grow(lint);
    }
    data.frames.forEach(function (f) {
      for (; r < data.rays.length && data.rays[r].seq < f.seq; r++) cast(data.rays[r]);
      admit(f, diffs.get(f.seq));
    });
    /* Rays after the last pass the report holds wait for a pass to come, unless the report left passes out. */
    if (data.counts.frames === data.frames.length) for (; r < data.rays.length; r++) cast(data.rays[r]);
  })();
  var viewOf = function (stage) {
    var b = bounds.get(stage);
    if (!b || b.x0 === Infinity) return "0 0 100 100";
    var pad = Math.max(10, (b.x1 - b.x0) * 0.03);
    return [b.x0 - pad, b.y0 - pad, Math.max(1, b.x1 - b.x0) + 2 * pad, Math.max(1, b.y1 - b.y0) + 2 * pad].join(" ");
  };
  /* The size of a pin or an arrow's head over a stage, as the stage is drawn as large as fits. */
  var unitOf = function (stage) {
    var size = viewOf(stage).split(" ").map(Number);
    return Math.max(size[2] / 80, size[3] / 45);
  };
  var visible = function () {
    var list = state.stage === "" ? frames : frames.filter(function (f) { return f.stage === state.stage; });
    return lint && (state.stage === "" || state.stage === lint.stage) ? list.concat([lint]) : list;
  };
  var pairs = function (points) {
    var out = [];
    for (var i = 0; i + 1 < points.length; i += 2) out.push(points[i] + "," + points[i + 1]);
    return out.join(" ");
  };
  /* The stages of the passes kept: one chosen that none of them holds any more gives way to every stage, at the newest. */
  var renderStages = function () {
    var select = $("stage");
    var stages = Array.from(new Set(frames.map(function (f) { return f.stage; }))).sort().concat(lint ? [lint.stage] : []);
    if (state.stage !== "" && stages.indexOf(state.stage) < 0) {
      state.stage = "";
      state.at = frames.length - 1;
    }
    select.replaceChildren.apply(select, [h("option", { value: "" }, "every stage")].concat(
      stages.map(function (st) { return h("option", { value: st }, st); })));
    select.value = state.stage;
  };
  var stop = function () {
    clearInterval(state.playing);
    state.playing = undefined;
    $("play").textContent = "Play";
  };
  var boxOf = function (svg, b, m, problem) {
    svg.appendChild(pressed(s("rect", {
      x: b.x, y: b.y, width: Math.max(0.5, b.w), height: Math.max(0.5, b.h), "data-id": b.id,
      "class": "box" + (m ? " moved" : "") + (problem ? " problem " + problem : "") + (b.id === state.selected ? " selected" : "")
    }, s("title", null, b.id + (b.part ? " (" + b.part + ")" : "") + NL +
      [b.x, b.y, b.w, b.h].map(function (n) { return n.toFixed(1); }).join(", ") +
      (m ? NL + "moved " + m.dx.toFixed(1) + ", " + m.dy.toFixed(1) : ""))), "box:" + b.id, function () { choose(b.id); }));
    if ($("show-labels").checked) svg.appendChild(s("text", { x: b.x + 2, y: b.y + 10, "class": "label" }, b.id));
  };
  /* Each moved box's centre, from where it was to where it is: its corner moved by dx, dy and its size by dw, dh. */
  var vectorsOf = function (svg, f, moved) {
    f.boxes.forEach(function (b) {
      var m = moved.get(b.id);
      if (!m) return;
      var mx = m.dx + m.dw / 2;
      var my = m.dy + m.dh / 2;
      if (Math.hypot(mx, my) < 0.5) return;
      var cx = b.x + b.w / 2;
      var cy = b.y + b.h / 2;
      svg.appendChild(s("line", { x1: cx - mx, y1: cy - my, x2: cx, y2: cy, "class": "vector", "marker-end": "url(#arrow)" },
        s("title", null, b.id + " moved " + m.dx.toFixed(1) + ", " + m.dy.toFixed(1))));
    });
  };
  var raysOf = function (svg, f) {
    f.rays.forEach(function (r) {
      for (var i = 0; i + 3 < r.rays.length; i += 4) {
        svg.appendChild(s("line", { x1: r.rays[i], y1: r.rays[i + 1], x2: r.rays[i + 2], y2: r.rays[i + 3], "class": "ray" + (r.exhausted ? " exhausted" : "") },
          s("title", null, "detour " + r.edge + ": " + r.tries + " tries, " + r.obstacles + " obstacles" + (r.exhausted ? ", ran out" : ""))));
      }
    });
  };
  var frameInfo = function (f, list) {
    var extra = [];
    if ($("show-diff").checked) extra.push(f.diff
      ? diffInfo("From " + (f.diff.from === undefined ? "the pass before" : "entry #" + f.diff.from) + " to #" + f.seq, f.diff.diff)
      : muted("No diff is held for this pass: it is the first of its stage, or places no box the pass before it did."));
    if ($("show-rtree").checked) extra.push(boundsInfo(f));
    if (f === lint) return lintInfo(lint, choose).concat(extra);
    var largest = f.moved.slice().sort(function (a, b) { return Math.hypot(b.dx, b.dy) - Math.hypot(a.dx, a.dy); }).slice(0, 8);
    var info = [
      h("p", null, f.stage + " pass " + f.pass + ", entry #" + f.seq + (f.span ? " in span " + f.span : "") + ": " +
        (state.at + 1) + " of " + list.length +
        (data.counts.frames > data.frames.length ? " (the report holds the first " + data.frames.length + " of " + data.counts.frames + ")" : "")),
      h("p", null, f.boxes.length + " boxes, " + f.routes.length + " routes, " + f.moved.length + " moved" +
        (f.rays.length > 0 ? ", " + f.rays.length + " detours" : ""))
    ];
    if (largest.length > 0 && !$("show-diff").checked) info.push(table(["moved", "dx", "dy", "dw", "dh"], largest.map(function (m) {
      return [m.id, m.dx.toFixed(1), m.dy.toFixed(1), m.dw.toFixed(1), m.dh.toFixed(1)];
    }), [0, 1, 1, 1, 1]));
    return info.concat(extra);
  };
  /* The pass at the scrubber drawn; what held the keyboard's focus (a box, a pin, a problem's mark) holds it again. */
  var renderFrame = function () {
    var list = visible();
    var scene = $("scene");
    var active = document.activeElement;
    var focused = active && $("passes").contains(active) ? active.getAttribute("data-focus") : null;
    $("scrub").max = String(Math.max(0, list.length - 1));
    ["prev", "next", "play", "scrub"].forEach(function (id) { $(id).disabled = list.length === 0; });
    if (list.length === 0) {
      if (state.playing !== undefined) stop();
      scene.replaceChildren(muted("No passes recorded: observe with the pass category (ED_OBSERVE=pass,match,...)."));
      $("frame-info").replaceChildren();
      return;
    }
    state.at = Math.max(0, Math.min(state.at, list.length - 1));
    $("scrub").value = String(state.at);
    var f = list[state.at];
    var svg = s("svg", { viewBox: viewOf(f.stage), "class": "scene", role: "img", "aria-label": f.stage + " pass " + f.pass },
      s("defs", null, s("marker", { id: "arrow", viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: "auto-start-reverse" },
        s("path", { d: "M0,0 L10,5 L0,10 z", "class": "arrowhead" }))));
    var moved = new Map(f.moved.map(function (m) { return [m.id, m]; }));
    var marks = pinsOn(f);
    var unit = unitOf(f.stage);
    if ($("show-routes").checked) f.routes.forEach(function (r) {
      svg.appendChild(s("polyline", { points: pairs(r.points), "class": "route" }, s("title", null, r.id)));
    });
    f.boxes.forEach(function (b) {
      boxOf(svg, b, moved.get(b.id), f === lint && marks.has(b.id) ? marks.get(b.id).pins[0].severity : undefined);
    });
    if ($("show-rtree").checked) boundsOver(svg, f);
    if ($("show-diff").checked) { if (f.diff) diffOver(svg, f.diff.diff, unit); }
    else if ($("show-vectors").checked) vectorsOf(svg, f, moved);
    if ($("show-rays").checked) raysOf(svg, f);
    if ($("show-pins").checked) pinsOver(svg, marks, unit, state.selected, choose);
    scene.replaceChildren(svg);
    var host = $("frame-info");
    host.replaceChildren.apply(host, frameInfo(f, list));
    if (focused !== null) Array.prototype.some.call($("passes").querySelectorAll("[data-focus]"), function (e) {
      if (e.getAttribute("data-focus") !== focused) return false;
      e.focus({ preventScroll: true });
      return true;
    });
  };
  $("scrub").addEventListener("input", function (ev) { state.at = Number(ev.target.value); renderFrame(); });
  $("prev").addEventListener("click", function () { state.at = Math.max(0, state.at - 1); renderFrame(); });
  $("next").addEventListener("click", function () { state.at = state.at + 1; renderFrame(); });
  $("play").addEventListener("click", function () {
    if (state.playing !== undefined) { stop(); return; }
    $("play").textContent = "Pause";
    state.playing = setInterval(function () {
      var n = visible().length;
      if (n > 0) { state.at = (state.at + 1) % n; renderFrame(); }
    }, 400);
  });
  ["show-routes", "show-vectors", "show-rays", "show-labels", "show-rtree", "show-pins", "show-diff"].forEach(function (id) { $(id).addEventListener("change", renderFrame); });
  $("stage").addEventListener("change", function (ev) { state.stage = ev.target.value; state.at = 0; renderFrame(); });

  /* The slice of a clicked box: the report's, or asked of the API and kept until live entries make it stale. Only
     the box chosen last is answered: a reply for one chosen before it, an answer or an error, is not shown. */
  var slices = new Map(Object.keys(data.slices).map(function (k) { return [k, data.slices[k]]; }));
  var sliced = 0;
  /* The seed a slice ends in: what drew the model, and the command that draws it again where a law or a soak did. */
  var seedView = function (st) {
    var seed = String(st.detail.seed);
    var type = st.detail.type;
    var again = /^[0-9]+$/.test(seed) && (st.detail.law !== undefined || type !== undefined)
      ? "bun run soak --seeds 1 --from " + seed + (/^[A-Za-z0-9_-]+$/.test(type || "") ? " --types " + type : "") : undefined;
    return h("div", { "class": "seed" }, h("strong", null, "Seed " + seed), " is the root of this slice",
      st.detail.law === undefined ? null : ", drawn for the law " + st.detail.law, type === undefined ? null : ", type " + type, ".",
      again === undefined ? null : h("p", null, "To draw it again: ", h("code", null, again)));
  };
  var sliceView = function (sl) {
    if (!sl.found) return muted("No entry names " + sl.target + ".");
    var isSeed = function (st) { return st.kind === "seed"; };
    var seeds = sl.steps.filter(isSeed);
    var steps = sl.steps.filter(function (st) { return !isSeed(st); }).concat(seeds);
    return h("div", null,
      h.apply(null, ["div", null].concat(seeds.map(seedView))),
      h("p", null, sl.steps.length + " causes" + (sl.more > 0 ? " (" + sl.more + " more)" : "")),
      table(["depth", "kind", "label", "entry", "detail"], steps.map(function (st) {
        return [String(st.depth), isSeed(st) ? h("span", { "class": "kind-seed" }, st.kind) : st.kind, st.label, st.seq === undefined ? "" : "#" + st.seq,
          Object.keys(st.detail).map(function (k) { return k + "=" + st.detail[k]; }).join(" ")];
      }), [1, 0, 0, 1, 0]),
      h("details", { open: "" }, h("summary", null, "Mermaid"), h("pre", { "class": "mermaid" }, sl.mermaid)));
  };
  var answered = function (id, view) {
    if (state.selected === id) $("slice").replaceChildren(view);
  };
  var failed = function (id, text) { answered(id, h("p", { "class": "error" }, text)); };
  var ask = function (id) {
    var generation = sliced;
    answered(id, muted("Asking for the slice..."));
    var query = new URLSearchParams({ from: data.source, target: id, limit: "80" });
    fetch("api/slice?" + query.toString()).then(function (r) {
      return r.text().then(function (text) { return { ok: r.ok, status: r.status, body: objectOf(text) }; });
    }).then(function (got) {
      var body = got.body;
      if (!got.ok || !body || !Array.isArray(body.steps)) {
        failed(id, body && typeof body.detail === "string" ? body.detail
          : "The slice could not be answered (HTTP " + got.status + ").");
        return;
      }
      if (generation === sliced) slices.set(id, body);
      answered(id, sliceView(body));
    }, function (error) { failed(id, String(error)); });
  };
  var choose = function (id) {
    state.selected = id;
    renderFrame();
    $("slice-target").textContent = id;
    $("problems").replaceChildren(problemsOf(id));
    var known = slices.get(id);
    if (known) answered(id, sliceView(known));
    else if (data.served) ask(id);
    else {
      answered(id, muted("This report holds the slices of " + slices.size + " marks, not this one's: " +
        "effect-diagram dev slice --target " + id + " answers it."));
    }
  };

  /* The leaderboards. */
  var rules = data.stats.rules;
  $("rules").replaceChildren(rules.length === 0 ? muted("No rules recorded: observe with the match category.") : table(
    ["subsystem", "rule", "passes", "matched", "missed", "overridden", "applied", "lost", "unhonored", "ms"],
    rules.map(function (r) {
      return [r.subsystem, r.rule, r.passes, r.matched, r.missed, r.overridden, r.applied, r.lost, r.unhonored, ms(r.ns / 1e6)];
    }), [0, 0, 1, 1, 1, 1, 1, 1, 1, 1]));
  var caches = data.stats.caches;
  $("caches").replaceChildren(caches.length === 0 ? muted("No caches recorded: observe with the cache category.") : table(
    ["cache", "hit", "miss", "store", "evict", "invalidate", "clone", "hit rate"],
    caches.map(function (c) {
      return [c.cache, c.hit, c.miss, c.store, c.evict, c.invalidate, c.clone, bar(c.hitRate, (c.hitRate * 100).toFixed(1) + "%")];
    }), [0, 1, 1, 1, 1, 1, 1, 0]));

  /* The critical path's waterfall: room on the right for the longest time written after its bar, at most 7 px a
     character, and a span's own time drawn only when it has any. */
  var path = data.critical;
  if (path.steps.length === 0) $("critical-path").replaceChildren(muted("No spans."));
  else {
    var origin = Infinity;
    var end = -Infinity;
    var longest = 0;
    path.steps.forEach(function (st) {
      origin = Math.min(origin, st.start);
      end = Math.max(end, st.start + st.ms);
      longest = Math.max(longest, ms(st.ms).length);
    });
    var width = 960;
    var gutter = 300;
    var row = 20;
    var scale = (width - gutter - 12 - 7 * longest) / Math.max(end - origin, 1e-9);
    var x = function (t) { return gutter + (t - origin) * scale; };
    var fall = s("svg", { viewBox: "0 0 " + width + " " + (path.steps.length * row + 8), "class": "waterfall", role: "img", "aria-label": "critical path" });
    path.steps.forEach(function (st, i) {
      var y = i * row + 4;
      fall.appendChild(s("g", null,
        s("title", null, st.name + NL + ms(st.ms) + " ms, " + ms(st.self) + " ms its own" + NL + "starts at " + ms(st.start - origin) + " ms"),
        s("text", { x: gutter - 6, y: y + 12, "class": "wf-label", "text-anchor": "end" }, st.name.length > 44 ? st.name.slice(0, 43) + "..." : st.name),
        s("rect", { x: x(st.start), y: y, width: Math.max(1, st.ms * scale), height: row - 6, "class": "wf-total" }),
        st.self > 0 ? s("rect", { x: x(st.start), y: y, width: Math.max(1, st.self * scale), height: row - 6, "class": "wf-self" }) : null,
        s("text", { x: x(st.start + st.ms) + 4, y: y + 12, "class": "wf-ms" }, ms(st.ms))));
    });
    $("critical-path").replaceChildren(h("p", null, "The chain that ends last: " + ms(path.ms) + " ms over " + path.steps.length +
      " spans, each span's own time darker."), fall);
  }

  /* The flamegraph. */
  $("flamegraph").replaceChildren(safeSvg(data.flame));

  /* Two runs compared. */
  var diffView = function (text) {
    if (!text) return muted("The two reports are the same.");
    var pre = h("pre", { "class": "diff" });
    text.split(NL).forEach(function (line) {
      var c = line.indexOf("@@") === 0 ? "hunk" : line.charAt(0) === "+" ? "add" : line.charAt(0) === "-" ? "del" : null;
      pre.appendChild(h("span", c ? { "class": c } : null, line));
      pre.appendChild(document.createTextNode(NL));
    });
    return pre;
  };
  if (!data.ab) hide("ab");
  else {
    var ab = data.ab;
    $("ab-title").textContent = "A/B: " + data.run + " to " + ab.run;
    $("ab-view").replaceChildren(
      h("p", null, "A is " + data.source + ", B is " + ab.source + "."),
      ab.comparisons.length === 0 ? muted("No span name has samples in both runs.") : table(
        ["span", "n", "median A", "median B", "change", "p", "Cliff's delta", "interval", "verdict"],
        ab.comparisons.map(function (c) {
          return [c.name, c.a.n + " / " + c.b.n, ms(c.a.median), ms(c.b.median), (c.deltaPct > 0 ? "+" : "") + c.deltaPct.toFixed(1) + "%",
            c.test.p < 0.001 ? "<0.001" : c.test.p.toFixed(3), c.cliff.delta.toFixed(2) + " " + c.cliff.magnitude,
            "[" + ms(c.ci.lo) + ", " + ms(c.ci.hi) + "]",
            h("span", { "class": "verdict " + c.verdict }, c.verdict + (c.bimodal.a || c.bimodal.b ? " (bimodal)" : ""))];
        }), [0, 1, 1, 1, 1, 1, 0, 0, 0]),
      h("h3", null, "Geometry: A's last scene to B's"),
      data.geometryDiffs.against ? runDiff(data.geometryDiffs.against) : muted("One of the runs holds no pass: observe both with the pass category."),
      h("h3", null, "Differential flamegraph (red slower, blue faster)"),
      h("div", { "class": "flame" }, safeSvg(ab.flame)),
      h("h3", null, "The two reports, line by line"),
      diffView(ab.diff));
  }

  /* A bundle still being written, tailed from the byte the page was made at (the body's data-live-at, when the server
     gave one), so nothing written between the page and the connection is missed. What comes is drawn at most once a
     frame (requestAnimationFrame): the newest passes kept (KEPT_FRAMES), the newest lines shown (NOTES). */
  var liveAt = function () {
    var at = document.body.getAttribute("data-live-at");
    var n = at !== null && /^[0-9]+$/.test(at) ? Number(at) : NaN;
    return Number.isSafeInteger(n) ? String(n) : undefined;
  };
  var movesOf = function (before, boxes) {
    var was = new Map(before.map(function (b) { return [b.id, b]; }));
    var moved = [];
    boxes.forEach(function (b) {
      var w = was.get(b.id);
      if (!w) return;
      var d = { id: b.id, dx: b.x - w.x, dy: b.y - w.y, dw: b.w - w.w, dh: b.h - w.h };
      if (Math.abs(d.dx) > 0.01 || Math.abs(d.dy) > 0.01 || Math.abs(d.dw) > 0.01 || Math.abs(d.dh) > 0.01) moved.push(d);
    });
    return moved;
  };
  /* The oldest passes past KEPT_FRAMES dropped, and the boxes kept to diff against when no newer pass of theirs is. */
  var trim = function () {
    frames.splice(0, Math.max(0, frames.length - KEPT_FRAMES)).forEach(function (gone) {
      var key = spanOf(gone) + "|" + gone.stage;
      if (last.get(key) === gone.boxes) last.delete(key);
    });
  };
  var addFrame = function (entry) {
    var e = entry.event;
    lint = undefined;
    var before = last.get(spanOf(entry) + "|" + e.stage);
    var list = visible();
    var shown = list[state.at];
    var following = state.at >= list.length - 1;
    var moves = before ? movesOf(before, e.boxes) : [];
    admit({ seq: entry.seq, at: entry.at, span: entry.span, stage: e.stage, pass: e.pass, boxes: e.boxes,
      routes: e.routes || [], moved: moves }, before ? { diff: liveDiff(before, e.boxes, moves) } : undefined);
    trim();
    var now = visible();
    state.at = following ? now.length - 1 : Math.max(0, now.indexOf(shown));
  };
  var describe = function (e) {
    return Object.keys(e).filter(function (k) { return k !== "_tag" && typeof e[k] !== "object"; }).slice(0, 4)
      .map(function (k) { return k + "=" + e[k]; }).join(" ");
  };
  if (!data.served || !data.live || typeof EventSource === "undefined") hide("live");
  else {
    var tail = $("live-tail");
    var status = $("live-status");
    var seen = { spans: 0, entries: 0 };
    var pending = { notes: [], frames: false, drawing: false };
    var draw = function () {
      pending.drawing = false;
      pending.notes.forEach(function (text) { tail.insertBefore(h("li", null, text), tail.firstChild); });
      pending.notes = [];
      while (tail.childElementCount > NOTES) tail.lastElementChild.remove();
      $("live-counts").textContent = seen.spans + " spans and " + seen.entries + " entries since the page was made.";
      if (pending.frames) { pending.frames = false; renderStages(); renderFrame(); }
    };
    var later = function () {
      if (pending.drawing) return;
      pending.drawing = true;
      requestAnimationFrame(draw);
    };
    var note = function (text) {
      pending.notes.push(text);
      if (pending.notes.length > NOTES) pending.notes.shift();
      later();
    };
    var query = { from: data.source };
    var at = liveAt();
    if (at !== undefined) query.at = at;
    var live = new EventSource("api/live?" + new URLSearchParams(query).toString());
    live.addEventListener("open", function () { status.textContent = "live"; status.className = "on"; });
    live.addEventListener("error", function () { status.textContent = "reconnecting"; status.className = "off"; });
    live.addEventListener("header", function (ev) {
      var header = objectOf(ev.data);
      if (header) note("run " + header.run);
    });
    live.addEventListener("footer", function (ev) {
      var footer = objectOf(ev.data);
      if (footer) note(footer.dropped + " dropped");
    });
    live.addEventListener("span", function (ev) {
      var span = (objectOf(ev.data) || {}).span;
      if (!span || typeof span !== "object" || typeof span.ms !== "number") return;
      seen.spans += 1;
      note("span " + span.name + " " + ms(span.ms) + " ms" + (span.ok ? "" : " FAILED"));
    });
    live.addEventListener("breadcrumb", function (ev) {
      var began = (objectOf(ev.data) || {}).breadcrumb;
      if (began && typeof began === "object") note("began " + began.name);
    });
    live.addEventListener("entry", function (ev) {
      var entry = (objectOf(ev.data) || {}).entry;
      if (!entry || typeof entry !== "object" || !entry.event || typeof entry.event !== "object") return;
      seen.entries += 1;
      slices.clear();
      sliced += 1;
      note("#" + entry.seq + " " + entry.event._tag + " " + describe(entry.event));
      if (entry.event._tag === "PassSnapshot" && Array.isArray(entry.event.boxes)) {
        addFrame(entry);
        pending.frames = true;
      }
    });
  }

` + PANELS + String.raw`
  renderStages();
  renderFrame();
})();
`
