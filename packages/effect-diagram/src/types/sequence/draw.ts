/**
 * Sequence, part 2 of 4: the plain drawing and its forms. Type-only imports of the model: no Schema here.
 * `drawable` is what `Diagram.draw` takes, so a page that draws typed models imports this module and the model's
 * type, and never loads Schema.
 *
 * The look is r11's: heads are surface cards with a 1 px border (figures for actors, boundaries, controls and
 * entities; a drum for a database, a stack for collections, a drum on its side for a queue), lifelines 1.5 px in
 * the border colour, requests 1.5 px edges with words at 500, replies dashed with words at 400, blocks as tinted
 * bands with a filled tag, branches as dashed dividers with an outlined tag, notes as subtle cards. Words never
 * strike through a line: a lifeline or an activation bar they cross is drawn in pieces around them.
 * The look's rules paint each part's shape, lines and words (the kit's `styled`); what one sets that no mark takes,
 * a text field, shape, line end or icon, comes back `unhonored`.
 *
 * Forms, widest first; each fills only what the author left unset:
 * - `wide`: lanes at their content's width, every label on one line unless it asks to wrap; tightened, the lanes
 *   close up to their words.
 * - `narrow`: lanes spread over the room, heads wrapped to their share, each message's words set over its arrow
 *   from where it starts, wrapped to the room (each wrapped label is reported `wrapped`).
 * - `list`: the rail, a message list: who sends to whom over each message's words, blocks as indented bands.
 *
 * Sequence lays out on tracks (`Track.solve`), not a graph engine, so `engines` is empty; `layout.engine` names the
 * arrangement, `lanes` or `list`.
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import { counted, keysOf } from "../../internal/keys.ts"
import * as K from "../../internal/order.ts"
import * as Run from "../../internal/run.ts"
import type * as Layout from "../../Layout.ts"
import type * as Look from "../../Look.ts"
import type * as Problem from "../../Problem.ts"
import type * as Scene from "../../Scene.ts"
import type * as Text from "../../Text.ts"
import * as L from "./layout.ts"
import type { Sequence } from "./model.ts"

type Marks = Array<Scene.Mark>
type Xy = readonly [number, number]
type Head = { readonly d: string; readonly filled: boolean; readonly size: number }
type Tag = { readonly tag: K.Measured; readonly label: K.Measured | undefined }
/** Where marks go: `marks` in order, `words` over everything; the look's sizes, the fonts, the tints. */
type Pen =
  & { readonly marks: Marks; readonly words: Marks; readonly context: Diagram.Context; readonly m: Look.Metrics }
  & { readonly fonts: L.Fonts; readonly tints: ReturnType<typeof K.tinter> }

const OPEN = "M0 0L1 0.5L0 1"
const HALF = { top: "M0 0L1 0.5L0 0.5Z", bottom: "M0 1L1 0.5L0 0.5Z" }
const STICK = { top: "M0 0L1 0.5", bottom: "M0 1L1 0.5" }

const pen = (context: Diagram.Context, words?: Marks): Pen => {
  const marks: Marks = []
  const m = context.look.metrics
  return { marks, words: words ?? marks, context, m, fonts: L.fontsOf(m), tints: K.tinter(context.look) }
}

/** Unit path data with M, L and Z only (the look's markers) as subpaths of points. */
const unit = (d: string): Array<{ readonly pts: Array<number>; closed: boolean }> => {
  const subs: Array<{ pts: Array<number>; closed: boolean }> = []
  for (const [, c = "", rest = ""] of d.matchAll(/([MLZ])([^MLZ]*)/gi)) {
    const nums = (rest.match(/-?\d*\.?\d+/g) ?? []).map(Number)
    const last = subs.at(-1)
    if (c.toUpperCase() === "M") subs.push({ pts: nums, closed: false })
    else if (c.toUpperCase() === "L") last?.pts.push(...nums)
    else if (last !== undefined) last.closed = true
  }
  return subs
}

/** A line end: the unit path laid along (ux, 0) with its tip at `tip`. */
const end = (P: Pen, id: string, part: string, h: Head, [tx, ty]: Xy, ux: number) =>
  unit(h.d).forEach((sub, j) => {
    const pts: Array<number> = []
    for (let i = 0; i + 1 < sub.pts.length; i += 2) {
      const [a, c] = [sub.pts[i] ?? 0, sub.pts[i + 1] ?? 0]
      pts.push(tx - ux * h.size * (1 - a), ty + ux * h.size * (c - 0.5))
    }
    if (sub.closed) pts.push(pts[0] ?? 0, pts[1] ?? 0)
    const paint = h.filled ? { fill: "edge" } : { fill: "none", stroke: "edge", strokeWidth: P.m.stroke.edge }
    P.marks.push(K.path(j === 0 ? id : `${id}${j}`, "edge", part, K.poly(pts), paint, sub.closed))
  })

