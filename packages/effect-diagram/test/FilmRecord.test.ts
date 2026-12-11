/**
 * `Film.record`'s order on a fake host (DESIGN-3 §15): for each frame, the frame shown, the contacts due on it
 * performed, then the page's time stepped to the frame's and the page captured. A page answers a press over the step,
 * so what it does with it is on the press's own frame. The order is the library's, so this holds for every host.
 */
import { expect, layer } from "@effect/vitest"
import * as Film from "effect-diagram/Film"
import * as HostTesting from "effect-diagram/HostTesting"
import * as Script from "effect-diagram/Script"
import * as Stage from "effect-diagram/Stage"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Rational from "effect/Rational"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { dot, rest, stage } from "./script-actor.ts"

/** A call as a word and its frame or time: "show 3", "perform copy", "step 100", "capture 3". */
const said = (call: HostTesting.Call): string => {
  switch (call._tag) {
    case "Hold":
      return "hold"
    case "Release":
      return "release"
    case "Show":
      return `show ${call.frame}`
    case "Capture":
      return `capture ${call.frame}`
    case "Step":
      return `step ${Math.round(call.time)}`
    case "Perform":
      return `perform ${"part" in call.contact.fact ? call.contact.fact.part : call.contact.fact._tag}`
    case "Move":
      return "move"
  }
}

layer(Stage.layerOf(stage))("Film.record", (it) => {
  it.effect("shows a frame, performs the contacts due on it, then steps the page's time to the frame's and captures", () =>
    Effect.gen(function*() {
      const line = yield* Script.plan(
        Script.make([
          Script.at(500, Script.Arrived.make({ on: "command" })),
          Script.at(1000, Script.Pressed.make({ part: "copy" }))
        ]),
        dot,
        { ...rest, x: 300, y: 200 }
      )
      expect(line.problems).toEqual([])
      const film = Film.make({ cast: [Film.cast(line, "dot")], width: 1280, height: 720 })
      const press = Option.getOrThrow(Array.findFirst(film.cues, (c) => c.fact._tag === "Pressed"))
      expect(press.frame).toBe(30)

      const host = yield* HostTesting.recorder()
      yield* Film.record(film).pipe(Stream.runDrain, Effect.provide(host.layer))
      const calls = Array.map(yield* host.calls, said)

      // The page's time is held first and let go last; every frame in between is shown, then stepped, then captured.
      const n = Film.length(film)
      expect([calls[0], calls[calls.length - 1]]).toEqual(["hold", "release"])
      const frames = Array.filter(calls, (c) => c !== "hold" && c !== "release" && !String.startsWith("perform")(c))
      expect(frames).toEqual(
        Array.flatMap(
          Array.range(0, n - 1),
          (i) => [`show ${i}`, `step ${Math.round((i * 1000) / 30)}`, `capture ${i}`]
        )
      )
      // The press goes after its frame is shown and before the page's time reaches it: the page answers it over the
      // step, on the press's own frame.
      const at = calls.indexOf("show 30")
      expect(calls.slice(at, at + 4)).toEqual(["show 30", "perform copy", "step 1000", "capture 30"])
    }).pipe(Effect.provideService(Script.FrameRate, Rational.makeUnsafe(30n, 1n))))
})
