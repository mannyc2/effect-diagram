/**
 * Parcel against the kit it is ported from, at ten frames recorded from the kit's own drawing: eight of the hero-v3
 * track (a fall with its mittens up, a poke turned 31°, a flip upside down, the box turned, a ride with the mouth
 * open, a spot with a mitten come round onto the face, a pound squashed flat and a stomp's hop) and two synthetic poses
 * that open the flaps, run the tape out, tip the box and switch the beam on, which the track never does. Each fixture
 * holds the frame's numbers in the kit's form, where its feet stood, turned and scaled, the hands the film recorded
 * (the track's frames), and the box on the page of each mark of the kit's it shows, of a set that covers the box,
 * its face, its postage, flaps and beam, and its mittens (benchmark/hero-v3/check-parcel/fixtures.ts wrote them). The
 * port, drawn at the same numbers and place, puts each of those marks within a pixel of the kit's box, and its side
 * points on the hands the film recorded.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Body from "../src/Body.ts"
import * as Parcel from "../src/Parcel.ts"
import f000 from "./fixtures/hero-v3-000.json" with { type: "json" }
import f127 from "./fixtures/hero-v3-127.json" with { type: "json" }
import f203 from "./fixtures/hero-v3-203.json" with { type: "json" }
import f229 from "./fixtures/hero-v3-229.json" with { type: "json" }
import f279 from "./fixtures/hero-v3-279.json" with { type: "json" }
import f335 from "./fixtures/hero-v3-335.json" with { type: "json" }
import f408 from "./fixtures/hero-v3-408.json" with { type: "json" }
import f561 from "./fixtures/hero-v3-561.json" with { type: "json" }
import s140 from "./fixtures/synthetic-140.json" with { type: "json" }
import s181 from "./fixtures/synthetic-181.json" with { type: "json" }

const Point = Schema.Struct({ x: Schema.Finite, y: Schema.Finite })

/** A frame as the kit drew it: its numbers, its place, the film's hands, and its marks' boxes (x0, y0, x1, y1). */
const Frame = Schema.Struct({
  source: Schema.Literals(["hero-v3", "synthetic"]),
  frame: Schema.Int,
  beat: Schema.String,
  feet: Point,
  turn: Schema.Finite,
  scale: Schema.Finite,
  pose: Body.KitNumbers,
  hands: Schema.optionalKey(Schema.Struct({ left: Point, right: Point })),
  marks: Schema.Record(Schema.String, Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite, Schema.Finite]))
})

const decodeFrame = Schema.decodeUnknownEffect(Frame)

const FRAMES = [f000, f127, f203, f229, f279, f335, f408, f561, s140, s181]

/** How far each side of a mark's box may lie from the kit's, in page px: the most is 0.42 (a palm). */
const WITHIN = 1

/** How far a side point may lie from the hand the film recorded (to the thousandth), in page px. */
const HANDS_WITHIN = 0.05

/** The port's id for a kit mark: a hand's marks are its mitten's, placed as `hands.left/palm`. */
const portId = (id: string): string => String.replace(id, /^hand\.(left|right)\./, "hands.$1/")

/** Whether a port mark draws the kit's: it has its id, or is a run of a path cut into several (`label.lines.0`). */
const draws = (kit: string) => (mark: Scene.Mark): boolean => {
  const id = portId(kit)
  return mark.id === id || (String.startsWith(mark.id, `${id}.`) && /^\d+$/.test(String.slice(mark.id, id.length + 1)))
}

describe("Parcel against the kit", () => {
  it.effect.each(FRAMES)("draws $source frame $frame ($beat) as the kit drew it", (raw) =>
    Effect.gen(function*() {
      const frame = yield* decodeFrame(raw)
      const place = { x: frame.feet.x, y: frame.feet.y, scale: frame.scale, rotate: frame.turn }
      const scene = Parcel.draw({ place, build: Body.build, numbers: frame.pose, look: "house", mittens: true })
      for (const [id, [x0, y0, x1, y1]] of Record.toEntries(frame.marks)) {
        const mine = Scene.filter(scene, draws(id))
        expect(mine.marks.length, id).toBeGreaterThan(0)
        const box = Scene.boundsOf(mine)
        const off = Math.max(
          Math.abs(box.x - x0),
          Math.abs(box.y - y0),
          Math.abs(box.x + box.width - x1),
          Math.abs(box.y + box.height - y1)
        )
        expect(off, id).toBeLessThanOrEqual(WITHIN)
      }
      if (frame.hands === undefined) return
      for (const side of ["left", "right"] as const) {
        const point = scene.points[`hands.${side}`]
        const film = frame.hands[side]
        expect(Math.hypot((point?.x ?? NaN) - film.x, (point?.y ?? NaN) - film.y), side).toBeLessThanOrEqual(
          HANDS_WITHIN
        )
      }
    }))

  it.effect("holds the flaps, the tape, the beam and the mittens to the kit's, among the rest", () =>
    Effect.gen(function*() {
      const frames = yield* Effect.forEach(FRAMES, (raw) => decodeFrame(raw), { concurrency: 1 })
      const shown = new Set(Array.flatMap(frames, (frame) => Record.keys(frame.marks)))
      for (const id of ["flap.left", "flap.right", "tape.strip", "beam.line", "hand.left.palm", "eye.left.pupil"]) {
        expect(shown.has(id), id).toBe(true)
      }
    }))
})