/** A message's head: its path data, whether it is filled, and its length along the line. */
const headOf = (look: Look.Look, step: L.Message): Head | undefined => {
  const [side, sw] = [step.side ?? "top", look.metrics.stroke.edge]
  const [arrow, cross] = [look.markers["arrow"], look.markers["cross"]]
  switch (step.head ?? "arrow") {
    case "none":
      return undefined
    case "cross":
      return { d: cross?.path ?? "M0 0L1 1 M1 0L0 1", filled: false, size: (cross?.size ?? 5) * sw }
    case "async":
      return { d: OPEN, filled: false, size: 6 * sw }
    case "half":
      return { d: HALF[side], filled: true, size: 6 * sw }
    case "stick":
      return { d: STICK[side], filled: false, size: 6 * sw }
    default:
      return { d: arrow?.path ?? "M0 0L1 0.5L0 1Z", filled: arrow?.filled !== false, size: (arrow?.size ?? 6) * sw }
  }
}

const lineOf = (P: Pen, s: L.Message) => {
  const dash = (P.context.look.light.dash.reply.match(/[\d.]+/g) ?? ["5", "4"]).map(Number)
  return { fill: "none", stroke: "edge", strokeWidth: P.m.stroke.edge, ...(s.line === "dotted" ? { dash } : {}) }
}

/** A drum's outline and its lid: a database standing up, or a queue on its side. */
const drum = (x: number, y: number, w: number, h: number, c: number, side: boolean) => {
  if (!side) {
    const o = K.lines([x, y + c], x, y + h - c)
    K.quarter(K.quarter(o, x + w / 2, y + h, false), x + w, y + h - c, true)
    K.quarter(K.quarter(K.lines(o, x + w, y + c), x + w / 2, y, false), x, y + c, true)
    return [o, K.quarter(K.quarter([x, y + c], x + w / 2, y + 2 * c, false), x + w, y + c, true)] as const
  }
  const o = K.lines([x + c, y], x + w - c, y)
  K.quarter(K.quarter(o, x + w, y + h / 2, true), x + w - c, y + h, false)
  K.quarter(K.quarter(K.lines(o, x + c, y + h), x, y + h / 2, true), x + c, y, false)
  return [o, K.quarter(K.quarter([x + w - c, y], x + w - 2 * c, y + h / 2, true), x + w - c, y + h, false)] as const
}

/** A head: its card, figure or drum, and its label, with `top` its top edge. Feet are heads drawn again below. */
const head = (P: Pen, c: L.Col, top: number, suffix: string) => {
  const { marks, m } = P
  const id = `${c.key}${suffix}`
  const [x, w, h, cx] = [c.left, c.w, c.h, c.left + c.w / 2]
  const card = { fill: "surface", stroke: "border", strokeWidth: m.stroke.border }
  const line = { fill: "none", stroke: "edge", strokeWidth: m.stroke.edge }
  const label = (at: Xy) => marks.push(K.text(`${id}.label`, c.key, "label", c.label, at, "text", "middle"))
  const middle = (lx: number, dy = 0) => label([lx, top + (h + dy - c.label.box.height) / 2])
  const stroke = (k: string, ...pts: Array<number>) =>
    marks.push(K.path(`${id}.${k}`, "decoration", c.key, K.poly(pts), line))
  const figure = (ry: number, r: number, gx = cx) => {
    marks.push(K.rect(id, "node", c.key, [x, top, w, h], { fill: "canvas", opacity: 0 }))
    label([cx, top + L.GLYPH + L.GLYPH_GAP])
    marks.push(K.circle(`${id}.face`, "decoration", c.key, gx, top + ry, r, { ...line, fill: "surface" }))
  }
  if (c.kind === "actor") {
    figure(7, 6)
    stroke("body", cx, top + 13, cx, top + 24)
    stroke("arms", cx - 10, top + 17, cx + 10, top + 17)
    stroke("legs", cx - 8, top + 34, cx, top + 24, cx + 8, top + 34)
  } else if (c.kind === "boundary") {
    figure(17, 11, cx + 4)
    stroke("wall", cx - 18, top + 6, cx - 18, top + 28)
    stroke("arm", cx - 18, top + 17, cx - 7, top + 17)
  } else if (c.kind === "control") {
    figure(19, 11)
    stroke("turn", cx + 5, top + 3, cx - 1, top + 8, cx + 5, top + 13)
  } else if (c.kind === "entity") {
    figure(14, 11)
    stroke("base", cx - 12, top + 30, cx + 12, top + 30)
  } else if (c.kind === "database" || c.kind === "queue") {
    const [o, lid] = drum(x, top, w, h, L.CAP, c.kind === "queue")
    marks.push(K.path(id, "node", c.key, o, card, true), K.path(`${id}.lid`, "decoration", c.key, lid, card))
    if (c.kind === "queue") middle(cx - L.CAP / 2)
    else middle(cx, L.CAP)
  } else if (c.kind === "collections") {
    const [s, r] = [L.STACK, m.radius.node]
    marks.push(K.rect(`${id}.back`, "decoration", c.key, [x + s, top, w - s, h - s], card, r))
    marks.push(K.rect(id, "node", c.key, [x, top + s, w - s, h - s], card, r))
    label([x + (w - s) / 2, top + s + (h - s - c.label.box.height) / 2])
  } else {
    marks.push(K.rect(id, "node", c.key, [x, top, w, h], card, m.radius.node))
    middle(cx)
  }
}

