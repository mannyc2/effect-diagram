/**
 * Timeline: periods in order, a box each in runs of sections (`sectioned`), an arrow of time past them and each
 * period's events stacked past the arrow on a spine: under it, or at its right when the periods run down.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as D from "@effect-diagram/core/kit/Draw"
import { sectioned, widthOf } from "@effect-diagram/core/kit/Sectioned"
import * as S from "@effect-diagram/core/kit/Sheet"
import * as Part from "@effect-diagram/doc/Part"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import type { Timeline } from "./model.ts"

const collections = [{ key: "periods", id: "id" }, { key: "sections", id: "id" }] as const

export const describe = ({ periods, sections = [], title }: Timeline): string => {
  const first = periods[0]?.name
  const last = periods.at(-1)?.name
  return D.says({
    title,
    kind: "timeline",
    counts: [[periods.length, "period", "periods"]],
    within: sections.length > 0 ? [sections.length, "section", "sections"] : undefined,
    detail: first === undefined ? "" : periods.length === 1 ? `, ${first}` : `, from ${first} to ${last}`
  })
}

export const drawing: Diagram.Drawing<Timeline> = (model, attempt) => {
  const s = S.sheet("timeline", model, attempt, { honors: ["Order", "Size", "Gap"], collections })
  const { g, m } = s
  const { periods, sections } = model
  const stacked = attempt.settings.direction === "TB"
  const gap = { x: (stacked ? 8 : 3) * g, y: (stacked ? 3 : 8) * g }
  const half = stacked ? (s.room - gap.x) / 2 - 6 * g : Infinity
  const events = Array.flatMap(periods, (p) => p.events ?? [])
  const width = widthOf(s, Array.map(periods, (p) => p.name), events, [10, half])
  const keys = Part.keysOf(periods, collections[0])
  const items = Array.map(periods, (p, i) => {
    const name = s.words(p.name, "body", { weight: 600, width })
    const events = Array.map(p.events ?? [], (e) => s.words(e, "caption", { width, fill: "text2" }))
    const deep = Number.sumAll(Array.map(events, (e) => e.height + 6 * g)) - 2 * g
    const past = events.length === 0 ? [0, 0] as const : [width + 6 * g, deep] as const
    return { part: `periods/${keys[i]}`, section: p.section, name, events, height: name.height + 4 * g, past }
  })
  const wide = width + 6 * g
  const { at, ink, made, tall } = sectioned(s, items, sections, { gap, stacked, width: wide })
  const chip = (
    part: string,
    name: string,
    [x, y, w, h]: D.Box,
    words: S.Words,
    stroke: string,
    strokeWidth: number,
    made: Scene.Made
  ) => {
    const fill = name === "" ? "surface" : "canvas"
    s.rect(part, name === "" ? "box" : `${name}#box`, [x, y, w, h], { fill, stroke, strokeWidth }, {
      radius: m.radius.node,
      made
    })
    s.text(part, name, words, [x + w / 2, y + (h - words.height) / 2], { anchor: "middle" })
  }
  let right = 0
  let foot = 0
  let top = Infinity
  Array.forEach(items, ({ events, name, part, section }, i) => {
    const [x, y] = at(part)
    const [ex, ey, , eh] = at(`${part}/past`)
    right = Math.max(right, x + wide)
    foot = Math.max(foot, y + tall, ey + eh)
    top = Math.min(top, y)
    chip(part, "", [x, y, wide, tall], name, ink(section, i), m.stroke.emphasis, made(section, i))
    const cy = y + Math.min(tall, (events[0]?.height ?? 0) + 4 * g) / 2
    const spine = stacked ? [x + wide, cy, ex, cy] : [x + wide / 2, y + tall, x + wide / 2, ey + eh]
    const thin = { stroke: "border", strokeWidth: m.stroke.grid }
    if (events.length > 0) s.under.path(part, "spine", D.poly(spine), thin)
    let ty = ey
    for (const [j, e] of events.entries()) {
      chip(part, `events/${j}`, [ex, ty, wide, e.height + 4 * g], e, "border", m.stroke.border, { of: "surface" })
      ty += e.height + 6 * g
    }
  })
  // The arrow of time: under the periods, or between them and their events.
  const [x, y] = at(items[0]?.part ?? "")
  const line: ReadonlyArray<S.At> = stacked
    ? [[x + wide + gap.x / 2, 0], [x + wide + gap.x / 2, foot + 4 * g]]
    : [[0, y + tall + gap.y / 2], [right + 4 * g, y + tall + gap.y / 2]]
  if (items.length > 0) s.under.arrow(undefined, "axis", line)
  return s.done()
}

export const drawable: Diagram.Drawable<Timeline> = {
  name: "timeline",
  describe,
  drawing,
  forms: /*#__PURE__*/ S.wideNarrow(),
  engines: [],
  collections,
  lint: [(model) => S.unused(model.sections, model.periods)]
}
