/**
 * The page's panels that stand alone: the swimlanes (a lane for each part of the library and fiber, its spans, the ones
 * still open, the flows between them) and the convergence curves. A part of the one script (`./script.ts`), put in it
 * after the scrubber and run in its scope; it keeps the script's rules, as `./scriptOverlays.ts` does.
 */
export const PANELS = String.raw`
  /* The swimlanes. A press on a span says what it is, beneath. */
  var lanes = data.swimlanes;
  var laneOf = function (lane) { return lane.subsystem + " " + lane.fiber; };
  var spanInfo = function (at) {
    var span = lanes.lanes[at.lane].spans[at.span];
    var same = function (a) { return a.lane === at.lane && a.span === at.span; };
    var name = function (a) { return lanes.lanes[a.lane].spans[a.span].name + " (" + laneOf(lanes.lanes[a.lane]) + ")"; };
    var flows = lanes.flows.filter(function (f) { return same(f.from) || same(f.to); });
    return h("div", null,
      h("p", null, span.name + " in " + laneOf(lanes.lanes[at.lane]) + (span.open ? ": began at " + ms(span.startMs) + " ms and never ended"
        : ": " + ms(span.startMs) + " ms to " + ms(span.endMs) + " ms, " + ms(span.endMs - span.startMs) + " ms" + (span.ok ? "" : ", FAILED"))),
      muted("span " + span.id + (span.parent === undefined ? "" : ", parent " + span.parent) + ", trace " + span.trace),
      flows.length === 0 ? null : table(["flow", "from", "to"], flows.map(function (f) { return [f.label, name(f.from), name(f.to)]; })));
  };
  var renderLanes = function () {
    var part = $("lane-part").value;
    var width = 960;
    var gutter = 150;
    var row = 14;
    var scale = (width - gutter - 12) / Math.max(lanes.ms, 1e-9);
    var x = function (t) { return gutter + t * scale; };
    var tops = new Map();
    var y = 22;
    lanes.lanes.forEach(function (lane, l) {
      if (part !== "" && lane.subsystem !== part) return;
      tops.set(l, y);
      y += lane.rows * row + 6;
    });
    var svg = s("svg", { viewBox: "0 0 " + width + " " + y, "class": "lanes", role: "img", "aria-label": "spans by part and fiber" });
    [0, 0.25, 0.5, 0.75, 1].forEach(function (q) {
      svg.appendChild(s("line", { x1: x(q * lanes.ms), y1: 16, x2: x(q * lanes.ms), y2: y, "class": "tick" }));
      svg.appendChild(s("text", { x: x(q * lanes.ms), y: 11, "class": "lane-label", "text-anchor": q === 0 ? "start" : q === 1 ? "end" : "middle" }, ms(q * lanes.ms) + " ms"));
    });
    tops.forEach(function (top, l) {
      var lane = lanes.lanes[l];
      svg.appendChild(s("rect", { x: 0, y: top - 2, width: width, height: lane.rows * row + 3, "class": "lane" }));
      svg.appendChild(s("text", { x: 4, y: top + 10, "class": "lane-label" }, laneOf(lane).slice(0, 24), s("title", null, laneOf(lane))));
      lane.spans.forEach(function (span, i) {
        var left = x(span.startMs);
        var wide = Math.max(1, (span.endMs - span.startMs) * scale);
        var at = top + span.row * row;
        var fits = Math.floor((wide - 6) / 6);
        svg.appendChild(pressed(s("g", { "class": "lane-span" + (span.open ? " open" : "") + (span.ok ? "" : " failed"), "data-span": span.id },
          s("title", null, span.name + NL + (span.open ? "began at " + ms(span.startMs) + " ms and never ended" : ms(span.endMs - span.startMs) + " ms from " + ms(span.startMs) + " ms" + (span.ok ? "" : ", failed"))),
          s("rect", { x: left, y: at, width: wide, height: row - 3 }),
          span.open ? s("circle", { cx: left, cy: at + (row - 3) / 2, r: 4 }) : null,
          fits > 3 ? s("text", { x: left + (span.open ? 7 : 3), y: at + 9 }, span.name.split("/").slice(1).join("/").slice(0, fits) || span.name.slice(0, fits)) : null),
          "span:" + l + ":" + i, function () { $("lane-detail").replaceChildren(spanInfo({ lane: l, span: i })); }));
      });
    });
    if ($("show-flows").checked) lanes.flows.forEach(function (f) {
      if (!tops.has(f.from.lane) || !tops.has(f.to.lane)) return;
      var from = lanes.lanes[f.from.lane].spans[f.from.span];
      var to = lanes.lanes[f.to.lane].spans[f.to.span];
      var x1 = x(Math.max(from.startMs, Math.min(from.endMs, to.startMs)));
      var y1 = tops.get(f.from.lane) + from.row * row + 5;
      var x2 = x(to.startMs);
      var y2 = tops.get(f.to.lane) + to.row * row + 5;
      svg.appendChild(s("g", { "class": "flow" + (f.label === "fork" ? " fork" : ""), "data-flow": f.label },
        s("title", null, f.label + ": " + from.name + " to " + to.name),
        s("path", { d: "M" + x1 + "," + y1 + " C" + (x1 + 14) + "," + y1 + " " + (x2 - 14) + "," + y2 + " " + x2 + "," + y2 }),
        s("circle", { cx: x2, cy: y2, r: 2 })));
    });
    $("swimlanes").replaceChildren(svg);
  };
  if (lanes.lanes.length === 0) {
    $("lane-controls").hidden = true;
    $("swimlanes").replaceChildren(muted("No spans."));
  } else {
    var parts = Array.from(new Set(lanes.lanes.map(function (lane) { return lane.subsystem; })));
    $("lane-part").replaceChildren.apply($("lane-part"), [h("option", { value: "" }, "every part")].concat(
      parts.map(function (p) { return h("option", { value: p }, p); })));
    var kinds = new Map();
    lanes.flows.forEach(function (f) { kinds.set(f.label, (kinds.get(f.label) || 0) + 1); });
    var hung = lanes.lanes.reduce(function (n, lane) { return n + lane.spans.filter(function (span) { return span.open; }).length; }, 0);
    $("lane-summary").textContent = lanes.lanes.length + " lanes over " + ms(lanes.ms) + " ms" +
      (hung > 0 ? ", " + hung + " spans began and never ended" : "") + (lanes.more > 0 ? ", " + lanes.more + " spans left out" : "") +
      (kinds.size > 0 ? ". Flows: " + Array.from(kinds).map(function (k) { return k[0] + " " + k[1]; }).join(", ") : "") + ".";
    $("lane-part").addEventListener("change", renderLanes);
    $("show-flows").addEventListener("change", renderLanes);
    renderLanes();
  }

  /* The convergence curves: each with its axes, its least and greatest at their heights, and its last value. */
  var figure = function (n) { return Number.isInteger(n) ? String(n) : Math.abs(n) >= 1e6 ? n.toExponential(2) : ms(n); };
  var DOTS = 80;
  var curveView = function (c) {
    var width = 320;
    var height = 130;
    var left = 56;
    var base = height - 18;
    var last = c.points[c.points.length - 1];
    var x = function (p) { return left + p.step / Math.max(1, last.step) * (width - left - 10); };
    var y = function (v) { return c.max === c.min ? (base + 12) / 2 : base - (v - c.min) / (c.max - c.min) * (base - 12); };
    var dots = c.points.length <= DOTS ? c.points : c.points.filter(function (p) { return p === last || p.value === c.min || p.value === c.max; }).slice(0, DOTS);
    var words = "min " + figure(c.min) + ", max " + figure(c.max) + ", final " + figure(c.final) + " " + c.unit + " over " + c.n + " points";
    var svg = s("svg", { viewBox: "0 0 " + width + " " + height, "class": "curve", role: "img", "aria-label": c.name + ": " + words },
      s("line", { x1: left, y1: 8, x2: left, y2: base, "class": "axis" }),
      s("line", { x1: left, y1: base, x2: width - 6, y2: base, "class": "axis" }),
      s("text", { x: left - 4, y: y(c.max) + 4, "text-anchor": "end" }, figure(c.max)),
      c.max === c.min ? null : s("text", { x: left - 4, y: y(c.min) + 4, "text-anchor": "end" }, figure(c.min)),
      s("text", { x: left, y: height - 5 }, "0"),
      s("text", { x: width - 8, y: height - 5, "text-anchor": "end" }, "step " + last.step),
      s("polyline", { points: c.points.map(function (p) { return x(p).toFixed(1) + "," + y(p.value).toFixed(1); }).join(" ") }));
    dots.forEach(function (p) {
      svg.appendChild(s("circle", { cx: x(p).toFixed(1), cy: y(p.value).toFixed(1), r: p === last ? 3 : 2 },
        s("title", null, "step " + p.step + ": " + figure(p.value) + " " + c.unit + (p.label ? NL + p.label : ""))));
    });
    return h("figure", null, h("figcaption", null, h("strong", null, c.name), c.span === undefined ? null : h("span", { "class": "muted" }, " span " + c.span)),
      svg, h("p", { "class": "muted" }, words));
  };
  var curves = data.convergence;
  $("curves").replaceChildren.apply($("curves"), curves.series.length === 0
    ? [muted("No series of two points or more: observe with the solver, kernel, pass or interactive category.")]
    : curves.series.map(curveView).concat(curves.more > 0 ? [muted(curves.more + " shorter series left out.")] : []));
`