/** Where a block's words sit, right of its tag. */
const tagLabelAt = (
  o: Tag,
  label: K.Measured,
  [x, top]: Xy
): Xy => [x + o.tag.box.width + 2 * L.TAG_PAD + 8, top + Math.min(0, (L.TAG_H - label.box.height) / 2)]

/** A filled tag (a block's kind) or an outlined one (a branch's); its label goes with the words. */
const tagged = (P: Pen, key: string, o: Tag, at: Xy, filled: boolean) => {
  const [x, top] = at
  const tw = o.tag.box.width + 2 * L.TAG_PAD
  const paint = filled ? { fill: "accent" } : { fill: "surface", stroke: "accentLine", strokeWidth: P.m.stroke.border }
  P.marks.push(K.rect(`${key}.tag`, "label", key, [x, top, tw, L.TAG_H], paint, L.TAG_H / 2))
  const tagAt: Xy = [x + tw / 2, top + (L.TAG_H - o.tag.box.height) / 2]
  P.marks.push(K.text(`${key}.tag.label`, key, "label", o.tag, tagAt, filled ? "textOnAccent" : "accentText", "middle"))
  if (o.label !== undefined) {
    P.words.push(K.text(`${key}.label`, key, "label", o.label, tagLabelAt(o, o.label, at), "accentText"))
  }
}

/** A number in a pill, `w` wide, centred on `at`: the pill is the message's, the digits the autonumber step's. */
const badge = (P: Pen, key: string, number: string, w: number, [cx, cy]: Xy, by = key) => {
  const box = [cx - w / 2, cy - L.BADGE_H / 2, w, L.BADGE_H] as const
  P.marks.push(K.rect(`${key}.number`, "label", key, box, { fill: "strong" }, L.BADGE_H / 2))
  const digits = { box: P.context.measure({ text: number, font: P.fonts.number }), font: P.fonts.number }
  P.marks.push(K.text(`${key}.number.label`, by, "label", digits, [cx, cy - digits.box.height / 2], "canvas", "middle"))
}

const fillOf = (P: Pen, key: string, step: L.Block, depth: number) =>
  step.type === "rect" ? P.tints.of(step.color, "accentTint", `/${key}/color`) : depth % 2 ? "subtle" : "accentTint"

/** Boxes and blocks, behind everything. */
const backdrop = (P: Pen, plan: L.Plan) => {
  const { marks, m } = P
  const border = { stroke: "border", strokeWidth: m.stroke.border }
  for (const b of plan.boxes) {
    const fill = P.tints.of(b.color, "subtle", `/boxes/${b.id}/color`)
    marks.push(K.rect(b.key, "group", `boxes/${b.id}`, [b.x, b.y, b.w, b.h], { fill, ...border }, m.radius.group))
  }
  for (const b of plan.boxes) {
    if (b.label === undefined) continue
    marks.push(K.text(`${b.key}.label`, `boxes/${b.id}`, "label", b.label, [b.x + b.w / 2, b.y + 8], "text", "middle"))
  }
  for (const f of plan.frames) {
    if (f.w <= 0) continue
    const outline = f.step.type === "rect" ? {} : { ...border, stroke: "accentLine" }
    marks.push(
      K.rect(f.key, "group", f.key, [f.x, f.y, f.w, f.h], { fill: fillOf(P, f.key, f.step, f.depth), ...outline }, 10)
    )
    for (const d of f.dividers) {
      const line = { fill: "none", stroke: "accentLine", strokeWidth: m.stroke.border, dash: [4, 3] }
      marks.push(K.path(d.key, "group", d.key, K.poly([f.x, d.y, f.x + f.w, d.y]), line))
    }
  }
}

/** Each frame's tag and each divider's, with the place of its top left. */
const tagsOf = (plan: L.Plan) =>
  plan.frames.flatMap((f) => {
    const own = f.tag === undefined ? [] : [{ key: f.key, o: { tag: f.tag, label: f.label }, y: f.y, filled: true }]
    const all = [...own, ...f.dividers.map((d) => ({ key: d.key, o: d, y: d.y, filled: false }))]
    return f.w <= 0 ? [] : all.map((t) => ({ ...t, at: [f.x + 16, t.y + 10] as const }))
  })

