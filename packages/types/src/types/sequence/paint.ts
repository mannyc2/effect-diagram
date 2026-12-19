/**
 * Sequence's painting. The pen: the marks every form draws with. A head by its kind (a card, a figure, a drum, a
 * stack), a line end by the look's arrow heads, a message's line, a block's tag and fill, a number's badge. Then the
 * list form (`list`): the rail, a message list. Who sends to whom over each message's words, notes as cards, blocks as
 * indented bands; what the list cannot draw is said.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as D from "@effect-diagram/core/kit/Draw"
import * as K from "@effect-diagram/core/kit/Order"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as String from "effect/String"
import type { Sequence } from "./model.ts"
import * as L from "./plan.ts"

export type Marks = Array<Scene.Mark>
export type Xy = readonly [number, number]
export type Head = { readonly d: string; readonly filled: boolean; readonly size: number }
export type Tag = { readonly tag: K.Measured; readonly label: K.Measured | undefined }
/** Where marks go: `marks` in order, `words` over everything; the look's sizes, the fonts, the tints. */
export type Pen =
  & { readonly marks: Marks; readonly words: Marks; readonly context: Diagram.DrawAttempt; readonly m: Look.Metrics }
  & { readonly fonts: L.Fonts; readonly tints: ReturnType<typeof D.tinter> }

const OPEN = "M0 0L1 0.5L0 1"
const HALF = { top: "M0 0L1 0.5L0 0.5Z", bottom: "M0 1L1 0.5L0 0.5Z" }
const STICK = { top: "M0 0L1 0.5", bottom: "M0 1L1 0.5" }

export const pen = (context: Diagram.DrawAttempt, words?: Marks): Pen => {
  const marks: Marks = []
  const m = context.look.metrics
  return { marks, words: words ?? marks, context, m, fonts: L.fontsOf(m), tints: D.tinter(context.look) }
}

/** A line end: the unit path laid along (ux, 0) with its tip at `tip`. */
export const end = (P: Pen, id: string, part: string, h: Head, [tx, ty]: Xy, ux: number) =>
  Array.forEach(D.unitPath(h.d), (sub, j) => {
    const pts: Array<number> = []
    for (let i = 0; i + 1 < sub.points.length; i += 2) {
      const a = sub.points[i] ?? 0
      const c = sub.points[i + 1] ?? 0
      pts.push(tx - ux * h.size * (1 - a), ty + ux * h.size * (c - 0.5))
    }
    const paint = h.filled ? { fill: "edge" } : { fill: "none", stroke: "edge", strokeWidth: P.m.stroke.edge }
    P.marks.push(D.path(j === 0 ? id : `${id}${j}`, "edge", part, pts, paint, sub.closed))
  })

