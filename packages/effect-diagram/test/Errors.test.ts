/**
 * What the library's errors say. An error's `message` is what a log, a test and an uncaught failure print, and what a
 * drawing that failed is reported with, so each says in it what went wrong (PAT-06).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Assets from "effect-diagram/Assets"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as Host from "effect-diagram/Host"
import * as Kernel from "effect-diagram/Kernel"
import * as Page from "effect-diagram/Page"
import * as Png from "effect-diagram/Png"
import * as Problem from "effect-diagram/Problem"
import * as Script from "effect-diagram/Script"
import * as Signal from "effect-diagram/Signal"
import * as Solver from "effect-diagram/Solver"
import * as Text from "effect-diagram/Text"
import { Flowchart, Model } from "effect-diagram/types/flowchart"
import * as Video from "effect-diagram/Video"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"

const wrong = Problem.make("wrong-value", "/nodes/a", "not a size", { severity: "error" })
const dangling = Problem.make("dangling-ref", "", "no part is called \"b\"", { severity: "error" })
const claimed = { reason: "Overconstrained", node: "a", dimensions: ["left", "width"] } as const

/** Each error, and what it says. */
const said: ReadonlyArray<readonly [error: Error, message: string]> = [
  [new Assets.AssetError({ href: "a.png", reason: "it answered 404" }), "a.png: it answered 404"],
  [new Text.FontError({ family: "Inter", reason: "no such file" }), "Inter: no such file"],
  [new Png.PngError({ reason: "scale must be positive" }), "scale must be positive"],
  [new Video.VideoError({ reason: "ffmpeg exited with 1" }), "ffmpeg exited with 1"],
  [new Kernel.BudgetExceeded({ over: 12, max: 10 }), "12 units of work, past the budget of 10"],
  // Every problem has a line, so none is hidden behind another.
  [
    new Problem.DiagramError({ reason: new Problem.Invalid({ problems: [wrong, dangling] }) }),
    "wrong-value at /nodes/a: not a size\ndangling-ref at /: no part is called \"b\""
  ],
  [
    new Problem.DiagramError({ reason: new Problem.Unreadable({ problems: [wrong] }) }),
    "wrong-value at /nodes/a: not a size"
  ],
  [
    new Problem.DiagramError({ reason: new Problem.TooLarge({ limit: "parts", max: 10, actual: 12 }) }),
    "12 parts, past the budget of 10"
  ],
  [new Diagram.DrawError({ reason: "LayoutFailed", diagram: "flowchart" }), "flowchart: its layout failed"],
  [
    new Diagram.DrawError({ reason: "BudgetExceeded", diagram: "flowchart", detail: "10" }),
    "flowchart: its layout ran past the units of work it was allowed: 10"
  ],
  [
    new Solver.LayoutError({ reason: "Unresolved", node: "a", dimensions: [], owners: ["r1"], detail: "no node" }),
    "Unresolved at \"a\": no node"
  ],
  [new Solver.LayoutError({ ...claimed, owners: ["r1", "r2"] }), "Overconstrained at \"a\": left, width by r1, r2"],
  [
    new Solver.LayoutError({ reason: "NotConverged", node: "a", dimensions: [], owners: [] }),
    "NotConverged at \"a\""
  ],
  [new Signal.SignalError({ reason: "InvalidFps", detail: "0/1" }), "InvalidFps: 0/1"],
  [new Signal.SignalError({ reason: "Cycle" }), "Cycle"],
  [new Host.HostError({ operation: "capture", reason: "no canvas" }), "the host's capture failed: no canvas"],
  [new Page.PageError({ reason: "the page is gone" }), "the page is gone"],
  [new Script.LiveError({ reason: "the line closed" }), "the line closed"],
  [new Script.UnknownPart({ part: "title" }), "the page has no part \"title\""],
  [new Script.UnknownPose({ pose: "wave" }), "the actor has no pose \"wave\""],
  [new Script.UnknownWay({ way: "fly" }), "the actor's manner has no way \"fly\""],
  [new Script.UnknownFact({ fact: "Sang" }), "the actor doesn't understand \"Sang\""],
  [new Script.Unreachable({ reason: "a state off the route" }), "a state off the route"],
  [new Script.InvalidState({ reason: "past the parts limit" }), "past the parts limit"],
  [new Drag.Unreachable({ reason: "12.5 px away" }), "12.5 px away"]
]

describe("Errors", () => {
  it.each(said)("%s", (error, message) => {
    expect(error.message).toBe(message)
  })

  it.effect("a drawing whose solver fails is reported with why it did", () =>
    Effect.gen(function*() {
      const down = Solver.Solver.of({
        capabilities: { honours: new Set(), interactive: false, incremental: false, deterministic: true },
        solve: () =>
          Effect.fail(
            new Solver.LayoutError({
              reason: "SolverFailed",
              node: "remote",
              dimensions: [],
              owners: [],
              detail: "the server is down"
            })
          )
      })
      const model = yield* Model.makeEffect({
        nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
        edges: [{ from: "a", to: "b" }]
      })
      const { problems } = yield* Diagram.drawTotal(Flowchart, model).pipe(
        Effect.provideService(Solver.Solver, down),
        Effect.provide(Text.layerBuiltin)
      )
      expect(Array.map(problems, (p) => p.message)).toEqual([
        "the flowchart drawing threw: SolverFailed at \"remote\": the server is down"
      ])
    }))
})
