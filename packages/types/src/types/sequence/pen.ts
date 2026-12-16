/**
 * Sequence, the pen: the marks every form draws with. A head by its kind (a card, a figure, a drum, a stack), a
 * line end by the look's arrow heads, a message's line, a block's tag and fill, a number's badge.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as D from "@effect-diagram/core/kit/Draw"
import * as K from "@effect-diagram/core/kit/Order"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as String from "effect/String"
import * as L from "./plan.ts"

export type Marks = Array<Scene.Mark>
export type Xy = readonly [number, number]
export type Head = { readonly d: string; readonly filled: boolean; readonly size: number }
export type Tag = { readonly tag: K.Measured; readonly label: K.Measured | undefined }
/** Where marks go: `marks` in order, `words` over everything; the look's sizes, the fonts, the tints. */
export type Pen =
  & { readonly marks: Marks; readonly words: Marks; readonly context: Diagram.DrawEnv; readonly m: Look.Metrics }
  & { readonly fonts: L.Fonts; readonly tints: ReturnType<typeof D.tinter> }

const OPEN = "M0 0L1 0.5L0 1"
const HALF = { top: "M0 0L1 0.5L0 0.5Z", bottom: "M0 1L1 0.5L0 0.5Z" }
const STICK = { top: "M0 0L1 0.5", bottom: "M0 1L1 0.5" }

export const pen = (context: Diagram.DrawEnv, words?: Marks): Pen => {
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