/** A message's head: its path data, whether it is filled, and its length along the line. */
export const headOf = (look: Look.Look, step: L.Message): Head | undefined => {
  const side = step.side ?? "top"
  const sw = look.metrics.stroke.edge
  const arrow = look.markers["arrow"]
  const cross = look.markers["cross"]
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

export const lineOf = (P: Pen, s: L.Message) => {
  const dash = Array.map(
    Option.getOrElse(String.match(P.context.look.light.dash.reply, /[\d.]+/g), () => ["5", "4"]),
    Number
  )
  return { fill: "none", stroke: "edge", strokeWidth: P.m.stroke.edge, ...(s.line === "dotted" ? { dash } : {}) }
}

/** A drum's outline and its lid: a database standing up, or a queue on its side. */
export const drum = (x: number, y: number, w: number, h: number, c: number, side: boolean) => {
  if (!side) {
    const o = D.lines([x, y + c], x, y + h - c)
    D.quarter(D.quarter(o, x + w / 2, y + h, false), x + w, y + h - c, true)
    D.quarter(D.quarter(D.lines(o, x + w, y + c), x + w / 2, y, false), x, y + c, true)
    return [o, D.quarter(D.quarter([x, y + c], x + w / 2, y + 2 * c, false), x + w, y + c, true)] as const
  }
  const o = D.lines([x + c, y], x + w - c, y)
  D.quarter(D.quarter(o, x + w, y + h / 2, true), x + w - c, y + h, false)
  D.quarter(D.quarter(D.lines(o, x + c, y + h), x, y + h / 2, true), x + c, y, false)
  return [o, D.quarter(D.quarter([x + w - c, y], x + w - 2 * c, y + h / 2, true), x + w - c, y + h, false)] as const
}

/** A head: its card, figure or drum, and its label, with `top` its top edge. Feet are heads drawn again below. */
export const head = (P: Pen, c: L.Col, top: number, suffix: string) => {
  const { marks, m } = P
  const id = `${c.key}${suffix}`
  const x = c.left
  const w = c.w
  const h = c.h
  const cx = c.left + c.w / 2
  const card = { fill: "surface", stroke: "border", strokeWidth: m.stroke.border }
  const line = { fill: "none", stroke: "edge", strokeWidth: m.stroke.edge }
  const label = (at: Xy) => marks.push(K.text(`${id}.label`, c.key, "label", c.label, at, "text", "middle"))
  const middle = (lx: number, dy = 0) => label([lx, top + (h + dy - c.label.box.height) / 2])
  const stroke = (k: string, ...pts: Array<number>) =>
    marks.push(D.path(`${id}.${k}`, "node", c.key, D.poly(pts), line))
  const figure = (ry: number, r: number, gx = cx) => {
    marks.push(D.rect(id, "node", c.key, [x, top, w, h], { fill: "canvas", opacity: 0 }))
    label([cx, top + L.GLYPH + L.GLYPH_GAP])
    marks.push(D.circle(`${id}.face`, "node", c.key, gx, top + ry, r, { ...line, fill: "surface" }))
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
    marks.push(D.path(id, "node", c.key, o, card, true), D.path(`${id}.lid`, "node", c.key, lid, card))
    if (c.kind === "queue") middle(cx - L.CAP / 2)
    else middle(cx, L.CAP)
  } else if (c.kind === "collections") {
    const s = L.STACK
    const r = m.radius.node
    marks.push(D.rect(`${id}.back`, "node", c.key, [x + s, top, w - s, h - s], card, r))
    marks.push(D.rect(id, "node", c.key, [x, top + s, w - s, h - s], card, r))
    label([x + (w - s) / 2, top + s + (h - s - c.label.box.height) / 2])
  } else {
    marks.push(D.rect(id, "node", c.key, [x, top, w, h], card, m.radius.node))
    middle(cx)
  }
}

/** Where a block's words sit, right of its tag. */
export const tagLabelAt = (
  o: Tag,
  label: K.Measured,
  [x, top]: Xy
): Xy => [x + o.tag.box.width + 2 * L.TAG_PAD + 8, top + Math.min(0, (L.TAG_H - label.box.height) / 2)]

/** A filled tag (a block's kind) or an outlined one (a branch's); its label goes with the words. */
export const tagged = (P: Pen, key: string, o: Tag, at: Xy, filled: boolean) => {
  const [x, top] = at
  const tw = o.tag.box.width + 2 * L.TAG_PAD
  const paint = filled ? { fill: "accent" } : { fill: "surface", stroke: "accentLine", strokeWidth: P.m.stroke.border }
  P.marks.push(D.rect(`${key}.tag`, "label", key, [x, top, tw, L.TAG_H], paint, L.TAG_H / 2))
  const tagAt: Xy = [x + tw / 2, top + (L.TAG_H - o.tag.box.height) / 2]
  P.marks.push(K.text(`${key}.tag.label`, key, "label", o.tag, tagAt, filled ? "textOnAccent" : "accentText", "middle"))
  if (o.label !== undefined) {
    P.words.push(K.text(`${key}.label`, key, "label", o.label, tagLabelAt(o, o.label, at), "accentText"))
  }
}

/** A number in a pill, `w` wide, centred on `at`: the pill is the message's, the digits the autonumber step's. */
export const badge = (P: Pen, key: string, number: string, w: number, [cx, cy]: Xy, by = key) => {
  const box = [cx - w / 2, cy - L.BADGE_H / 2, w, L.BADGE_H] as const
  P.marks.push(D.rect(`${key}.number`, "label", key, box, { fill: "strong" }, L.BADGE_H / 2))
  const digits = { box: P.context.measure({ text: number, font: P.fonts.number }), font: P.fonts.number }
  P.marks.push(K.text(`${key}.number.label`, by, "label", digits, [cx, cy - digits.box.height / 2], "canvas", "middle"))
}

export const fillOf = (P: Pen, key: string, step: L.Block, depth: number) =>
  step.type === "rect" ? P.tints.of(step.color, "accentTint", `/${key}/color`) : depth % 2 ? "subtle" : "accentTint"

type Band = { readonly key: string; readonly step: L.Block; readonly top: number; readonly depth: number }
/** Vertical cursor for stacking rows in the list rail. */
const vstack = (y: number) => ({
  at: () => y,
  put: (h: number, gap = 0) => {
    const top = y
    y += h + gap
    return top
  },
  gap: (d: number) => void (y += d),
  to: (next: number) => void (y = next)
})
/** The list's working state: the pen, the room, vertical cursor, the open bands. */
type Rail =
  & Pen
  & { readonly room: number; readonly margin: number; readonly under: Marks; readonly over: Array<() => void> }
  & {
    readonly problems: Array<Problem.Problem>
    readonly name: (id: string) => string
    readonly v: ReturnType<typeof vstack>
  }
  & { readonly open: Array<Band> }

const indent = (R: Rail) => R.margin + R.open.length * 12
const inner = (R: Rail) => R.room - 2 * R.margin - 2 * R.open.length * 12
const measure = (R: Rail, text: string, font: Text.Font, maxWidth: number): K.Measured => ({
  box: R.context.measure({ text, font, maxWidth: Math.max(40, maxWidth) }),
  font
})
const say = (R: Rail, code: Problem.Problem["code"], at: string, message: string) =>
  void R.problems.push(Problem.make(code, at, message))

const closeBand = (R: Rail, b: Band) => {
  const outline = b.step.type === "rect" ? {} : { stroke: "accentLine", strokeWidth: R.m.stroke.border }
  const box = [R.margin + b.depth * 12, b.top, R.room - 2 * R.margin - 2 * b.depth * 12, R.v.at() - 8 - b.top] as const
  R.under.push(D.rect(b.key, "group", b.key, box, { fill: fillOf(R, b.key, b.step, b.depth), ...outline }, 10))
  R.v.gap(12)
}

/** Who takes part: chips that wrap like words, a box's label before its chips. */
const chips = (R: Rail, model: Sequence, people: ReadonlyArray<L.Participant>) => {
  const flow = D.flowWrap(R.margin, R.v.at(), R.room - 2 * R.margin, 8, 8)
  const used = L.usedOf(model)
  const hidden = (q: L.Participant) => model.options?.hideUnused === true && !used.has(q.id)
  for (const q of Array.filter(people, hidden)) {
    say(R, "omitted", `/participants/${q.id}`, `${q.id} takes part in no step and is left out (hideUnused)`)
  }
  const shown = Array.filter(people, (q) => !hidden(q))
  R.problems.push(...L.emptyBoxes(model, shown))
  let inBox: string | undefined
  for (const q of shown) {
    const b = q.box === undefined || q.box === inBox
      ? undefined
      : Option.getOrUndefined(Array.findFirst(model.boxes ?? [], (v) => v.id === q.box))
    if (b?.label !== undefined && b.label !== "") {
      const t = measure(R, b.label, R.fonts.caption, R.room - 2 * R.margin)
      const [bx, by] = flow.place(t.box.width, 28)
      R.marks.push(
        K.text(`boxes/${b.id}.label`, `boxes/${b.id}`, "label", t, [bx, by + (28 - t.box.height) / 2], "text2")
      )
    }
    inBox = q.box
    const t = measure(R, q.label ?? q.id, R.fonts.head, R.room - 2 * R.margin - 20)
    const w = t.box.width + 20
    const h = t.box.height + 8
    const [cx, cy] = flow.place(w, h)
    const key = `participants/${q.id}`
    const card = { fill: "surface", stroke: "border", strokeWidth: R.m.stroke.border }
    // A box with no label of its own is drawn as its members' chips.
    const boxed = Array.some(model.boxes ?? [], (v) => v.id === q.box) ? { parts: [`boxes/${q.box}`] } : {}
    R.marks.push({ ...D.rect(key, "node", key, [cx, cy, w, h], card, R.m.radius.node), ...boxed })
    R.marks.push(K.text(`${key}.label`, key, "label", t, [cx + w / 2, cy + 4], "text", "middle"))
  }
  R.v.to(flow.bottom() + 20)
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
  return (s.from === s.to ? "itself" : R.name(s.to)) + (also.length > 0 ? ` · ${Array.join(also, ", ")}` : "")
}

/** One message: its number, who sends, a short arrow, to whom (and what it starts or ends), then its words. */
const railMessage = (
  R: Rail,
  s: L.Message,
  key: string,
  numbered: { number: string; by?: string | undefined } | undefined
) => {
  const y = R.v.at()
  let cx = indent(R)
  if (numbered !== undefined) {
    const w = L.badgeWidth(R.context, R.fonts.number, numbered.number)
    badge(R, key, numbered.number, w, [cx + w / 2, y + L.BADGE_H / 2], numbered.by)
    cx += w + 6
  }
  const from = measure(R, R.name(s.from), R.fonts.caption, inner(R))
  R.marks.push(K.text(`${key}.sender`, key, "label", from, [cx, y + 2], "text2"))
  cx += from.box.width + 6
  const self = s.from === s.to
  const aw = self ? 20 : 28
  const ay = y + 10
  const h = headOf(R.context.look, s)
  const ends = s.ends ?? "receiver"
  const o = self ? D.lines([cx, ay - 4], cx + aw - 4, ay - 4) : D.lines([cx, ay], cx + aw, ay)
  if (self) D.lines(D.quarter(D.quarter(o, cx + aw, ay, true), cx + aw - 4, ay + 4, false), cx, ay + 4)
  R.marks.push(D.path(key, "edge", key, o, lineOf(R, s)))
  if (h !== undefined && ends !== "sender") {
    end(R, `${key}.head`, key, h, self ? [cx, ay + 4] : [cx + aw, ay], self ? -1 : 1)
  }
  if (h !== undefined && ends !== "receiver") end(R, `${key}.tail`, key, h, [cx, self ? ay - 4 : ay], -1)
  cx += aw + 6
  const to = measure(R, doings(R, s), R.fonts.caption, Math.max(60, indent(R) + inner(R) - cx))
  R.marks.push(K.text(`${key}.receiver`, key, "label", to, [cx, y + 2], "text2"))
  R.v.gap(Math.max(L.BADGE_H, to.box.height + 4) + 2)
  if (s.text !== undefined && s.text !== "") {
    const t = measure(R, s.text, s.line === "dotted" ? R.fonts.reply : R.fonts.request, inner(R))
    R.marks.push(K.text(`${key}.label`, key, "label", t, [indent(R), R.v.put(t.box.height)]))
  }
  R.v.gap(14)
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
  const top = R.v.put(h, 14)
  const card = { fill: "subtle", stroke: "border", strokeWidth: R.m.stroke.border }
  R.marks.push(D.rect(key, "note", key, [indent(R), top, inner(R), h], card, 4))
  R.marks.push(K.text(`${key}.caption`, key, "label", cap, [indent(R) + pad, top + L.NOTE_PAD], "text2"))
  R.marks.push(K.text(`${key}.label`, key, "label", t, [indent(R) + pad, top + L.NOTE_PAD + cap.box.height + 2]))
}

/** A block's tag, or a branch's divider and tag, over its band (drawn after the bands). */
const railTag = (R: Rail, key: string, kind: string, text: string | undefined, depth: number, top: number) => {
  const w = R.room - 2 * R.margin - 2 * depth * 12
  const tag = measure(R, kind, R.fonts.tag, 200)
  const wrap = w - tag.box.width - 2 * L.TAG_PAD - 40
  const label = text === undefined || text === "" ? undefined : measure(R, text, R.fonts.frame, wrap)
  const left = R.margin + depth * 12
  const filled = L.BLOCKS.has(kind)
  R.over.push(() => {
    const line = { fill: "none", stroke: "accentLine", strokeWidth: R.m.stroke.border, dash: [4, 3] }
    if (!filled) R.marks.push(D.path(key, "group", key, D.poly([left, top, left + w, top]), line))
    tagged(R, key, { tag, label }, [left + 12, top + 10], filled)
  })
  R.v.to(top + 10 + Math.max(L.TAG_H, label?.box.height ?? 0) + 14)
}

const railStep = (R: Rail, s: Exclude<Sequence["steps"][number], L.Message>, key: string) => {
  if (s.type === "note") return railNote(R, s, key)
  if ("participant" in s) {
    const t = measure(R, `${s.type} ${R.name(s.participant)}`, R.fonts.caption, inner(R))
    R.marks.push(K.text(`${key}.label`, key, "label", t, [indent(R), R.v.put(t.box.height, 10)], "text2"))
  } else if (L.isBlock(s)) {
    const depth = R.open.length
    const top = R.v.at()
    R.open.push({ key, step: s, top, depth })
    if (s.type === "rect") R.v.gap(12)
    else railTag(R, key, s.type, s.label, depth, top)
  } else if (s.type !== "autonumber") {
    const f = R.open.at(-1)
    if (f !== undefined) return railTag(R, key, s.type, s.label, f.depth, R.v.at() - 6)
    say(R, "omitted", `/${key}`, `the ${s.type} ${String.slice(key, 6)} is in no block; it is not drawn`)
  }
}

/** One message per row: who sends to whom over its words, notes as cards, blocks as indented bands. */
export const list = (
  model: Sequence,
  context: Diagram.DrawAttempt,
  extra: ReadonlyArray<Problem.Problem>,
  description: string
): ReturnType<typeof K.scene> => {
  const m = context.look.metrics
  const room = context.width ?? 560
  const people = new Map<string, L.Participant>()
  for (const q of model.participants) if (!people.has(q.id)) people.set(q.id, q)
  const margin = D.marginOf(m, room, true)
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
    v: vstack(margin)
  }
  if (model.title !== undefined && model.title !== "") {
    const t = measure(R, model.title, R.fonts.title, room - 2 * margin)
    R.marks.push(K.text("title", undefined, "title", t, [margin, R.v.put(t.box.height, 16)]))
  }
  chips(R, model, [...people.values()])
  const keys = Part.keysOf(model.steps, L.STEPS)
  const nums = L.numbering(model, keys)
  R.problems.push(...nums.problems)
  L.walkSteps(model.steps, keys, R.open, (b) => closeBand(R, b), (s, i, key) => {
    if (s.type === "message") railMessage(R, s, key, nums.of.get(i))
    else railStep(R, s, key)
  })
  const before = R.marks.length
  for (const f of R.over) f()
  const tags = R.marks.splice(before)
  if (Array.some(model.steps, (s) => s.type === "message" && s.connect !== undefined)) {
    say(R, "omitted", "/steps", "the list form does not draw where a message meets the outside (central connections)")
  }
  Array.forEach(context.settings.rules ?? [], (r, i) => {
    R.problems.push(Problem.removable("unhonored", Layout.ruleAt(i), `the list form does not honour ${r._tag}`))
  })
  if (model.options?.mirror === true) {
    say(R, "omitted", "/options/mirror", "the list form does not repeat the heads at the foot")
  }
  const more = { title: model.title, description, given: context.width, palette: R.tints.palette, engine: "list" }
  const marks = [...R.under.reverse(), ...tags, ...R.marks]
  return K.scene("sequence", [room, R.v.at() + margin - 14], marks, {
    ...more,
    problems: [...R.problems, ...R.tints.problems],
    env: context
  })
}