/** Lifelines and bars, in pieces where words cross them, and the crosses that end lifelines. */
const lanes = (P: Pen, plan: L.Plan) => {
  const { marks, m } = P
  const words: Array<K.Box> = []
  for (const p of plan.messages) {
    if (p.label && p.crosses) words.push([p.labelX, p.labelY, p.label.box.width, p.label.box.height])
  }
  for (const { o, at } of tagsOf(plan)) {
    if (o.label) words.push([...tagLabelAt(o, o.label, at), o.label.box.width, o.label.box.height])
  }
  const cuts = (x0: number, x1: number) =>
    words.flatMap(([x, y, w, h]) => (x - 3 < x1 && x + w + 3 > x0 ? [[y, y + h] as const] : []))
  const line = { fill: "none", stroke: "border", strokeWidth: m.stroke.edge }
  for (const c of plan.cols) {
    for (const [k, [a, b]] of K.pieces(c.lifeStart, c.lifeEnd, cuts(c.x, c.x)).entries()) {
      marks.push(K.path(`${c.key}.line${k === 0 ? "" : k + 1}`, "lane", c.key, K.poly([c.x, a, c.x, b]), line))
    }
  }
  const count = new Map<string, number>()
  const paint = { fill: "muted", stroke: "border", strokeWidth: m.stroke.border }
  for (const b of plan.bars) {
    const k = (count.get(b.col.key) ?? 0) + 1
    count.set(b.col.key, k)
    // The bar shows the step that opened it, and the deactivate step that ended it.
    const id = `${b.col.key}.bar${k === 1 ? "" : k}`
    const parts = b.endedBy === undefined ? {} : { parts: [b.endedBy] }
    for (const [j, [y0, y1]] of K.pieces(b.y0, b.y1, cuts(b.x, b.x + L.BAR)).entries()) {
      marks.push({
        ...K.rect(j === 0 ? id : `${id}.${j + 1}`, "lane", b.by, [b.x, y0, L.BAR, y1 - y0], paint, 2),
        ...parts
      })
    }
  }
  const cross = { fill: "none", stroke: "strong", strokeWidth: m.stroke.emphasis }
  for (const c of plan.cols) {
    if (c.destroyed === undefined) continue
    const [x, y] = [c.x, c.lifeEnd]
    marks.push(K.path(`${c.key}.end`, "lane", c.key, K.poly([x - 6, y - 6, x + 6, y + 6]), cross))
    marks.push(K.path(`${c.key}.end2`, "lane", c.key, K.poly([x + 6, y - 6, x - 6, y + 6]), cross))
  }
}

/** Messages: lines with their heads at the lifeline or the bar's side; words over them, above everything else. */
const messages = (P: Pen, plan: L.Plan) => {
  const { look, settings } = P.context
  const square = settings.routes === "orthogonal" || settings.routes === "straight"
  const edgeAt = (c: L.Col, depth: number, side: number) =>
    depth <= 0 ? c.x : side < 0 ? c.x - L.BAR / 2 : c.x + L.BAR / 2 + (depth - 1) * 4
  for (const msg of plan.messages) {
    const { step: s, key, a, b } = msg
    const h = headOf(look, s)
    const ends = s.ends ?? "receiver"
    const [atTo, atFrom] = [ends !== "sender", ends !== "receiver"]
    const cut = (on: boolean) => (on && h !== undefined && h.filled ? h.size * 0.9 : 0)
    const [ringFrom, ringTo] = [
      s.connect === "sender" || s.connect === "both",
      s.connect === "receiver" || s.connect === "both"
    ]
    const ring = (cx: number, cy: number, k: string) => {
      const paint = { fill: "canvas", stroke: "edge", strokeWidth: P.m.stroke.edge }
      P.marks.push(K.circle(`${key}.${k}`, "edge", key, cx, cy, L.CENTRAL_R, paint))
    }
    const self = a === b
    const dir = self || b.x >= a.x ? 1 : -1
    const [y0, y1] = [msg.y, self ? msg.y + L.SELF_H : msg.y]
    let x0 = ringFrom ? a.x + dir * L.CENTRAL_R : edgeAt(a, msg.fromDepth, dir)
    const created = !self && b.created === key ? b.x - dir * (b.w / 2 + 1) : edgeAt(b, msg.toDepth, self ? 1 : -dir)
    const x1 = ringTo ? b.x + (self ? 1 : -dir) * L.CENTRAL_R : created
    if (ringFrom) ring(a.x, y0, "from")
    if (ringTo) ring(b.x, y1, "to")
    const bw = msg.number === undefined ? 0 : L.badgeWidth(P.context, P.fonts.number, msg.number)
    const out = Math.max(x0, x1) + L.SELF_W + bw / 2
    if (msg.number !== undefined) badge(P, key, msg.number, bw, [x0 + (dir * bw) / 2, y0], msg.numberedBy)
    x0 += dir * bw
    const o = [x0 + dir * cut(atFrom), y0]
    if (!self) K.lines(o, x1 - dir * cut(atTo), y1)
    else if (square) K.lines(o, out, y0, out, y1, x1 + cut(atTo), y1)
    else {
      K.quarter(K.lines(o, out - 6, y0), out, y0 + 6, true)
      K.lines(K.quarter(K.lines(o, out, y1 - 6), out - 6, y1, false), x1 + cut(atTo), y1)
    }
    P.marks.push(K.path(key, "edge", key, o, lineOf(P, s)))
    if (h !== undefined && atTo) end(P, `${key}.head`, key, h, [x1, y1], self ? -1 : dir)
    if (h !== undefined && atFrom) end(P, `${key}.tail`, key, h, [x0, y0], self ? -1 : -dir)
    if (msg.label !== undefined) P.words.push(K.text(`${key}.label`, key, "label", msg.label, [msg.labelX, msg.labelY]))
  }
}

