/**
 * A score folded onto its timeline one cue at a time, as a scene's model track folds it (`Score.extend`): over the
 * score laws' random scores of every type, it is the score resolved whole, its problems in another order. Their cues
 * wait on the one before or start on a word or a time, each once the one before it ends, so each is folded on from the
 * last change. Written shuffled or with the first last, a cue waits on a name no cue has yet, which resolves the score
 * again; and written at their times with no names, as a model track has them, shuffled, a cue may start before one
 * written ahead of it, which does too. A cue folded on from the last change draws only the moment it leaves.
 */
import { describe, expect, it } from "@effect/vitest"
import { type Problem, Type } from "effect-diagram"
import { Drag } from "effect-diagram/drag"
import { type Cue, Score } from "effect-diagram/score"
import { Flowchart } from "effect-diagram/types"
import { NAMES, typeOf } from "./reading.ts"
import { Run, scoreOf } from "./scores.ts"
import { MODELS, SEEDS } from "./states.ts"

/** What a timeline says, its readers aside and its problems in one order. */
const said = (timeline: Score.Timeline) => ({
  first: timeline.first,
  changes: timeline.changes,
  duration: timeline.duration,
  points: timeline.points,
  problems: [...timeline.problems].sort((a: Problem.Problem, b: Problem.Problem) => `${a.path} ${a.code} ${a.what}`.localeCompare(`${b.path} ${b.code} ${b.what}`))
})

const MODEL: Flowchart.Model = { title: "Paying for postage", nodes: [{ id: "maya", label: "Maya" }, { id: "usps", label: "Postal Service" }], edges: [{ from: "maya", to: "usps" }] }

/** The cues in an order a seed picks. */
const shuffled = <A>(all: ReadonlyArray<A>, seed: number): ReadonlyArray<A> => {
  const out = [...all]
  let s = seed + 1
  for (let at = out.length - 1; at > 0; at -= 1) {
    s = (s * 16807) % 2147483647
    const other = s % (at + 1)
    ;[out[at], out[other]] = [out[other] as A, out[at] as A]
  }
  return out
}

describe("a score folded onto its timeline one cue at a time", () => {
  describe.each(NAMES)("%s", (name) => {
    const module = typeOf(name)
    const seeds = [...(SEEDS.get(name) ?? []), ...(MODELS.get(name) ?? [])]
    it.prop("is the score resolved whole, its cues as written, shuffled, and with the first last", { run: Run }, ({ run }) => {
      const start = seeds[run.seed % seeds.length]
      if (start === undefined) throw new Error(`No ${name} state reads and checks`)
      const { score } = scoreOf(module, start, run)
      const options = { drag: Drag.performer(Drag.of(module)) }
      const [head, ...rest] = score.cues
      const timed = Score.resolve(module, score, options).changes.map(({ cue: { id: _id, ...cue }, start, end }): Cue.Cue =>
        cue._tag === "Follow" ? { ...cue, at: { ms: start }, until: { ms: end } } : { ...cue, at: { ms: start }, align: "starts", duration: end - start }
      )
      const orders = [score.cues, shuffled(score.cues, run.seed), head === undefined ? [] : [...rest, head], shuffled(timed, run.seed)]
      for (const cues of orders) {
        const folded = cues.reduce((timeline, cue) => Score.extend(module, timeline, cue, options), Score.resolve(module, { ...score, cues: [] }, options))
        expect(said(folded)).toEqual(said(Score.resolve(module, { ...score, cues }, options)))
      }
    }, { arbitrary: { runs: 4 } })
  })

  it("resolves the score again where a cue before it waits on its name, though it starts sooner", () => {
    const cues: ReadonlyArray<Cue.Cue> = [
      { _tag: "Pin", at: { after: "box", delay: -700 }, part: null },
      { _tag: "Vary", id: "box", at: { ms: 1000 }, duration: 600, patch: [{ op: "replace", path: "/nodes/0/label", value: "Maya pays" }] }
    ]
    const folded = cues.reduce((timeline, cue) => Score.extend(Flowchart, timeline, cue), Score.resolve(Flowchart, Score.make("flowchart", MODEL, [])))
    expect(folded.changes.map((change) => [change.cue._tag, change.start])).toEqual([["Pin", 900], ["Vary", 1000]])
    expect(said(folded)).toEqual(said(Score.resolve(Flowchart, Score.make("flowchart", MODEL, cues))))
  })

  it("draws each moment once where each cue starts no sooner than the ones before it", () => {
    const cues: ReadonlyArray<Cue.Cue> = Array.from({ length: 8 }, (_, at) => ({ _tag: "Vary", at: { ms: at * 700 }, duration: 600, patch: [{ op: "replace", path: "/nodes/0/label", value: `Maya ${at}` }] }))
    let drawn = 0
    const options = { draw: (state: Flowchart.Model) => (drawn += 1, Type.still(Flowchart.type, state)) }
    const whole = Score.resolve(Flowchart, Score.make("flowchart", MODEL, cues), options)
    const once = drawn
    drawn = 0
    const folded = cues.reduce((timeline, cue) => Score.extend(Flowchart, timeline, cue, options), Score.resolve(Flowchart, Score.make("flowchart", MODEL, []), options))
    expect(said(folded)).toEqual(said(whole))
    expect(once).toBe(cues.length + 1)
    expect(drawn).toBe(once)
  })
})
