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
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import * as D from "@effect-diagram/core/kit/Draw"
import * as K from "@effect-diagram/core/kit/Order"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { pictured } from "../flowchart/visual.ts"
import { layout } from "./layout.ts"
import { list } from "./list.ts"
import type { Sequence } from "./model.ts"
import { badge, end, fillOf, head, headOf, lineOf, type Pen, pen, tagged, tagLabelAt } from "./pen.ts"
import * as L from "./plan.ts"

/** Boxes and blocks, behind everything. */
const backdrop = (P: Pen, plan: L.Plan) => {
  const { marks, m } = P
  const border = { stroke: "border", strokeWidth: m.stroke.border }
  for (const b of plan.boxes) {
    const fill = P.tints.of(b.color, "subtle", `/boxes/${b.id}/color`)
    marks.push(D.rect(b.key, "group", `boxes/${b.id}`, [b.x, b.y, b.w, b.h], { fill, ...border }, m.radius.group))
  }
  for (const b of plan.boxes) {
    if (b.label === undefined) continue
    marks.push(K.text(`${b.key}.label`, `boxes/${b.id}`, "label", b.label, [b.x + b.w / 2, b.y + 8], "text", "middle"))
  }
  for (const f of plan.frames) {
    if (f.w <= 0) continue
    const outline = f.step.type === "rect" ? {} : { ...border, stroke: "accentLine" }
    marks.push(
      D.rect(f.key, "group", f.key, [f.x, f.y, f.w, f.h], { fill: fillOf(P, f.key, f.step, f.depth), ...outline }, 10)
    )
    for (const d of f.dividers) {
      const line = { fill: "none", stroke: "accentLine", strokeWidth: m.stroke.border, dash: [4, 3] }
      marks.push(D.path(d.key, "group", d.key, D.poly([f.x, d.y, f.x + f.w, d.y]), line))
    }
  }
}

/** Each frame's tag and each divider's, with the place of its top left. */
const tagsOf = (plan: L.Plan) =>
  Array.flatMap(plan.frames, (f) => {
    const own = f.tag === undefined ? [] : [{ key: f.key, o: { tag: f.tag, label: f.label }, y: f.y, filled: true }]
    const all = [...own, ...Array.map(f.dividers, (d) => ({ key: d.key, o: d, y: d.y, filled: false }))]
    return f.w <= 0 ? [] : Array.map(all, (t) => ({ ...t, at: [f.x + 16, t.y + 10] as const }))
  })

/** Lifelines and bars, in pieces where words cross them, and the crosses that end lifelines. */
const lanes = (P: Pen, plan: L.Plan) => {
  const { marks, m } = P
  const words: Array<D.Box> = []
  for (const p of plan.messages) {
    if (p.label && p.crosses) words.push([p.labelX, p.labelY, p.label.box.width, p.label.box.height])
  }
  for (const { o, at } of tagsOf(plan)) {
    if (o.label) words.push([...tagLabelAt(o, o.label, at), o.label.box.width, o.label.box.height])
  }
  const cuts = (x0: number, x1: number) =>
    Array.flatMap(words, ([x, y, w, h]) => (x - 3 < x1 && x + w + 3 > x0 ? [[y, y + h] as const] : []))
  const line = { fill: "none", stroke: "border", strokeWidth: m.stroke.edge }
  for (const c of plan.cols) {
    for (const [k, [a, b]] of K.pieces(c.lifeStart, c.lifeEnd, cuts(c.x, c.x)).entries()) {
      marks.push(D.path(`${c.key}.line${k === 0 ? "" : k + 1}`, "lane", c.key, D.poly([c.x, a, c.x, b]), line))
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
        ...D.rect(j === 0 ? id : `${id}.${j + 1}`, "lane", b.by, [b.x, y0, L.BAR, y1 - y0], paint, 2),
        ...parts
      })
    }
  }
  const cross = { fill: "none", stroke: "strong", strokeWidth: m.stroke.emphasis }
  for (const c of plan.cols) {
    if (c.destroyed === undefined) continue
    const [x, y] = [c.x, c.lifeEnd]
    marks.push(D.path(`${c.key}.end`, "lane", c.key, D.poly([x - 6, y - 6, x + 6, y + 6]), cross))
    marks.push(D.path(`${c.key}.end2`, "lane", c.key, D.poly([x + 6, y - 6, x - 6, y + 6]), cross))
  }
}

/** Where a line meets a lifeline: at it, or at the side of its bar `depth` deep that faces `side`. */
const edgeAt = (c: L.Col, depth: number, side: number) =>
  depth <= 0 ? c.x : side < 0 ? c.x - L.BAR / 2 : c.x + L.BAR / 2 + (depth - 1) * 4