/** Each label the narrow form wrapped, as `wrapped`. */
const wrapped = (plan: L.Plan): Array<Problem.Problem> => {
  type Said = { at: string; what: string; label: K.Measured | undefined; asked: boolean | undefined; text?: string }
  const said: Array<Said> = [
    ...plan.cols.map((c) => ({
      at: `/${c.key}/label`,
      what: `the head of ${c.id}`,
      label: c.label,
      asked: c.element.wrap,
      text: c.element.label ?? c.id
    })),
    ...[...plan.messages, ...plan.notes].map((x) => ({
      at: `/${x.key}/text`,
      what: `the ${x.step.type} ${x.key.slice(6)}`,
      label: x.label,
      asked: x.step.wrap,
      text: x.step.text ?? ""
    })),
    ...plan.frames.map((f) => ({
      at: `/${f.key}/label`,
      what: `the label of ${f.key.slice(6)}`,
      label: f.label,
      asked: false,
      text: f.step.label ?? ""
    }))
  ]
  return said.flatMap(({ at, what, label, asked, text = "" }) =>
    label === undefined || asked === true || label.box.lines.length <= text.split("\n").length
      ? []
      : [K.problem("wrapped", "info", at, `${what} wraps to ${label.box.lines.length} lines to fit ${plan.width} px`)]
  )
}

/** Paints the lanes. */
const paint = (model: Sequence, context: Diagram.Context, plan: L.Plan, extra: ReadonlyArray<Problem.Problem>) => {
  const P = pen(context, [])
  const { marks, m } = P
  backdrop(P, plan)
  lanes(P, plan)
  for (const t of tagsOf(plan)) tagged(P, t.key, t.o, t.at, t.filled)
  messages(P, plan)
  // Notes over the lines; heads over the lines they start; then the words and the title.
  for (const n of plan.notes) {
    const card = { fill: "subtle", stroke: "border", strokeWidth: m.stroke.border }
    marks.push(K.rect(n.key, "note", n.key, [n.x, n.y, n.width, n.h], card, 4))
    marks.push(
      K.text(`${n.key}.label`, n.key, "label", n.label, [n.x + n.width / 2, n.y + L.NOTE_PAD], "text", "middle")
    )
  }
  for (const c of plan.cols) head(P, c, c.top, "")
  for (const c of plan.feet ? plan.cols : []) if (c.destroyed === undefined) head(P, c, plan.footTop, ".foot")
  marks.push(...P.words)
  if (plan.title) marks.push(K.text("title", undefined, "title", plan.title.label, [plan.title.x, plan.title.y]))
  const problems = [...extra, ...plan.problems, ...(plan.mode === "narrow" ? wrapped(plan) : []), ...P.tints.problems]
  const points = Object.fromEntries(plan.cols.map((c) => [c.key, { x: c.x, y: c.top + c.h / 2 }]))
  const description = model.description ?? describe(model)
  const more = { title: model.title, description, given: context.width, palette: P.tints.palette, points }
  return K.scene("sequence", [plan.width, plan.height], marks, { ...more, engine: "lanes", problems })
}

// ---------------------------------------------------------------------------------------------------------------
// The rail: a message list
// ---------------------------------------------------------------------------------------------------------------

/** The list's working state: the pen, the room, how far down it has drawn, the open bands. */
type Rail =
  & Pen
  & { readonly room: number; readonly margin: number; readonly under: Marks; readonly over: Array<() => void> }
  & { readonly problems: Array<Problem.Problem>; readonly name: (id: string) => string; y: number }
  & {
    readonly open: Array<{ readonly key: string; readonly step: L.Block; readonly top: number; readonly depth: number }>
  }

const indent = (R: Rail) => R.margin + R.open.length * 12
const inner = (R: Rail) => R.room - 2 * R.margin - 2 * R.open.length * 12
const measure = (R: Rail, text: string, font: Text.Font, maxWidth: number): K.Measured => ({
  box: R.context.measure({ text, font, maxWidth: Math.max(40, maxWidth) }),
  font
})
const say = (R: Rail, code: Problem.Problem["code"], severity: Problem.Severity, at: string, message: string) =>
  void R.problems.push(K.problem(code, severity, at, message))

const closeBand = (R: Rail) => {
  const b = R.open.pop()
  if (b === undefined) return
  const outline = b.step.type === "rect" ? {} : { stroke: "accentLine", strokeWidth: R.m.stroke.border }
  const box = [R.margin + b.depth * 12, b.top, R.room - 2 * R.margin - 2 * b.depth * 12, R.y - 8 - b.top] as const
  R.under.push(K.rect(b.key, "group", b.key, box, { fill: fillOf(R, b.key, b.step, b.depth), ...outline }, 10))
  R.y += 12
}

