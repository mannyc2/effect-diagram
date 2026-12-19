/**
 * What the page's script (`./script.ts`) draws over a pass: the bounds of its boxes' R-tree, its diff from the pass
 * before it, and a pin on each mark with a problem; and the lists beside the scene that say the same in words. A part of
 * the one script, put in it before the scrubber and run in its scope (`h`, `s`, `table`, `muted`, `data`): it keeps the
 * script's rules, so nothing here makes markup, and there is no backtick, no dollar brace and no backslash.
 */
export const OVERLAYS = String.raw`
  /* A control in the drawing or beside it: pressed by a click, Enter or the space bar; its key finds it again. */
  var pressed = function (e, key, act) {
    e.setAttribute("data-focus", key);
    e.setAttribute("tabindex", "0");
    e.addEventListener("click", act);
    e.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); act(); }
    });
    return e;
  };
  var px = function (n) { return n.toFixed(1); };
  var rectOf = function (b, cls, title) {
    return s("rect", { x: b.x, y: b.y, width: Math.max(0.5, b.w), height: Math.max(0.5, b.h), "class": cls }, s("title", null, title));
  };

  /* The R-tree's bounds, each level drawn lighter than the one above it. */
  var trees = new Map(data.rtreeBounds.map(function (t) { return [t.seq, t]; }));
  var boundsOver = function (svg, f) {
    var tree = trees.get(f.seq);
    if (!tree) return;
    tree.bounds.forEach(function (b) {
      var rect = rectOf(b, "bound" + (b.leaf ? " leaf" : ""), "level " + b.level + ": " + b.count + (b.leaf ? " boxes" : " bounds"));
      rect.setAttribute("stroke-opacity", Math.max(0.35, 1 - b.level * 0.2).toFixed(2));
      svg.appendChild(rect);
    });
  };
  var boundsInfo = function (f) {
    var tree = trees.get(f.seq);
    return muted(tree ? "R-tree: " + tree.bounds.length + " bounds in " + tree.levels + " levels, made of this pass's boxes by the workbench."
      : "No R-tree bounds are held for this pass.");
  };

  /* A diff: where each moved box was (dashed), an arrow from its middle then to its middle now, the added, the removed. */
  var arrow = function (svg, x1, y1, x2, y2, unit, title) {
    var length = Math.hypot(x2 - x1, y2 - y1);
    var size = Math.min(unit, length / 2);
    var ux = (x2 - x1) / length;
    var uy = (y2 - y1) / length;
    var bx = x2 - ux * size;
    var by = y2 - uy * size;
    svg.appendChild(s("g", { "class": "diff-arrow" }, s("title", null, title),
      s("line", { x1: x1, y1: y1, x2: bx, y2: by }),
      s("polygon", { points: [[x2, y2], [bx - uy * size / 2, by + ux * size / 2], [bx + uy * size / 2, by - ux * size / 2]]
        .map(function (p) { return p.join(","); }).join(" ") })));
  };
  var diffOver = function (svg, diff, unit) {
    var marked = function (cls, word) {
      return function (b) { svg.appendChild(rectOf(b, cls, b.id + " " + word)); };
    };
    diff.removed.forEach(marked("diff-removed", "removed"));
    diff.added.forEach(marked("diff-added", "added"));
    diff.moved.forEach(function (m) { marked("diff-before", "before")(m.before); });
    diff.moved.forEach(function (m) {
      var x1 = m.before.x + m.before.w / 2;
      var y1 = m.before.y + m.before.h / 2;
      var x2 = m.after.x + m.after.w / 2;
      var y2 = m.after.y + m.after.h / 2;
      if (Math.hypot(x2 - x1, y2 - y1) < 0.5) return;
      arrow(svg, x1, y1, x2, y2, unit, m.id + " moved " + px(m.dx) + ", " + px(m.dy));
    });
  };
  var diffInfo = function (title, diff) {
    var names = function (boxes) { return boxes.map(function (b) { return b.id; }).join(", "); };
    var parts = [h("p", null, title + ": " + diff.summary + ". Largest change " + diff.maxDeltaPx.toFixed(3) + " px" +
      (diff.more > 0 ? " (" + diff.more + " boxes are counted and not drawn)" : "") + ".")];
    if (diff.moved.length > 0) parts.push(table(["moved", "dx", "dy", "dw", "dh", "distance"],
      diff.moved.slice(0, 12).map(function (m) { return [m.id, px(m.dx), px(m.dy), px(m.dw), px(m.dh), px(m.distance)]; }),
      [0, 1, 1, 1, 1, 1]));
    if (diff.added.length > 0) parts.push(h("p", { "class": "added" }, "added: " + names(diff.added)));
    if (diff.removed.length > 0) parts.push(h("p", { "class": "removed" }, "removed: " + names(diff.removed)));
    return h.apply(null, ["div", { "class": "geometry-diff" }].concat(parts));
  };
  /* The diff of a pass that came live, which the report has none of, made of the boxes before it and their moves. */
  var liveDiff = function (before, boxes, moves) {
    var was = new Map(before.map(function (b) { return [b.id, b]; }));
    var is = new Map(boxes.map(function (b) { return [b.id, b]; }));
    var added = boxes.filter(function (b) { return !was.has(b.id); });
    var removed = before.filter(function (b) { return !is.has(b.id); });
    var most = 0;
    var moved = moves.map(function (m) {
      most = Math.max(most, Math.abs(m.dx), Math.abs(m.dy), Math.abs(m.dw), Math.abs(m.dh));
      return { id: m.id, dx: m.dx, dy: m.dy, dw: m.dw, dh: m.dh, distance: Math.hypot(m.dx, m.dy), before: was.get(m.id), after: is.get(m.id) };
    });
    return { moved: moved, added: added, removed: removed, maxDeltaPx: most, more: 0, summary: moved.length + " moved, " +
      added.length + " added, " + removed.length + " removed, " + (is.size - moved.length - added.length) + " unchanged" };
  };
  /* The last scenes of two runs: the second's boxes, with the diff from the first's over them. */
  var runDiff = function (two) {
    var b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    two.boxes.concat(two.diff.removed, two.diff.moved.map(function (m) { return m.before; })).forEach(function (r) {
      b.x0 = Math.min(b.x0, r.x);
      b.y0 = Math.min(b.y0, r.y);
      b.x1 = Math.max(b.x1, r.x + r.w);
      b.y1 = Math.max(b.y1, r.y + r.h);
    });
    if (b.x0 === Infinity) return muted("Neither last scene places a box.");
    var wide = Math.max(1, b.x1 - b.x0);
    var pad = Math.max(10, wide * 0.03);
    var svg = s("svg", { "class": "scene", role: "img", "aria-label": "geometry of " + two.before.run + " to " + two.after.run,
      viewBox: [b.x0 - pad, b.y0 - pad, wide + 2 * pad, Math.max(1, b.y1 - b.y0) + 2 * pad].join(" ") });
    two.boxes.forEach(function (box) { svg.appendChild(rectOf(box, "box still", box.id)); });
    diffOver(svg, two.diff, (wide + 2 * pad) / 80);
    return h("div", null, h("div", { "class": "scene-host" }, svg),
      diffInfo(two.before.stage + " #" + two.before.seq + " of A to " + two.after.stage + " #" + two.after.seq + " of B", two.diff));
  };

  /* Problems: each on the passes of the scene it was placed in, by the mark it is on; the worst first, as they come. */
  var pins = data.problemPins;
  var ofScene = function (p, f) {
    return p.box !== undefined && (p.frame === f.seq || (p.span !== undefined && p.span === f.span));
  };
  var pinsOn = function (f) {
    var boxes = new Map(f.boxes.map(function (b) { return [b.id, b]; }));
    var lines = new Set(f.routes.map(function (r) { return r.id; }));
    var marks = new Map();
    pins.forEach(function (p) {
      var box = ofScene(p, f) ? boxes.get(p.target) || (lines.has(p.target) ? p.box : undefined) : undefined;
      if (!box) return;
      var known = marks.get(p.target) || { box: box, pins: [] };
      known.pins.push(p);
      marks.set(p.target, known);
    });
    return marks;
  };
  var pinsOver = function (svg, marks, unit, selected, act) {
    marks.forEach(function (mark, id) {
      var x = mark.box.x + mark.box.w;
      var y = mark.box.y;
      svg.appendChild(pressed(s("g", { "class": "pin " + mark.pins[0].severity + (id === selected ? " selected" : ""), role: "button", "aria-label": mark.pins.length + " problems on " + id },
        s("title", null, mark.pins.map(function (p) { return p.severity + " " + p.code + ": " + p.message; }).join(NL)),
        s("circle", { cx: x, cy: y, r: unit }),
        s("text", { x: x, y: y + unit * 0.4, "text-anchor": "middle", "font-size": unit * 1.2 }, mark.pins.length > 1 ? mark.pins.length : "!")),
        "pin:" + id, function () { act(id); }));
    });
  };
  var severity = function (p) { return h("span", { "class": "sev " + p.severity }, p.severity); };
  /* The problems of the mark chosen, in words. */
  var problemsOf = function (id) {
    var own = pins.filter(function (p) { return p.target === id; });
    if (own.length === 0) return muted("The run tells of no problem on " + id + ".");
    return table(["severity", "code", "problem", "entry"], own.map(function (p) {
      return [severity(p), p.code, p.message, "#" + p.seq];
    }), [0, 0, 0, 1]);
  };
  /* The lint stage beside its scene: its checks, then each problem, with the mark it is on or that the run names none. */
  var lintInfo = function (lint, act) {
    var checked = new Set(lint.checks.map(function (c) { return c.seq; }));
    var own = pins.filter(function (p) { return checked.has(p.seq) || ofScene(p, lint); });
    var info = [h("p", null, "Lint of the last scene (entry #" + lint.seq + "): " + lint.summary + "."),
      table(["check", "findings", "ms", "entry"], lint.checks.map(function (c) {
        return [c.unit, c.findings, c.ms === undefined ? "" : ms(c.ms), "#" + c.seq];
      }), [0, 1, 1, 1])];
    if (lint.elsewhere > 0) info.push(muted("The checks of the run's other scenes found " + lint.elsewhere + " more."));
    if (own.length > 0) info.push(table(["severity", "code", "count", "problem", "mark"], own.map(function (p, i) {
      return [severity(p), p.code, p.count, p.message, p.box === undefined ? h("span", { "class": "muted" }, "not located")
        : pressed(h("button", { type: "button" }, p.target), "lint:" + i, function () { act(p.target); })];
    }), [0, 0, 1, 0, 0]));
    return info;
  };
`