/**
 * Where a message's line leaves and arrives: at a lifeline or its bar's side, at the edge of the head it creates,
 * or at a ring (`connect`); and which way it runs (a self-message's out to the right and back).
 */
const endsAt = (msg: L.MessagePlan, [ringFrom, ringTo]: readonly [boolean, boolean]) => {
  const { key, a, b } = msg
  const self = a === b
  const dir = self || b.x >= a.x ? 1 : -1
  const [y0, y1] = [msg.y, self ? msg.y + L.SELF_H : msg.y]
  const x0 = ringFrom ? a.x + dir * L.CENTRAL_R : edgeAt(a, msg.fromDepth, dir)
  const created = !self && b.created === key ? b.x - dir * (b.w / 2 + 1) : edgeAt(b, msg.toDepth, self ? 1 : -dir)
  const x1 = ringTo ? b.x + (self ? 1 : -dir) * L.CENTRAL_R : created
  return { self, dir, x0, x1, y0, y1 }
}

/** A message's line from `o` to `[x1, y1]`: straight, or a self-message's loop out to `out`, square or rounded. */
const route = (
  o: Array<number>,
  [x1, y0, y1, out]: readonly [number, number, number, number],
  self: boolean,
  square: boolean
) => {
  if (!self) D.lines(o, x1, y1)
  else if (square) D.lines(o, out, y0, out, y1, x1, y1)
  else {
    D.quarter(D.lines(o, out - 6, y0), out, y0 + 6, true)
    D.lines(D.quarter(D.lines(o, out, y1 - 6), out - 6, y1, false), x1, y1)
  }
}

/** Messages: lines with their heads at the lifeline or the bar's side; words over them, above everything else. */
const messages = (P: Pen, plan: L.Plan) => {
  const { look, settings } = P.context
  const square = settings.routes === "orthogonal" || settings.routes === "straight"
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
      P.marks.push(D.circle(`${key}.${k}`, "edge", key, cx, cy, L.CENTRAL_R, paint))
    }
    const { self, dir, x0: from, x1, y0, y1 } = endsAt(msg, [ringFrom, ringTo])
    if (ringFrom) ring(a.x, y0, "from")
    if (ringTo) ring(b.x, y1, "to")
    const bw = msg.number === undefined ? 0 : L.badgeWidth(P.context, P.fonts.number, msg.number)
    const out = Math.max(from, x1) + L.SELF_W + bw / 2
    if (msg.number !== undefined) badge(P, key, msg.number, bw, [from + (dir * bw) / 2, y0], msg.numberedBy)
    const x0 = from + dir * bw
    const o = [x0 + dir * cut(atFrom), y0]
    route(o, [self ? x1 + cut(atTo) : x1 - dir * cut(atTo), y0, y1, out], self, square)
    P.marks.push(D.path(key, "edge", key, o, lineOf(P, s)))
    if (h !== undefined && atTo) end(P, `${key}.head`, key, h, [x1, y1], self ? -1 : dir)
    if (h !== undefined && atFrom) end(P, `${key}.tail`, key, h, [x0, y0], self ? -1 : -dir)
    if (msg.label !== undefined) P.words.push(K.text(`${key}.label`, key, "label", msg.label, [msg.labelX, msg.labelY]))
  }
}

/** Each label the narrow form wrapped, as `wrapped`. */
const wrapped = (plan: L.Plan): Array<Problem.Problem> => {
  type Said = { at: string; what: string; label: K.Measured | undefined; asked: boolean | undefined; text?: string }
  const said: Array<Said> = [
    ...Array.map(plan.cols, (c) => ({
      at: `/${c.key}/label`,
      what: `the head of ${c.id}`,
      label: c.label,
      asked: c.element.wrap,
      text: c.element.label ?? c.id
    })),
    ...Array.map([...plan.messages, ...plan.notes], (x) => ({
      at: `/${x.key}/text`,
      what: `the ${x.step.type} ${String.slice(x.key, 6)}`,
      label: x.label,
      asked: x.step.wrap,
      text: x.step.text ?? ""
    })),
    ...Array.map(plan.frames, (f) => ({
      at: `/${f.key}/label`,
      what: `the label of ${String.slice(f.key, 6)}`,
      label: f.label,
      asked: false,
      text: f.step.label ?? ""
    }))
  ]
  return Array.flatMap(
    said,
    ({ at, what, label, asked, text = "" }) =>
      label === undefined || asked === true || label.box.lines.length <= String.split(text, "\n").length
        ? []
        : [Problem.make("wrapped", at, `${what} wraps to ${label.box.lines.length} lines to fit ${plan.width} px`)]
  )
}