/** Who takes part: chips that wrap like words, a box's label before its chips. */
const chips = (R: Rail, model: Sequence, people: ReadonlyArray<L.Participant>) => {
  let [x, lineH] = [R.margin, 0]
  const place = (w: number, h: number): Xy => {
    if (x > R.margin && x + w > R.room - R.margin) {
      x = R.margin
      R.y += lineH + 8
      lineH = 0
    }
    x += w + 8
    lineH = Math.max(lineH, h)
    return [x - w - 8, R.y]
  }
  const used = L.usedOf(model)
  const hidden = (q: L.Participant) => model.options?.hideUnused === true && !used.has(q.id)
  for (const q of people.filter(hidden)) {
    say(R, "omitted", "warning", `/participants/${q.id}`, `${q.id} takes part in no step and is left out (hideUnused)`)
  }
  const shown = people.filter((q) => !hidden(q))
  R.problems.push(...L.emptyBoxes(model, shown))
  let inBox: string | undefined
  for (const q of shown) {
    const b = q.box === undefined || q.box === inBox ? undefined : model.boxes?.find((v) => v.id === q.box)
    if (b?.label !== undefined && b.label !== "") {
      const t = measure(R, b.label, R.fonts.caption, R.room - 2 * R.margin)
      const [bx, by] = place(t.box.width, 28)
      R.marks.push(
        K.text(`boxes/${b.id}.label`, `boxes/${b.id}`, "label", t, [bx, by + (28 - t.box.height) / 2], "text2")
      )
    }
    inBox = q.box
    const t = measure(R, q.label ?? q.id, R.fonts.head, R.room - 2 * R.margin - 20)
    const [w, h] = [t.box.width + 20, t.box.height + 8]
    const [cx, cy] = place(w, h)
    const key = `participants/${q.id}`
    const card = { fill: "surface", stroke: "border", strokeWidth: R.m.stroke.border }
    // A box with no label of its own is drawn as its members' chips.
    const boxed = model.boxes?.some((v) => v.id === q.box) === true ? { parts: [`boxes/${q.box}`] } : {}
    R.marks.push({ ...K.rect(key, "node", key, [cx, cy, w, h], card, R.m.radius.node), ...boxed })
    R.marks.push(K.text(`${key}.label`, key, "label", t, [cx + w / 2, cy + 4], "text", "middle"))
  }
  R.y += lineH + 20
}

/** What a message starts or ends, after whom it goes to. */
const doings = (R: Rail, s: L.Message) => {
  const both = s.destroy === "both"
    ? `${R.name(s.from)} and ${R.name(s.to)}`
    : R.name(s.destroy === "sender" ? s.from : s.to)
  const also = [
    ...(s.create === true ? [`creates ${R.name(s.to)}`] : []),
    ...(s.activate === true ? [`activates ${R.name(s.to)}`] : []),
    ...(s.deactivate === true ? [`deactivates ${R.name(s.from)}`] : []),
    ...(s.destroy === undefined ? [] : [`destroys ${both}`])
  ]
  return (s.from === s.to ? "itself" : R.name(s.to)) + (also.length > 0 ? ` · ${also.join(", ")}` : "")
}

/** One message: its number, who sends, a short arrow, to whom (and what it starts or ends), then its words. */
const railMessage = (
  R: Rail,
  s: L.Message,
  key: string,
  numbered: { number: string; by?: string | undefined } | undefined
) => {
  let cx = indent(R)
  if (numbered !== undefined) {
    const w = L.badgeWidth(R.context, R.fonts.number, numbered.number)
    badge(R, key, numbered.number, w, [cx + w / 2, R.y + L.BADGE_H / 2], numbered.by)
    cx += w + 6
  }
  const from = measure(R, R.name(s.from), R.fonts.caption, inner(R))
  R.marks.push(K.text(`${key}.sender`, key, "label", from, [cx, R.y + 2], "text2"))
  cx += from.box.width + 6
  const self = s.from === s.to
  const [aw, ay] = [self ? 20 : 28, R.y + 10]
  const h = headOf(R.context.look, s)
  const ends = s.ends ?? "receiver"
  const o = self ? K.lines([cx, ay - 4], cx + aw - 4, ay - 4) : K.lines([cx, ay], cx + aw, ay)
  if (self) K.lines(K.quarter(K.quarter(o, cx + aw, ay, true), cx + aw - 4, ay + 4, false), cx, ay + 4)
  R.marks.push(K.path(key, "edge", key, o, lineOf(R, s)))
  if (h !== undefined && ends !== "sender") {
    end(R, `${key}.head`, key, h, self ? [cx, ay + 4] : [cx + aw, ay], self ? -1 : 1)
  }
  if (h !== undefined && ends !== "receiver") end(R, `${key}.tail`, key, h, [cx, self ? ay - 4 : ay], -1)
  cx += aw + 6
  const to = measure(R, doings(R, s), R.fonts.caption, Math.max(60, indent(R) + inner(R) - cx))
  R.marks.push(K.text(`${key}.receiver`, key, "label", to, [cx, R.y + 2], "text2"))
  R.y += Math.max(L.BADGE_H, to.box.height + 4) + 2
  if (s.text !== undefined && s.text !== "") {
    const t = measure(R, s.text, s.line === "dotted" ? R.fonts.reply : R.fonts.request, inner(R))
    R.marks.push(K.text(`${key}.label`, key, "label", t, [indent(R), R.y]))
    R.y += t.box.height
  }
  R.y += 14
}

