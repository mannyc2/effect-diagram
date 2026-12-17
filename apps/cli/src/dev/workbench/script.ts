/**
 * The workbench page's script, inlined in the page (`./page.ts`): plain DOM, no library, nothing fetched but the
 * workbench's own API when served. It reads the report the page inlines (`<script type="application/json"
 * id="ed-data">`) and draws each section: the pass scrubber (boxes, routes, the moves as a vector field, the detours'
 * obstacle rays), the slice of a clicked box, the leaderboards, the critical path's waterfall, the flamegraph, the
 * A/B view and, served over a bundle still being written, its live tail.
 *
 * Text goes in as text (`textContent`, `createTextNode`, `setAttribute`), never as markup: the one SVG made elsewhere
 * (the flamegraphs) is parsed as an SVG document and stripped of scripts, event handlers and outside references before
 * it is shown. The script holds no backtick, no `${` and no backslash, so it is written here as it runs.
 */
export const SCRIPT = String.raw`(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  var NL = String.fromCharCode(10);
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
  var ms = function (n) { return n < 10 ? n.toFixed(3) : n.toFixed(1); };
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

  /* An SVG made elsewhere, shown once it holds nothing that runs or reaches out. */
  var safeSvg = function (text) {
    if (!text) return muted("No spans.");
    var doc = new DOMParser().parseFromString(text, "image/svg+xml");
    var root = doc.documentElement;
    if (!root || root.nodeName.toLowerCase() !== "svg" || doc.getElementsByTagName("parsererror").length > 0) {
      return muted("The flamegraph could not be read.");
    }
    Array.prototype.slice.call(root.querySelectorAll("script, foreignObject, iframe, object, embed, use"))
      .forEach(function (bad) { bad.remove(); });
    [root].concat(Array.prototype.slice.call(root.querySelectorAll("*"))).forEach(function (el) {
      Array.prototype.slice.call(el.attributes).forEach(function (attr) {
        var name = attr.name.toLowerCase();
        var value = attr.value.trim().toLowerCase();
        var link = name === "href" || name === "xlink:href" || name === "src";
        if (name.indexOf("on") === 0 || (link && value.charAt(0) !== "#") || value.indexOf("url(") >= 0 && value.indexOf("url(#") < 0) {
          el.removeAttribute(attr.name);
        }
      });
    });
    return document.importNode(root, true);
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

  /* The pass scrubber. */
  var frames = data.frames.slice();
  var last = new Map();
  var bounds = new Map();
  var state = { at: 0, stage: "", selected: undefined, playing: undefined };
  var grow = function (f) {
    var b = bounds.get(f.stage) || { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    var take = function (x, y) { b.x0 = Math.min(b.x0, x); b.y0 = Math.min(b.y0, y); b.x1 = Math.max(b.x1, x); b.y1 = Math.max(b.y1, y); };
    f.boxes.forEach(function (box) { take(box.x, box.y); take(box.x + box.w, box.y + box.h); });
    f.routes.forEach(function (r) { for (var i = 0; i + 1 < r.points.length; i += 2) take(r.points[i], r.points[i + 1]); });
    bounds.set(f.stage, b);
  };
  frames.forEach(function (f) { last.set((f.span || "") + "|" + f.stage, f.boxes); grow(f); });
  var viewOf = function (stage) {
    var b = bounds.get(stage);
    if (!b || b.x0 === Infinity) return "0 0 100 100";
    var pad = Math.max(10, (b.x1 - b.x0) * 0.03);
    return [b.x0 - pad, b.y0 - pad, Math.max(1, b.x1 - b.x0) + 2 * pad, Math.max(1, b.y1 - b.y0) + 2 * pad].join(" ");
  };
  var visible = function () {
    return state.stage === "" ? frames : frames.filter(function (f) { return f.stage === state.stage; });
  };
  var raysOf = function (f) {
    return data.rays.filter(function (r) { return (r.span || "") === (f.span || ""); });
  };
  var pairs = function (points) {
    var out = [];
    for (var i = 0; i + 1 < points.length; i += 2) out.push(points[i] + "," + points[i + 1]);
    return out.join(" ");
  };
  var renderStages = function () {
    var select = $("stage");
    var stages = Array.from(new Set(frames.map(function (f) { return f.stage; }))).sort();
    select.replaceChildren.apply(select, [h("option", { value: "" }, "every stage")].concat(
      stages.map(function (st) { return h("option", { value: st }, st); })));
    select.value = stages.indexOf(state.stage) >= 0 ? state.stage : "";
  };
  var boxOf = function (svg, b, m) {
    var rect = s("rect", {
      x: b.x, y: b.y, width: Math.max(0.5, b.w), height: Math.max(0.5, b.h), tabindex: 0,
      "class": "box" + (m ? " moved" : "") + (b.id === state.selected ? " selected" : "")
    }, s("title", null, b.id + (b.part ? " (" + b.part + ")" : "") + NL +
      [b.x, b.y, b.w, b.h].map(function (n) { return n.toFixed(1); }).join(", ") +
      (m ? NL + "moved " + m.dx.toFixed(1) + ", " + m.dy.toFixed(1) : "")));
    rect.addEventListener("click", function () { choose(b.id); });
    rect.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); choose(b.id); }
    });
    svg.appendChild(rect);
    if ($("show-labels").checked) svg.appendChild(s("text", { x: b.x + 2, y: b.y + 10, "class": "label" }, b.id));
  };
  var renderFrame = function () {
    var list = visible();
    var range = $("scrub");
    range.max = String(Math.max(0, list.length - 1));
    if (list.length === 0) {
      $("scene").replaceChildren(muted("No passes recorded: observe with the pass category (ED_OBSERVE=pass,match,...)."));
      $("frame-info").replaceChildren();
      return;
    }
    state.at = Math.max(0, Math.min(state.at, list.length - 1));
    range.value = String(state.at);
    var f = list[state.at];
    var svg = s("svg", { viewBox: viewOf(f.stage), "class": "scene", role: "img", "aria-label": f.stage + " pass " + f.pass },
      s("defs", null, s("marker", { id: "arrow", viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: "auto-start-reverse" },
        s("path", { d: "M0,0 L10,5 L0,10 z", "class": "arrowhead" }))));
    var moved = new Map(f.moved.map(function (m) { return [m.id, m]; }));
    if ($("show-routes").checked) f.routes.forEach(function (r) {
      svg.appendChild(s("polyline", { points: pairs(r.points), "class": "route" }, s("title", null, r.id)));
    });
    f.boxes.forEach(function (b) { boxOf(svg, b, moved.get(b.id)); });
    if ($("show-vectors").checked) f.boxes.forEach(function (b) {
      var m = moved.get(b.id);
      if (!m || Math.hypot(m.dx, m.dy) < 0.5) return;
      var cx = b.x + b.w / 2;
      var cy = b.y + b.h / 2;
      svg.appendChild(s("line", { x1: cx - m.dx, y1: cy - m.dy, x2: cx, y2: cy, "class": "vector", "marker-end": "url(#arrow)" },
        s("title", null, b.id + " moved " + m.dx.toFixed(1) + ", " + m.dy.toFixed(1))));
    });
    if ($("show-rays").checked) raysOf(f).forEach(function (r) {
      for (var i = 0; i + 3 < r.rays.length; i += 4) {
        svg.appendChild(s("line", { x1: r.rays[i], y1: r.rays[i + 1], x2: r.rays[i + 2], y2: r.rays[i + 3], "class": "ray" + (r.exhausted ? " exhausted" : "") },
          s("title", null, "detour " + r.edge + ": " + r.tries + " tries, " + r.obstacles + " obstacles" + (r.exhausted ? ", ran out" : ""))));
      }
    });
    $("scene").replaceChildren(svg);
    var largest = f.moved.slice().sort(function (a, b) { return Math.hypot(b.dx, b.dy) - Math.hypot(a.dx, a.dy); }).slice(0, 8);
    var info = [
      h("p", null, f.stage + " pass " + f.pass + ", entry #" + f.seq + (f.span ? " in span " + f.span : "") + ": " +
        (state.at + 1) + " of " + list.length +
        (data.counts.frames > data.frames.length ? " (the report holds the first " + data.frames.length + " of " + data.counts.frames + ")" : "")),
      h("p", null, f.boxes.length + " boxes, " + f.routes.length + " routes, " + f.moved.length + " moved")
    ];
    if (largest.length > 0) info.push(table(["moved", "dx", "dy", "dw", "dh"], largest.map(function (m) {
      return [m.id, m.dx.toFixed(1), m.dy.toFixed(1), m.dw.toFixed(1), m.dh.toFixed(1)];
    }), [0, 1, 1, 1, 1]));
    var host = $("frame-info");
    host.replaceChildren.apply(host, info);
  };
  $("scrub").addEventListener("input", function (ev) { state.at = Number(ev.target.value); renderFrame(); });
  $("prev").addEventListener("click", function () { state.at = Math.max(0, state.at - 1); renderFrame(); });
  $("next").addEventListener("click", function () { state.at = state.at + 1; renderFrame(); });
  $("play").addEventListener("click", function () {
    if (state.playing !== undefined) { clearInterval(state.playing); state.playing = undefined; $("play").textContent = "Play"; return; }
    $("play").textContent = "Pause";
    state.playing = setInterval(function () {
      var n = visible().length;
      if (n > 0) { state.at = (state.at + 1) % n; renderFrame(); }
    }, 400);
  });
  ["show-routes", "show-vectors", "show-rays", "show-labels"].forEach(function (id) { $(id).addEventListener("change", renderFrame); });
  $("stage").addEventListener("change", function (ev) { state.stage = ev.target.value; state.at = 0; renderFrame(); });

  /* The slice of a clicked box. */
  var slices = new Map(Object.keys(data.slices).map(function (k) { return [k, data.slices[k]]; }));
  var sliceView = function (sl) {
    if (!sl.found) return muted("No entry names " + sl.target + ".");
    return h("div", null,
      h("p", null, sl.steps.length + " causes" + (sl.more > 0 ? " (" + sl.more + " more)" : "")),
      table(["depth", "kind", "label", "entry", "detail"], sl.steps.map(function (st) {
        return [String(st.depth), st.kind, st.label, st.seq === undefined ? "" : "#" + st.seq,
          Object.keys(st.detail).map(function (k) { return k + "=" + st.detail[k]; }).join(" ")];
      }), [1, 0, 0, 1, 0]),
      h("details", { open: "" }, h("summary", null, "Mermaid"), h("pre", { "class": "mermaid" }, sl.mermaid)));
  };
  var choose = function (id) {
    state.selected = id;
    renderFrame();
    $("slice-target").textContent = id;
    var host = $("slice");
    var known = slices.get(id);
    if (known) { host.replaceChildren(sliceView(known)); return; }
    if (!data.served) {
      host.replaceChildren(muted("This report holds the slices of " + slices.size + " marks, not this one's: " +
        "effect-diagram dev slice --target " + id + " answers it."));
      return;
    }
    host.replaceChildren(muted("Asking for the slice..."));
    var query = new URLSearchParams({ from: data.source, target: id, limit: "80" });
    fetch("api/slice?" + query.toString()).then(function (r) {
      return r.json().then(function (body) { return { ok: r.ok, body: body }; });
    }).then(function (got) {
      if (!got.ok) { host.replaceChildren(h("p", { "class": "error" }, got.body.detail || "The slice could not be answered.")); return; }
      slices.set(id, got.body);
      if (state.selected === id) host.replaceChildren(sliceView(got.body));
    }, function (error) { host.replaceChildren(h("p", { "class": "error" }, String(error))); });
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

  /* The critical path's waterfall. */
  var path = data.critical;
  if (path.steps.length === 0) $("critical-path").replaceChildren(muted("No spans."));
  else {
    var origin = Infinity;
    var end = -Infinity;
    path.steps.forEach(function (st) { origin = Math.min(origin, st.start); end = Math.max(end, st.start + st.ms); });
    var width = 960;
    var gutter = 300;
    var row = 20;
    var scale = (width - gutter - 60) / Math.max(end - origin, 1e-9);
    var x = function (t) { return gutter + (t - origin) * scale; };
    var fall = s("svg", { viewBox: "0 0 " + width + " " + (path.steps.length * row + 8), "class": "waterfall", role: "img", "aria-label": "critical path" });
    path.steps.forEach(function (st, i) {
      var y = i * row + 4;
      fall.appendChild(s("g", null,
        s("title", null, st.name + NL + ms(st.ms) + " ms, " + ms(st.self) + " ms its own" + NL + "starts at " + ms(st.start - origin) + " ms"),
        s("text", { x: gutter - 6, y: y + 12, "class": "wf-label", "text-anchor": "end" }, st.name.length > 44 ? st.name.slice(0, 43) + "..." : st.name),
        s("rect", { x: x(st.start), y: y, width: Math.max(1, st.ms * scale), height: row - 6, "class": "wf-total" }),
        s("rect", { x: x(st.start), y: y, width: Math.max(1, st.self * scale), height: row - 6, "class": "wf-self" }),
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
  if (!data.ab) $("ab").hidden = true;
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
      h("h3", null, "Differential flamegraph (red slower, blue faster)"),
      h("div", { "class": "flame" }, safeSvg(ab.flame)),
      h("h3", null, "The two reports, line by line"),
      diffView(ab.diff));
  }

  /* A bundle still being written, tailed. */
  var addFrame = function (entry) {
    var e = entry.event;
    var key = (entry.span || "") + "|" + e.stage;
    var before = last.get(key);
    last.set(key, e.boxes);
    var moved = [];
    if (before) {
      var was = new Map(before.map(function (b) { return [b.id, b]; }));
      e.boxes.forEach(function (b) {
        var w = was.get(b.id);
        if (!w) return;
        var d = { id: b.id, dx: b.x - w.x, dy: b.y - w.y, dw: b.w - w.w, dh: b.h - w.h };
        if (Math.abs(d.dx) > 0.01 || Math.abs(d.dy) > 0.01 || Math.abs(d.dw) > 0.01 || Math.abs(d.dh) > 0.01) moved.push(d);
      });
    }
    var following = state.at >= visible().length - 1;
    var frame = { seq: entry.seq, at: entry.at, span: entry.span, stage: e.stage, pass: e.pass, boxes: e.boxes, routes: e.routes || [], moved: moved };
    frames.push(frame);
    grow(frame);
    renderStages();
    if (following) state.at = visible().length - 1;
    renderFrame();
  };
  var describe = function (e) {
    return Object.keys(e).filter(function (k) { return k !== "_tag" && typeof e[k] !== "object"; }).slice(0, 4)
      .map(function (k) { return k + "=" + e[k]; }).join(" ");
  };
  if (!data.served || !data.live || typeof EventSource === "undefined") $("live").hidden = true;
  else {
    var tail = $("live-tail");
    var status = $("live-status");
    var seen = { spans: 0, entries: 0 };
    var note = function (text) {
      tail.insertBefore(h("li", null, text), tail.firstChild);
      while (tail.childElementCount > 50) tail.lastElementChild.remove();
      $("live-counts").textContent = seen.spans + " spans and " + seen.entries + " entries since the page loaded.";
    };
    var live = new EventSource("api/live?" + new URLSearchParams({ from: data.source }).toString());
    live.addEventListener("open", function () { status.textContent = "live"; status.className = "on"; });
    live.addEventListener("error", function () { status.textContent = "reconnecting"; status.className = "off"; });
    live.addEventListener("header", function (ev) { note("run " + JSON.parse(ev.data).run); });
    live.addEventListener("footer", function (ev) { note(JSON.parse(ev.data).dropped + " dropped"); });
    live.addEventListener("span", function (ev) {
      var span = JSON.parse(ev.data).span;
      seen.spans += 1;
      note("span " + span.name + " " + ms(span.ms) + " ms" + (span.ok ? "" : " FAILED"));
    });
    live.addEventListener("entry", function (ev) {
      var entry = JSON.parse(ev.data).entry;
      seen.entries += 1;
      note("#" + entry.seq + " " + entry.event._tag + " " + describe(entry.event));
      if (entry.event._tag === "PassSnapshot") addFrame(entry);
    });
  }

  renderStages();
  renderFrame();
})();
`
