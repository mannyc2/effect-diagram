/**
 * `Agent.animate`: a story of a diagram's states, or a motion over it, told in times: how long, which labels where, what
 * is wrong and when, and keyframes. A story's first state shows at once and rests 600 ms; each later one moves in, in 200
 * ms unless it says, and rests 600. A keyframe is where each ends, and halfway through what moves.
 */
import * as Agent from "@effect-diagram/agent/Agent"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Motion from "@effect-diagram/motion/Motion"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { Boxes, example, host, LINES } from "./boxes.ts"

const REF = expect.stringMatching(/^\S+$/)
/** A step that adds a box joined to the first. */
const step = (id: string) =>
  ({
    _tag: "Step",
    id,
    patch: [
      { op: "add", path: "/nodes/-", value: { id, label: "New" } },
      { op: "add", path: "/links/-", value: { from: "a", to: id } }
    ]
  }) as const
const pulse = { steps: [{ _tag: "Emphasis", targets: ["nodes/a"], preset: "pulse", duration: 400 }] } as const
const times = ({ frames = [] }: Agent.AnimateResult) => Array.map(frames, (f) => f.atMs)
/** How large an SVG draws the first box: 1 where no group of the motion's scales it. */
const scaleOf = (svg: string) => Number(/data-group="nodes\/a~[^"]*" transform="matrix\((\S+) /.exec(svg)?.[1] ?? "1")
/** The colours an SVG declares. */
const coloursOf = (svg: string) => /--ed-canvas:[^}]*/.exec(svg)?.[0]
const last = <A>(all: ReadonlyArray<A>) => Option.getOrUndefined(Array.last(all))

