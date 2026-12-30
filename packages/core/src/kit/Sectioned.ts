/**
 * What timeline and journey lay out: items in order, a card each, all as wide, in runs of sections, with what belongs
 * to each past its card. Wide, items run across under their sections' heads with what is theirs below; narrow, they
 * run down, a section's head across the row before its items, with what is theirs at the right. A section outlines
 * itself and its items in a categorical colour; without sections each item takes its own.
 */
import type * as Track from "@effect-diagram/layout/Track"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { runs as runsOf, type Sheet } from "./Sheet.ts"

type Size = readonly [width: number, height: number]
interface Item {
  readonly part: string
  readonly section: string | undefined
  readonly height: number
  readonly past: Size
}

/** The width of a card's words: the widest of them, from `least` to the look's wrap or `room`, in the body's em. */
export const widthOf = (
  { m, words }: Sheet,
  names: ReadonlyArray<string>,
  small: ReadonlyArray<string>,
  [least, room]: readonly [number, number]
) => {
  const em = m.type.body.size
  const widths = [
    ...Array.map(names, (t) => words(t, "body", { weight: 600 }).width),
    ...Array.map(small, (t) => words(t, "caption").width)
  ]
  return Math.max(6 * em, Math.min(m.label.wrap * em, room, Math.max(least * em, ...widths)))
}

/** Lays the items out and draws their sections' heads: each one's box (`<part>/past` what is past it) and colour. */
export const sectioned = (
  s: Sheet,
  items: ReadonlyArray<Item>,
  sections: ReadonlyArray<{ readonly id: string; readonly name: string }> = [],
  { gap, stacked, width }: { readonly gap: { x: number; y: number }; readonly stacked: boolean; readonly width: number }
) => {
  const { g, m } = s
  const past = Math.max(0, ...Array.map(items, (i) => i.past[0]))
  const tall = Math.max(0, ...Array.map(items, (i) => i.height))
  const runs = Array.map(runsOf(Array.map(items, (i) => i.section)), (r) => {
    const span = stacked ? width + gap.x + past : r.at.length * (width + gap.x) - gap.x
    const name = Option.getOrUndefined(Array.findFirst(sections, (x) => x.id === r.section))?.name ?? r.section
    return { ...r, name: s.words(name, "body", { weight: 600, width: span - 6 * g }) }
  })
  const head = Math.max(0, ...Array.map(runs, (r) => r.name.height)) + 4 * g
  const place = (id: string, along: string, across: string, [width, height]: Size): Track.Item => {
    const major = { on: along }
    const minor = { on: across }
    const at = stacked
      ? { x: minor, y: { ...major, side: "after" as const } }
      : { x: major, y: { ...minor, side: "after" as const } }
    return { id, width, height, ...at }
  }
  const lines = Array.flatMap(items, (it, i) => {
    const run = stacked ? Array.filter(runs, (r) => r.at[0] === i) : []
    return [...Array.map(run, (r) => r.line), it.part]
  })
  const at = s.solve(
    stacked ? { x: ["items", "past"], y: lines, gap } : { x: lines, y: ["heads", "items", "past"], gap },
    [
      ...Array.map(runs, (r) => {
        const first = items[r.at[0] ?? 0]?.part ?? ""
        return place(r.line, stacked ? r.line : first, stacked ? "items" : "heads", [0, head])
      }),
      ...Array.flatMap(items, (it) => [
        place(it.part, it.part, "items", [width, tall]),
        place(`${it.part}/past`, it.part, "past", it.past)
      ])
    ]
  )
  const ink = (section: string | undefined, i: number): string => {
    const own = Option.getOrElse(Array.findFirstIndex(sections, (x) => x.id === section), () => -1)
    const k = section === undefined && sections.length === 0 ? i : own
    return k < 0 ? "border" : `categorical.${k % 8}`
  }
  /** What a section's box, and an item's in it, is made of: the section's category, or a plain surface in none. */
  const made = (section: string | undefined, i: number) => {
    const of = ink(section, i)
    return { of: of === "border" ? "surface" : of }
  }
  for (const r of runs) {
    const xs = Array.map(r.at, (i) => at(items[i]?.part ?? "")[0])
    const left = Number.ReducerMin.combineAll(xs)
    const wide = (stacked ? gap.x + past : Number.ReducerMax.combineAll(xs) - left) + width
    const part = `sections/${r.section}`
    const y = at(r.line)[1]
    const paint = { fill: "subtle", stroke: ink(r.section, -1), strokeWidth: m.stroke.emphasis }
    const look = { role: "group", radius: m.radius.node, made: made(r.section, -1) } as const
    s.rect({ part, id: r.line }, "box", [left, y, wide, head], paint, look)
    s.text({ part, id: r.line }, "", r.name, [left + wide / 2, y + (head - r.name.height) / 2], { anchor: "middle" })
  }
  return { at, ink, made, tall }
}
