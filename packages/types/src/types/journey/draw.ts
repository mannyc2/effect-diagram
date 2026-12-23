/**
 * Journey: tasks in order, a card each with its actors under its name, in runs of sections (`sectioned`); past each
 * card a band of five steps with the task's score on it, the scores joined by the journey's line: higher for a better
 * one, or further right when the tasks run down. A score is ringed in the accent from 4 up, in danger from 2 down.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as D from "@effect-diagram/core/kit/Draw"
import * as K from "@effect-diagram/core/kit/Order"
import { sectioned, widthOf } from "@effect-diagram/core/kit/Sectioned"
import * as S from "@effect-diagram/core/kit/Sheet"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import type { Journey } from "./model.ts"

const collections = [{ key: "tasks", id: "id" }, { key: "sections", id: "id" }] as const

export const describe = ({ sections = [], tasks, title }: Journey): string => {
  const scores = Array.map(tasks, (t) => t.score)
  const actors = Array.dedupe(Array.flatMap(tasks, (t) => t.actors ?? []))
  const range = `, scored ${Number.ReducerMin.combineAll(scores)} to ${Number.ReducerMax.combineAll(scores)} of 5`
  return D.says({
    title,
    kind: "user journey",
    counts: [[tasks.length, "task", "tasks"]],
    within: sections.length > 0 ? [sections.length, "section", "sections"] : undefined,
    detail: `${scores.length === 0 ? "" : range}${actors.length === 0 ? "" : `, with ${D.listed(actors)}`}`,
    items: Array.map(tasks, (t) => t.name)
  })
}

/** A section with no tasks, and a score outside 1 to 5 (drawn at the nearer end). */
const lint = ({ sections, tasks }: Journey): ReadonlyArray<Problem.Problem> => [
  // keys
  ...K.unused(sections, tasks),
  ...Array.flatMap(tasks, ({ name, score }, i) => {
    if (Number.between(score, { minimum: 1, maximum: 5 })) return []
    const at = Part.pointer(["tasks", Part.keysOf(tasks, collections[0])[i] ?? "", "score"])
    const fix = [{ op: "replace" as const, path: at, value: score < 1 ? 1 : 5 }]
    return [Problem.make("journey/score", at, `${name} scores ${score}, outside 1 to 5`, { fix })]
  })
]

export const drawing: Diagram.Drawing<Journey> = (model, attempt) => {
  const s = S.sheet("journey", model, attempt, { honors: ["Order", "Size", "Gap"], collections })
  const { g, m } = s
  const { sections, tasks } = model
  const stacked = attempt.settings.direction === "TB"
  const gap = { x: (stacked ? 6 : 3) * g, y: 4 * g }
  const step = 5 * g
  const scores = Array.map(tasks, (t) => s.words(String(t.score), "caption"))
  const cw = Math.max(m.type.body.size, ...Array.map(scores, (c) => c.width)) + 2 * g
  const ch = Math.max(0, ...Array.map(scores, (c) => c.height)) + g
  const band = 4 * step + (stacked ? cw : ch)
  const who = Array.map(tasks, (t) => Array.join(t.actors ?? [], ", "))
  const room = stacked ? s.room - gap.x - band - 6 * g : Infinity
  const width = widthOf(s, Array.map(tasks, (t) => t.name), who, [8, room])
  const wide = width + 6 * g
  const keys = Part.keysOf(tasks, collections[0])
  const items = Array.map(tasks, (t, i) => {
    const name = s.words(t.name, "body", { weight: 600, width })
    const actors = s.words(who[i] || undefined, "caption", { width, fill: "text2" })
    const height = name.height + (actors.height === 0 ? 0 : g + actors.height) + 4 * g
    const past = stacked ? [band, 0] as const : [wide, band] as const
    return { part: `tasks/${keys[i]}`, section: t.section, name, actors, height, past }
  })
  const { at, ink, tall } = sectioned(s, items, sections, { gap, stacked, width: wide })
  const line = Array.flatMap(items, ({ actors, name, part, section }, i) => {
    const [x, y] = at(part)
    const [bx, by] = at(`${part}/past`)
    const cx = x + wide / 2
    const foot = y + tall - 2 * g
    const ring = { fill: "surface", strokeWidth: m.stroke.emphasis }
    s.rect(part, "box", [x, y, wide, tall], { ...ring, stroke: ink(section, i) }, { radius: m.radius.node })
    s.text(part, "", name, [cx, y + 2 * g], { anchor: "middle" })
    s.text(part, "actors", actors, [cx, foot - actors.height], { anchor: "middle" })
    const score = Number.clamp(tasks[i]?.score ?? 3, { minimum: 1, maximum: 5 })
    const [sx, sy] = stacked
      ? [bx + cw / 2 + (score - 1) * step, y + tall / 2]
      : [cx, by + ch / 2 + (5 - score) * step]
    const stroke = score >= 4 ? "accentLine" : score <= 2 ? "danger" : "border"
    const words = scores[i]
    const chip = { role: "decoration", radius: ch / 2 } as const
    s.rect(part, "score#box", [sx - cw / 2, sy - ch / 2, cw, ch], { ...ring, stroke }, chip)
    if (words) s.text(part, "score", words, [sx, sy - words.height / 2], { anchor: "middle" })
    return [sx, sy]
  })
  const edge = { stroke: "edge", strokeWidth: m.stroke.edge }
  if (tasks.length > 1) s.under.path(undefined, "line", D.poly(line), edge)
  return s.done(describe(model))
}

export const drawable: Diagram.Drawable<Journey> = {
  name: "journey",
  describe,
  drawing,
  forms: /*#__PURE__*/ K.wideNarrow(),
  engines: [],
  collections,
  lint: [lint]
}
