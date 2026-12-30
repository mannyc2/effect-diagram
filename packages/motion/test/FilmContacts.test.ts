/** `Film.inputsOn`: the contacts due on a film's frame, and what an earlier frame gripped. */
import * as Film from "@effect-diagram/motion/Film"
import * as Script from "@effect-diagram/motion/Script"
import * as Scene from "@effect-diagram/scene/Scene"
import { expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

const box: Scene.Scene = {
  ...Scene.empty(100, 100),
  marks: [{ _tag: "Ellipse", id: "a", role: "node", cx: 50, cy: 50, rx: 10, ry: 10 }]
}

it.effect("a film's frame has every contact due on it, in order, and what an earlier frame gripped", () =>
  Effect.gen(function*() {
    const contact = (frame: number, fact: Script.ContactFact) => ({
      fact,
      index: 0,
      time: Duration.zero,
      frame: Script.Frame.make(frame),
      point: { x: frame, y: 0 },
      force: 0
    })
    const pressed = Script.Pressed.make({ part: "p" })
    const film = Film.make({
      cast: [{
        name: "hand",
        duration: Duration.millis(200),
        moments: [],
        spans: [],
        contacts: [
          contact(2, pressed),
          contact(3, Script.Held.make({ part: "p" })),
          contact(3, pressed),
          contact(5, pressed),
          contact(7, Script.Dropped.make({ part: "p" })),
          contact(9, pressed)
        ],
        scene: () => Effect.succeed(box),
        point: () => Effect.succeedNone
      }],
      width: 100,
      height: 100
    })
    const due = yield* Effect.forEach(Array.range(0, 10), (i) => Film.inputsOn(film, i), { concurrency: 1 })
    expect(Array.map(due, (d) => d.cues.length)).toEqual([0, 0, 1, 2, 0, 1, 0, 1, 0, 1, 0])
    expect(Array.map(due[3]?.cues ?? [], (c) => c.fact._tag)).toEqual(["Held", "Pressed"])
    expect(Array.map(due, (d) => Option.isSome(d.move))).toEqual(
      Array.map(Array.range(0, 10), (i) => i > 3 && i <= 7)
    )
  }))