const railNote = (R: Rail, s: L.Note, key: string) => {
  const over = `Note over ${R.name(s.at)}${s.and === undefined ? "" : `, ${R.name(s.and)}`}`
  const pad = 12
  const cap = measure(
    R,
    s.side === "over" ? over : `Note ${s.side} of ${R.name(s.at)}`,
    R.fonts.caption,
    inner(R) - 2 * pad
  )
  const t = measure(R, s.text, R.fonts.note, inner(R) - 2 * pad)
  const h = cap.box.height + t.box.height + 2 * L.NOTE_PAD + 2
  const card = { fill: "subtle", stroke: "border", strokeWidth: R.m.stroke.border }
  R.marks.push(K.rect(key, "note", key, [indent(R), R.y, inner(R), h], card, 4))
  R.marks.push(K.text(`${key}.caption`, key, "label", cap, [indent(R) + pad, R.y + L.NOTE_PAD], "text2"))
  R.marks.push(K.text(`${key}.label`, key, "label", t, [indent(R) + pad, R.y + L.NOTE_PAD + cap.box.height + 2]))
  R.y += h + 14
}

/** A block's tag, or a branch's divider and tag, over its band (drawn after the bands). */
const railTag = (R: Rail, key: string, kind: string, text: string | undefined, depth: number, top: number) => {
  const w = R.room - 2 * R.margin - 2 * depth * 12
  const tag = measure(R, kind, R.fonts.tag, 200)
  const wrap = w - tag.box.width - 2 * L.TAG_PAD - 40
  const label = text === undefined || text === "" ? undefined : measure(R, text, R.fonts.frame, wrap)
  const [left, filled] = [R.margin + depth * 12, L.BLOCKS.has(kind)]
  R.over.push(() => {
    const line = { fill: "none", stroke: "accentLine", strokeWidth: R.m.stroke.border, dash: [4, 3] }
    if (!filled) R.marks.push(K.path(key, "group", key, K.poly([left, top, left + w, top]), line))
    tagged(R, key, { tag, label }, [left + 12, top + 10], filled)
  })
  R.y = top + 10 + Math.max(L.TAG_H, label?.box.height ?? 0) + 14
}

const railStep = (R: Rail, s: Exclude<Sequence["steps"][number], L.Message>, key: string) => {
  if (s.type === "note") return railNote(R, s, key)
  if ("participant" in s) {
    const t = measure(R, `${s.type} ${R.name(s.participant)}`, R.fonts.caption, inner(R))
    R.marks.push(K.text(`${key}.label`, key, "label", t, [indent(R), R.y], "text2"))
    R.y += t.box.height + 10
  } else if (L.isBlock(s)) {
    const [depth, top] = [R.open.length, R.y]
    R.open.push({ key, step: s, top, depth })
    if (s.type === "rect") R.y += 12
    else railTag(R, key, s.type, s.label, depth, top)
  } else if (s.type !== "autonumber") {
    const f = R.open.at(-1)
    if (f !== undefined) return railTag(R, key, s.type, s.label, f.depth, R.y - 6)
    say(R, "omitted", "warning", `/${key}`, `the ${s.type} ${key.slice(6)} is in no block; it is not drawn`)
  }
}

/** One message per row: who sends to whom over its words, notes as cards, blocks as indented bands. */
const list = (model: Sequence, context: Diagram.Context, extra: ReadonlyArray<Problem.Problem>): Scene.Scene => {
  const m = context.look.metrics
  const room = context.width ?? 560
  const people = new Map<string, L.Participant>()
  for (const q of model.participants) if (!people.has(q.id)) people.set(q.id, q)
  const margin = room < 600 ? m.space.margin.narrow : m.space.margin.wide
  const name = (id: string) => people.get(id)?.label ?? id
  const R: Rail = {
    ...pen(context),
    room,
    margin,
    under: [],
    over: [],
    problems: [...extra],
    open: [],
    name,
    y: margin
  }
  if (model.title !== undefined && model.title !== "") {
    const t = measure(R, model.title, R.fonts.title, room - 2 * margin)
    R.marks.push(K.text("title", undefined, "title", t, [margin, R.y]))
    R.y += t.box.height + 16
  }
  chips(R, model, [...people.values()])
  const keys = keysOf(model.steps, L.STEPS)
  const nums = L.numbering(model, keys)
  R.problems.push(...nums.problems)
  model.steps.forEach((s, i) => {
    const key = `steps/${keys[i]}`
    while (R.open.length > 0 && R.open.at(-1)?.step.id !== s.in) closeBand(R)
    if (s.type === "message") railMessage(R, s, key, nums.of.get(i))
    else railStep(R, s, key)
  })
  while (R.open.length > 0) closeBand(R)
  const before = R.marks.length
  for (const f of R.over) f()
  const tags = R.marks.splice(before)
  if (model.steps.some((s) => s.type === "message" && s.connect !== undefined)) {
    say(
      R,
      "omitted",
      "warning",
      "/steps",
      "the list form does not draw where a message meets the outside (central connections)"
    )
  }
  if (model.options?.mirror === true) {
    say(R, "omitted", "warning", "/options/mirror", "the list form does not repeat the heads at the foot")
  }
  const description = model.description ?? describe(model)
  const more = { title: model.title, description, given: context.width, palette: R.tints.palette, engine: "list" }
  const marks = [...R.under.reverse(), ...tags, ...R.marks]
  return K.scene("sequence", [room, R.y + margin - 14], marks, {
    ...more,
    problems: [...R.problems, ...R.tints.problems]
  })
}