layer(host())("animate", (it) => {
  const story = [step("c"), {
    _tag: "Scenario",
    id: "back",
    patch: [],
    transition: { duration: 300 },
    hold: 100
  }] as const

  it.effect("plays a story: how long it is and where each state begins", () =>
    Effect.gen(function*() {
      const { ref } = yield* Agent.check({ diagram: LINES })
      expect(yield* Agent.animate({ diagram: LINES, story })).toEqual({
        ok: true,
        durationMs: 1800,
        labels: [{ name: "base", atMs: 0 }, { name: "c", atMs: 600 }, { name: "back", atMs: 1400 }],
        findings: [],
        problems: [],
        summary: "1800 ms, 3 labels, 0 findings",
        ref
      })
    }))

  it.effect("draws its keyframes where asked: each state at rest, and on its way in", () =>
    Effect.gen(function*() {
      const answer = yield* Agent.animate({ diagram: LINES, story, as: "frames" })
      expect(times(answer)).toEqual([0, 600, 700, 800, 1400, 1550, 1700, 1800])
      const says = Array.map(answer.frames ?? [], ({ svg }) => String.includes(">New</tspan>")(svg))
      expect(says[0]).toBe(false)
      expect([says[3], says[4]]).toEqual([true, true])
      expect(last(says)).toBe(false)
      expect(answer.frames?.[2]?.svg).not.toBe(answer.frames?.[3]?.svg)
    }))

  it.effect("draws no more than twelve, the first and the last among them", () =>
    Effect.gen(function*() {
      // Four steps have fourteen: 0 and 600, then 100, 200 and 800 ms after each step begins.
      const answer = yield* Agent.animate({
        diagram: LINES,
        story: Array.map(["c", "d", "e", "f"], step),
        as: "frames"
      })
      expect(times(answer)).toEqual([0, 600, 700, 1400, 1500, 1600, 2200, 2300, 2400, 3100, 3200, 3800])
    }))

  it.effect("sets a motion over the diagram, drawn and shown first", () =>
    Effect.gen(function*() {
      const answer = yield* Agent.animate({ diagram: LINES, motion: pulse, as: "frames" })
      expect(answer).toMatchObject({ ok: true, durationMs: 400, labels: [], findings: [], problems: [] })
      expect(times(answer)).toEqual([0, 200, 400])
      // A pulse is a tenth larger halfway, and ends where it began.
      expect(Array.map(answer.frames ?? [], (f) => scaleOf(f.svg))).toEqual([1, 1.1, 1])
    }))

  it.effect("draws keyframes in the scheme asked for", () =>
    Effect.gen(function*() {
      const first = (scheme: "light" | "dark") =>
        Effect.map(
          Agent.animate({ diagram: LINES, motion: pulse, as: "frames", scheme }),
          (a) => a.frames?.[0]?.svg ?? ""
        )
      const drawn = (scheme: "light" | "dark") =>
        Effect.map(Agent.draw({ diagram: LINES, as: "svg", scheme }), (d) => "svg" in d ? d.svg : "")
      const light = coloursOf(yield* first("light"))
      const dark = coloursOf(yield* first("dark"))
      expect(light).toBeDefined()
      expect(light).not.toBe(dark)
      expect([light, dark]).toEqual([coloursOf(yield* drawn("light")), coloursOf(yield* drawn("dark"))])
    }))

  it.effect("told neither, builds the diagram part by part", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.drawTotal(Boxes, example)
      const built = Motion.build(scene)
      const answer = yield* Agent.animate({ diagram: LINES, as: "frames" })
      expect(answer.durationMs).toBe(built.durationMs)
      expect(answer.frames?.[0]?.svg).not.toBe(last(answer.frames ?? [])?.svg)
      expect(last(times(answer))).toBe(built.durationMs)
    }))

  it.effect("says what the audit finds and when, and is not ok for it", () =>
    Effect.gen(function*() {
      // The label is 16 px, and 17.6 at the most as it pulses: under 20 from the start to the end.
      const at = (minText: number) => Agent.animate({ diagram: LINES, motion: pulse, minText })
      expect((yield* at(16)).findings).toEqual([])
      const small = yield* at(20)
      expect(small.ok).toBe(false)
      expect(small.findings).toMatchObject([{
        startMs: 0,
        endMs: 400,
        problem: { code: "small-text", at: "/nodes/a" }
      }])
      expect(small.problems).toEqual([])
      expect(small.summary).toMatch(/^400 ms, 0 labels, 1 finding: 0 errors, 1 warning \(first: /)
    }))

  it.effect("animates what can be kept of a diagram that is wrong, and is not ok for it", () =>
    Effect.gen(function*() {
      const links = [{ from: "a", to: "b" }, { from: "a", to: "zz" }]
      const answer = yield* Agent.animate({ diagram: { type: "boxes", model: { ...example, links } }, story: [] })
      const problems = [{ code: "dangling-ref", severity: "error", at: "/links/a->zz/to" }]
      expect(answer).toMatchObject({ ok: false, durationMs: 600, findings: [], problems })
      expect(answer.summary).toMatch(/^600 ms, 1 labels, 0 findings: 1 error, 0 warnings \(first: dangling-ref at /)
      // And so of a motion over it, and of a request that is refused besides.
      const diagram = { type: "boxes", model: { ...example, links } }
      expect(yield* Agent.animate({ diagram, motion: pulse })).toMatchObject({ ok: false, durationMs: 400, problems })
      const refused = yield* Agent.animate({ diagram, motion: { steps: [{ _tag: "Hold", duration: -100 }] } })
      expect(Array.map(refused.problems, (p) => p.at)).toEqual(["/links/a->zz/to", "/motion"])
    }))

  const refused: ReadonlyArray<
    readonly [string, Partial<Agent.AnimateParams>, at: string, message: RegExp]
  > = [
    ["a story and a motion at once", { story: [], motion: pulse }, "", /^give a story or a motion spec, not both$/],
    [
      "a story with a state its type does not read",
      {
        story: [{ _tag: "Layer", id: "x", model: { nodes: 1 } }]
      },
      "/story",
      /./
    ],
    ["a motion that goes back in time", { motion: { steps: [{ _tag: "Hold", duration: -100 }] } }, "/motion", /./]
  ]
  for (const [name, params, at, message] of refused) {
    it.effect(`refuses ${name}`, () =>
      Effect.gen(function*() {
        const answer = yield* Agent.animate({ diagram: LINES, ...params })
        expect(answer).toMatchObject({
          ok: false,
          durationMs: 0,
          labels: [],
          findings: [],
          problems: [{ code: "wrong-value", at }]
        })
        expect(answer.problems[0]?.message).toMatch(message)
        expect(answer.summary).toMatch(/^nothing animated: 1 error, 0 warnings \(first: wrong-value at /)
        // What was read is kept all the same, unless the request was never one.
        expect(answer.ref).toEqual(at === "" ? undefined : REF)
      }))
  }

  it.effect("looks at no more than 120 frames a second, whatever it is called with", () =>
    Effect.gen(function*() {
      const at = (fps: number) => Agent.animate({ diagram: LINES, motion: pulse, minText: 17.1, fps })
      const most = yield* at(120)
      // The label grows past 17.1 px at 96.5 ms: the 11th frame of 120 a second is the last to find it small.
      expect(most.findings[0]?.endMs).toBeCloseTo(11_000 / 120)
      expect(yield* at(1e9)).toEqual(most)
    }))
})