/** Paints the lanes. */
const paint = (model: Sequence, context: Diagram.DrawEnv, plan: L.Plan, extra: ReadonlyArray<Problem.Problem>) => {
  const P = pen(context, [])
  const { marks, m } = P
  backdrop(P, plan)
  lanes(P, plan)
  for (const t of tagsOf(plan)) tagged(P, t.key, t.o, t.at, t.filled)
  messages(P, plan)
  // Notes over the lines; heads over the lines they start; then the words and the title.
  for (const n of plan.notes) {
    const card = { fill: "subtle", stroke: "border", strokeWidth: m.stroke.border }
    marks.push(D.rect(n.key, "note", n.key, [n.x, n.y, n.width, n.h], card, 4))
    marks.push(
      K.text(`${n.key}.label`, n.key, "label", n.label, [n.x + n.width / 2, n.y + L.NOTE_PAD], "text", "middle")
    )
  }
  for (const c of plan.cols) head(P, c, c.top, "")
  for (const c of plan.feet ? plan.cols : []) if (c.destroyed === undefined) head(P, c, plan.footTop, ".foot")
  marks.push(...P.words)
  if (plan.title) marks.push(K.text("title", undefined, "title", plan.title.label, [plan.title.x, plan.title.y]))
  const problems = [...extra, ...plan.problems, ...(plan.mode === "narrow" ? wrapped(plan) : []), ...P.tints.problems]
  const points = Record.fromEntries(Array.map(plan.cols, (c) => [c.key, { x: c.x, y: c.top + c.h / 2 }]))
  const description = model.description ?? describe(model)
  const more = { title: model.title, description, given: context.width, palette: P.tints.palette, points }
  // A participant is a node at the box the track solver gave its head, down its lifeline.
  const cols = new Map(Array.map(plan.cols, (c) => [c.key, c] as const))
  const boxes: K.Boxes = (part) => {
    const c = cols.get(part)
    return c === undefined ? undefined : { x: c.left, y: c.top, width: c.w, height: Math.max(c.h, c.lifeEnd - c.top) }
  }
  return K.scene("sequence", [plan.width, plan.height], marks, {
    ...more,
    engine: "lanes",
    problems,
    env: context,
    boxes
  })
}

// ---------------------------------------------------------------------------------------------------------------
// The members
// ---------------------------------------------------------------------------------------------------------------

/** Alt text: the title, who takes part, how many messages and blocks, and the first messages, by name. */
export const describe = (model: Sequence): string => {
  const names = Array.map(model.participants, (q) => q.label ?? q.id)
  // A reader hears the participants' names, as the drawing shows them, not their ids.
  const name = (id: string) =>
    Option.match(Array.findFirst(model.participants, (q) => q.id === id), {
      onNone: () => id,
      onSome: (q) => q.label ?? id
    })
  const messages = Array.filter(model.steps, (s): s is L.Message => s.type === "message")
  const blocks = Array.countBy(model.steps, (s) => L.BLOCKS.has(s.type))
  const first = Array.join(
    Array.map(
      messages.slice(0, 3),
      (s) => `${name(s.from)} to ${name(s.to)}${s.text === undefined ? "" : `: ${s.text}`}`
    ),
    "; "
  )
  const head = model.title === undefined ? "A sequence" : `${model.title}: a sequence`
  const between = `${D.counted(names.length, "participant", "participants")} (${Array.join(names, ", ")})`
  const among = `${D.counted(messages.length, "message", "messages")} between ${between}`
  const within = blocks > 0 ? ` in ${D.counted(blocks, "block", "blocks")}` : ""
  return `${head} of ${among}${within}${first === "" ? "" : `, starting: ${first}`}.`
}

/** The drawing's scene: lanes, else the list. */
const sceneOf = (model: Sequence, context: Diagram.DrawEnv): Scene.Scene => {
  const problems: Array<Problem.Problem> = []
  const engine = context.settings.engine ?? "lanes"
  if (engine !== "lanes" && engine !== "list") {
    const message = `sequence has no arrangement ${engine}; drawn as lanes`
    const fix = [{ op: "remove" as const, path: "/layout/engine" }]
    problems.push(Problem.make("unknown-engine", "/layout/engine", message, { expected: ["lanes", "list"], fix }))
  }
  if (engine === "list") return list(model, context, problems, model.description ?? describe(model))
  if (context.settings.edgeLabels === "notes") {
    const message = "sequence sets each message's words over its arrow, never as notes"
    problems.push(Problem.removable("unhonored", "/layout/edgeLabels", message))
  }
  const plan = layout(model, context, context.settings.edgeLabels === "beside" ? "narrow" : "wide")
  return paint(model, context, plan, problems)
}

/** The drawing, given as a visual (contract C1, D1's pilot): its parts bound to their keys (`../flowchart/visual.ts`). */
export const drawing: Diagram.Drawing<Sequence> = (model, context) =>
  pictured(Kernel.done(sceneOf(model, context)), context)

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
