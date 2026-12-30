/**
 * The agent's `animate` verb: a story of a diagram's states, or a motion spec over it, compiled and audited, with
 * keyframes when asked. Through RpcTest as the other verbs are, and through the Toolkit a model or MCP calls.
 */
import { expect, layer } from "@effect/vitest"
import * as Agent from "effect-diagram/Agent"
import * as Diagram from "effect-diagram/Diagram"
import { Flowchart } from "effect-diagram/types/flowchart"
import { mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as RpcTest from "effect/rpc/RpcTest"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { host } from "./host.ts"

const types = Diagram.register([flowchart])
const live = Agent.handlers.pipe(Layer.provideMerge(Layer.merge(host, types)))
const client = RpcTest.makeClient(Agent.Verbs)
const diagram = { type: "flowchart", model: Flowchart.guide.example }
const decode = Schema.decodeUnknownExit(Agent.AnimateParams)

layer(live)("Agent's animate verb", (it) => {
  it.effect("is a verb with a description, so the CLI and MCP offer it", () =>
    Effect.sync(() => {
      expect(Agent.descriptions.animate).toContain("motion")
      expect(Agent.toolkit.tools.animate.name).toBe("animate")
    }))

  it.effect("plays a story entry by entry: its labels, its length and its audit", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const answer = yield* verbs.animate({
        diagram,
        story: [
          { _tag: "Step", id: "more", patch: [{ op: "add", path: "/nodes/-", value: { id: "more", label: "More" } }] },
          { _tag: "Scenario", id: "else", patch: [], transition: { duration: 300 }, hold: 100 },
          { _tag: "Layer", id: "legend", model: { nodes: [{ id: "key", label: "Key" }], edges: [] } }
        ]
      })
      expect(Array.map(answer.labels, (l) => l.name)).toEqual(["base", "more", "else", "legend"])
      expect(answer.durationMs).toBeGreaterThan(0)
      expect(answer.ref).toBeDefined()
      expect(answer.frames).toBeUndefined()
      expect(answer.summary).toContain("4 labels")
    }))

  it.effect("sets a motion spec over the drawn diagram, and draws keyframes when asked", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const answer = yield* verbs.animate({
        diagram,
        motion: { steps: [{ _tag: "Emphasis", targets: ["nodes/check"], preset: "pulse", duration: 400 }] },
        as: "frames"
      })
      expect(answer.durationMs).toBeGreaterThanOrEqual(400)
      expect((answer.frames ?? []).length).toBeGreaterThan(0)
      expect(answer.frames?.[0]?.svg).toContain("<svg")
    }))

  it.effect("keyframes are at most twelve and always end on the animation's last moment", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      for (const steps of [5, 9, 13, 16]) {
        const story = Array.makeBy(steps, (i) => ({
          _tag: "Step" as const,
          id: `s${i}`,
          patch: [{ op: "add" as const, path: "/nodes/-", value: { id: `n${i}`, label: `N${i}` } }]
        }))
        const answer = yield* verbs.animate({ diagram, story, as: "frames" })
        const frames = answer.frames ?? []
        expect(frames.length, `${steps} steps`).toBeGreaterThan(0)
        expect(frames.length, `${steps} steps`).toBeLessThanOrEqual(12)
        expect(frames.at(-1)?.atMs, `${steps} steps`).toBe(answer.durationMs)
        expect(frames[0]?.atMs, `${steps} steps`).toBeLessThan(frames.at(-1)?.atMs ?? 0)
      }
    }))

  it.effect("with neither, builds the diagram part by part", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const answer = yield* verbs.animate({ diagram })
      expect(answer.durationMs).toBeGreaterThan(0)
    }))

  it.effect("refuses both at once, a spec that is no Motion.SpecSchema, and a story whose patch is no patch", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const both = yield* verbs.animate({ diagram, story: [], motion: { steps: [] } })
      expect(both.ok).toBe(false)
      expect(both.problems[0]?.code).toBe("wrong-value")
      // The spec is typed (Motion.SpecSchema): a request whose spec does not read is refused as it is read, and the
      // tool's answer says where.
      expect(Exit.isFailure(decode({ diagram, motion: { steps: "no" } }))).toBe(true)
      const tools = yield* Agent.toolkit.pipe(Effect.provide(Agent.toolkitLayer))
      const lines = "flowchart\ncheck \"Check\""
      const [bad] = yield* Stream.runCollect(
        yield* tools.handle("animate", { diagram: lines, motion: { steps: "no" } })
      )
      expect(bad?.result).toMatchObject({
        ok: false,
        problems: [{ code: "wrong-value", at: "/motion/steps" }]
      })
      const layer = yield* verbs.animate({ diagram, story: [{ _tag: "Layer", id: "x", model: { nodes: 1 } }] })
      expect(layer.ok).toBe(false)
      expect(layer.problems[0]?.at).toBe("/story")
    }))

  it.effect("refuses a spec with a key no step has, and names it as the error; one of the request's own is said beside", () =>
    Effect.gen(function*() {
      const tools = yield* Agent.toolkit.pipe(Effect.provide(Agent.toolkitLayer))
      const lines = "flowchart\ncheck \"Check\"\nship \"Ship\"\ncheck -> ship"
      const animated = (request: object) =>
        tools.handle("animate", { diagram: lines, ...request }).pipe(
          Effect.flatMap(Stream.runCollect),
          Effect.map((answers) => answers[0]?.result)
        )
      const hold = { _tag: "Hold", duration: 100 }
      const late = { steps: [hold, { ...hold, start: { _tag: "AtEnd", offsetMs: 500 } }] }
      expect(yield* animated({ motion: late, fsp: 10 })).toMatchObject({
        ok: false,
        problems: [
          { code: "unknown-field", severity: "warning", at: "/fsp" },
          {
            code: "unknown-field",
            severity: "error",
            at: "/motion/steps/1/start/offsetMs",
            expected: ["_tag", "offset"]
          }
        ],
        summary: expect.stringMatching(
          /^nothing animated: 1 error, 1 warning \(first: unknown-field at \/motion\/steps/
        )
      })
      expect(yield* animated({ motion: { steps: [hold] }, fsp: 10 })).toMatchObject({
        ok: true,
        durationMs: 100,
        problems: [{ code: "unknown-field", severity: "warning", at: "/fsp" }]
      })
    }))

  it.effect("a pulse previews mid-way too: keyframes at each clip's end and the middle of each that moves", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const answer = yield* verbs.animate({
        diagram,
        motion: { steps: [{ _tag: "Emphasis", targets: ["nodes/check"], preset: "pulse", duration: 400 }] },
        as: "frames"
      })
      // The diagram shown at 0 (a window of no length), then the pulse from 0 to 400: its middle, 200, and its end.
      const frames = answer.frames ?? []
      expect([answer.durationMs, Array.map(frames, (f) => f.atMs)]).toEqual([400, [0, 200, 400]])
      // At 200 the pulse is on: not the diagram at rest, as it is at 0 and at 400.
      expect(frames[1]?.svg).not.toBe(frames[2]?.svg)
    }))

  it.effect("the audit's rate is above 0 and at most 120 a second: a request past it is refused, a call capped", () =>
    Effect.gen(function*() {
      expect(Array.map([120, 1e9, 0], (fps) => Exit.isSuccess(decode({ diagram, fps })))).toEqual([true, false, false])
      // Called with no request to read, a rate past the cap samples at 120: 49 looks over 400 ms, not 4 × 10⁸.
      const motion: Agent.AnimateParams["motion"] = {
        steps: [{ _tag: "Emphasis", targets: ["nodes/check"], preset: "pulse", duration: 400 }]
      }
      const capped = yield* Agent.animate({ diagram, motion, fps: 1e9 })
      expect(capped).toEqual({ ...(yield* Agent.animate({ diagram, motion, fps: 120 })), ref: capped.ref })
    }))

  it.effect("refuses negative durations and delays cleanly without defecting", () =>
    Effect.gen(function*() {
      const badSpecs = [
        { steps: [{ _tag: "Hold" as const, duration: -100 }] },
        { steps: [{ _tag: "Reveal" as const, targets: ["nodes/check"], duration: 200, stagger: -50 }] },
        { steps: [{ _tag: "Parallel" as const, stagger: -20, steps: [{ _tag: "Hold" as const, duration: 100 }] }] },
        { steps: [], narration: [{ word: "go", time: -10 }] }
      ]
      for (const motion of badSpecs) {
        // Schema decode rejects negative durations/delays cleanly.
        expect(Exit.isFailure(decode({ diagram, motion }))).toBe(true)
      }
      // Calling Agent.animate directly (bypassing schema decode) returns a refused AnimateResult, never a defect.
      const negDuration = yield* Agent.animate({
        diagram,
        motion: { steps: [{ _tag: "Hold", duration: -100 }] }
      })
      expect(negDuration.ok).toBe(false)
      expect(negDuration.problems.length).toBeGreaterThan(0)
      expect(negDuration.problems[0]?.code).toBe("wrong-value")
      const negStagger = yield* Agent.animate({
        diagram,
        motion: { steps: [{ _tag: "Reveal", targets: ["nodes/check"], duration: 200, stagger: -50 }] }
      })
      expect(negStagger.ok).toBe(false)
      expect(negStagger.problems[0]?.code).toBe("wrong-value")
    }))
})
