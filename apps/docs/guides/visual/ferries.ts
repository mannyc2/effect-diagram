// A graphic placed by a scale: three ferries on a line of hours, drawn once for a phone and once for a desktop.
import { geist } from "effect-diagram/fonts/geist"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"

const FIRST = 7
const LAST = 13
const runs = [
  { ferry: "Alma", leaves: 7.5, lands: 9 },
  { ferry: "Brisa", leaves: 9.5, lands: 11 },
  { ferry: "Cora", leaves: 10, lands: 12.5 }
]

/** 7.5 as 7:30. */
const clock = (hour: number) => `${Math.floor(hour)}:${hour % 1 === 0 ? "00" : "30"}`

// The hours from 7 to 13 over a width: everything below is put down by `x`.
const hours = (width: number, everyHours: number) => {
  const x = (hour: number) => (hour - FIRST) / (LAST - FIRST) * width
  const top = (row: number) => 28 + row * 52
  const height = top(runs.length)
  return Visual.canvas([
    // A line for an hour, and the hour over it in the look's monospaced face, whose figures are all as wide.
    ...Array.flatMap(Array.range(0, (LAST - FIRST) / everyHours), (i) => {
      const at = x(FIRST + i * everyHours)
      return [
        Visual.line({ x: 0, y: 0 }, { x: 0, y: height - 20 }, { stroke: "grid" }).pipe(Visual.place({ x: at, y: 20 })),
        Visual.text(clock(FIRST + i * everyHours), { size: 12, font: "mono", fill: "text2" }).pipe(
          Visual.place({ x: at + 4, y: 0 })
        )
      ]
    }),
    // A crossing: a bar as long as it takes, its words on it. `place` puts a visual's top left corner.
    ...Array.map(runs, ({ ferry, lands, leaves }, row) =>
      Visual.zStack([
        Visual.rect({ width: x(lands) - x(leaves), height: 40, radius: 8, fill: "accentTint", stroke: "accentLine" }),
        Visual.text(`${ferry}\n${clock(leaves)}`, { size: 12, weight: 600, fill: "accentText", align: "middle" })
      ]).pipe(Visual.withId(ferry), Visual.place({ x: x(leaves), y: top(row) })))
  ])
}

// A scene has a title and a description, for readers who don't see it: the SVG's `<title>` and `<desc>`.
const drawn = (visual: Visual.Visual) =>
  Effect.map(
    Visual.compile(visual),
    Scene.modify(() => ({
      title: "Three ferries in a morning",
      description: "Alma crosses from 7:30 to 9:00, Brisa from 9:30 to 11:00, and Cora from 10:00 to 12:30."
    }))
  )

// Two drawings, each with the width of room it starts at. Both are pure data until they are written.
export const forms = Effect.all([
  Effect.map(drawn(Visual.pad(hours(302, 2), 8)), (scene) => ({ from: 0, scene })),
  Effect.map(drawn(Visual.pad(hours(672, 1), 8)), (scene) => ({ from: 728, scene }))
], { concurrency: 1 })

export const figure = Effect.map(forms, (drawings) => Svg.responsive(drawings, { scheme: "auto", font: geist }))