// ---------------------------------------------------------------------------------------------------------------
// The members
// ---------------------------------------------------------------------------------------------------------------

/** Alt text: the title, who takes part, how many messages and blocks, and the first messages, by name. */
export const describe = (model: Sequence): string => {
  const names = model.participants.map((q) => q.label ?? q.id)
  // A reader hears the participants' names, as the drawing shows them, not their ids.
  const name = (id: string) => model.participants.find((q) => q.id === id)?.label ?? id
  const messages = model.steps.filter((s): s is L.Message => s.type === "message")
  const blocks = model.steps.filter((s) => L.BLOCKS.has(s.type)).length
  const first = messages.slice(0, 3)
    .map((s) => `${name(s.from)} to ${name(s.to)}${s.text === undefined ? "" : `: ${s.text}`}`)
    .join("; ")
  const head = model.title === undefined ? "A sequence" : `${model.title}: a sequence`
  const between = `${counted(names.length, "participant", "participants")} (${names.join(", ")})`
  const among = `${counted(messages.length, "message", "messages")} between ${between}`
  const within = blocks > 0 ? ` in ${counted(blocks, "block", "blocks")}` : ""
  return `${head} of ${among}${within}${first === "" ? "" : `, starting: ${first}`}.`
}

export const drawing: Diagram.Drawing<Sequence> = (model, context) => {
  const problems: Array<Problem.Problem> = []
  const engine = context.settings.engine ?? "lanes"
  const remove = (path: string) => ({ fix: [{ op: "remove" as const, path }] })
  if (engine !== "lanes" && engine !== "list") {
    const message = `sequence has no arrangement ${engine}; drawn as lanes`
    const more = { expected: ["lanes", "list"], ...remove("/layout/engine") }
    problems.push(K.problem("unknown-engine", "warning", "/layout/engine", message, more))
  }
  if (engine === "list") return Run.done(looked(model, context, list(model, context, problems)))
  if (context.settings.edgeLabels === "notes") {
    const message = "sequence sets each message's words over its arrow, never as notes"
    problems.push(K.problem("unhonored", "warning", "/layout/edgeLabels", message, remove("/layout/edgeLabels")))
  }
  const plan = L.layout(model, context, context.settings.edgeLabels === "beside" ? "narrow" : "wide")
  return Run.done(looked(model, context, paint(model, context, plan, problems)))
}

/** The look's rules on the participants, boxes and steps either form drew (`K.styled`). */
const looked = (model: Sequence, context: Diagram.Context, scene: Scene.Scene): Scene.Scene => {
  const parts = (keys = keysOf(model.steps, L.STEPS)): K.Keyed => [
    ...model.participants.map((p) => ["participants", p.id, p, `participants/${p.id}`] as const),
    ...(model.boxes ?? []).map((b) => ["boxes", b.id, b, `boxes/${b.id}`] as const),
    ...model.steps.map((p, i) => ["steps", keys[i] ?? "", p, `steps/${keys[i]}`] as const)
  ]
  const look = K.styled(context.look, "sequence", parts, model.look?.rules, /^(\.foot)?(\.(lid|back|face))?$/)
  const marks = look.paint(scene.marks)
  // No rule for sequence: the scene as drawn, not a copy.
  return marks === scene.marks ? scene : { ...scene, marks, layout: [...scene.layout, ...look.problems] }
}

/** Wide, then narrow, then the list; the narrow form and the list have nothing to tighten. */
export const forms: ReadonlyArray<Fit.Form<Sequence>> = [
  { name: "wide", settings: () => ({ engine: "lanes", edgeLabels: "inline" }) },
  { name: "narrow", settings: () => ({ engine: "lanes", edgeLabels: "beside" }), tight: false },
  { name: "list", settings: () => ({ engine: "list" }), tight: false }
]

/** None: sequence lays out on tracks; `layout.engine` picks `lanes` or `list`. */
export const engines: ReadonlyArray<Layout.Engine> = []

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Sequence> = { name: "sequence", drawing, forms, engines }
