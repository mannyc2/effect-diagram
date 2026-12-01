/**
 * The score's laws (REWRITE.md at f57f40e5a, step 7), beside the six motion laws, over random scores of every type: each score a
 * state from the type's examples or random models and up to five cues of any kind, each cue's edits a list of
 * `TestStates.Edit`s turned into JSON Patch by `JsonPatch.get`, anchored on a time, a word of a line or the cue before
 * it. The run is data, so a broken law shrinks to its fewest cues and edits, and replays.
 *
 * Seek is replay: a frame is the same drawn in any order. On the word: a change starts on its anchor, or ends there
 * where it lands. Vary rests: a Vary's or a Pose's frames start on the drawing before it and come to rest on the
 * drawing after. Keyed: a Vary's or a Pose's frames draw each id once, and every part both ends draw in each. Arrives
 * in stage: nothing an Edit brings is seen while anything it takes away is; a mark its motion pairs with one of its row
 * that goes is that one, staying under a new id. Keeps its part: a Follow's view holds its part. A drag lands: a Drag
 * leaves the state of the choice its label names, and its frames come to rest on that state's drawing. Repaints in
 * place: a Restyle's frames draw each mark the drawing before draws, in its box there. Rides its line: a point along a
 * line is on it, as far along it as its share says.
 */
import { describe, expect, it } from "@effect/vitest"
import { Arbitrary, Effect } from "effect"
import { Drag } from "effect-diagram/drag"
import { Score } from "effect-diagram/score"
import { NAMES, typeOf } from "./reading.ts"
import { lawsOf, Run, SCORE_LAWS, scoreOf } from "./scores.ts"
import { MODELS, SEEDS } from "./states.ts"

/** A run of a type's random score keeps every law, its score resolved without errors. */
const keeps = (name: string, run: typeof Run.Type): void => {
  const module = typeOf(name)
  const seeds = [...(SEEDS.get(name) ?? []), ...(MODELS.get(name) ?? [])]
  const start = seeds[run.seed % seeds.length]
  if (start === undefined) throw new Error(`No ${name} state reads and checks`)
  const built = scoreOf(module, start, run)
  const timeline = Score.resolve(module, built.score, { drag: Drag.performer(Drag.of(module)) })
  expect(timeline.problems.filter((problem) => problem.severity === "error").map((problem) => `${problem.path}: ${problem.what}`).join("; ")).toBe("")
  const found = lawsOf(timeline, built)
  for (const law of SCORE_LAWS) expect(found[law]?.join("; "), law).toBe("")
}

describe("the score's laws, over random scores of every type", () => {
  it("are nine, beside the six motion laws", () => {
    expect(SCORE_LAWS).toHaveLength(9)
  })

  describe.each(NAMES)("%s", (name) => {
    it.prop("keeps the score's laws", { run: Run }, ({ run }) => keeps(name, run), { arbitrary: { runs: 4 } })
  })

  // A sweep with every other cue a Pose broke "a drag lands" on swimlane: a pose put back over a model a Drag had
  // changed left an edge to no node, which the score refuses and the random score went on from. Its runs, from the
  // token's seed as a number, since a replay token fails where its run passes.
  it.prop("keep the score's laws with every other cue a Pose, on the swimlane runs a sweep broke", { run: Run }, ({ run }) =>
    // Its kinds taken modulo the eight there were then, so the runs are the ones it broke.
    keeps("swimlane", { ...run, cues: run.cues.map((cue, at) => ({ ...cue, kind: at % 2 === 0 ? 7 : cue.kind % 8 })) }), { arbitrary: { runs: 30, seed: 6866925594193227 } })

  // A gate broke "arrives in stage" on xychart, its fourth run: an Edit turned the bars of a bar and a line series
  // into a line, which renames the line's points from `point:line:0` to `point:line#2:0`, and the motion pairs each
  // with the bar of its row that goes, so the bar stays under the point's id while its value goes. The law took the
  // bar for a point the Edit brings. Its runs, from the token's seed as a number.
  it.prop("keep the score's laws where an Edit's motion pairs a mark by row, on the xychart runs a gate broke", { run: Run }, ({ run }) => keeps("xychart", run), { arbitrary: { runs: 4, seed: -6658742012846957 } })

  it("hold where an Edit's motion pairs a mark by row: a bar seen under its point's id while its value goes", () => {
    // The least of those runs: one Edit of 253 ms, its three stages each longer than a frame at 12 a second.
    const run = { seed: 7, cues: [{ kind: 0, anchor: 0, delay: 0, length: 253, pick: 0, edits: [{ list: 85, kind: 13, at: 0, to: 0 }, { list: 4, kind: 194, at: 0, to: 0 }], order: 36 }] }
    const module = typeOf("xychart")
    const start = [...(SEEDS.get("xychart") ?? []), ...(MODELS.get("xychart") ?? [])][run.seed]
    if (start === undefined) throw new Error("No xychart state reads and checks")
    const timeline = Score.resolve(module, scoreOf(module, start, run).score)
    // The first frame inside the Edit, in the stage where what goes leaves: the bar, under its point's id, and its value.
    const marks = Score.frame(timeline, 1000 / 12).picture.marks
    expect(marks.find((mark) => mark.id === "point:line#2:0")?.role).toBe("bar")
    expect(marks.find((mark) => mark.id === "value:bar:0")?.opacity).toBeGreaterThan(0)
    keeps("xychart", run)
  })
})

describe("a broken score law", () => {
  it.effect("shrinks to the fewest cues and edits that break it, one Vary of one edit, and replays", () =>
    Effect.gen(function* () {
      const module = typeOf("flowchart")
      const seeds = SEEDS.get("flowchart") ?? []
      // Broken by a score whose Vary adds a node: the least is one cue, a Vary, of one edit, an add.
      const law = (run: typeof Run.Type) => {
        const built = scoreOf(module, seeds[run.seed % seeds.length]!, run)
        const timeline = Score.resolve(module, built.score)
        return !timeline.changes.some((change) => change.cue._tag === "Vary" && change.after.picture.marks.length > change.before.picture.marks.length)
      }
      const found = yield* Arbitrary.checkEffect(Arbitrary.schema(Run), law, { seed: "a node added", runs: 200 })
      if (found._tag !== "Falsified") throw new Error(`the law held: ${found._tag}`)
      expect(found.shrunkInput.cues).toHaveLength(1)
      expect(found.shrunkInput.cues[0]?.edits).toHaveLength(1)
      // A cue's kind is its choice modulo the kinds, so the least that is a Vary the shrinker reaches may be past 1.
      const shrunk = seeds[found.shrunkInput.seed % seeds.length]
      expect(shrunk === undefined ? [] : scoreOf(module, shrunk, found.shrunkInput).score.cues.map((cue) => cue._tag)).toEqual(["Vary"])
      const again = yield* Arbitrary.checkEffect(Arbitrary.schema(Run), law, { replay: found.replay })
      expect(again._tag === "Falsified" ? again.shrunkInput : again).toEqual(found.shrunkInput)
    }))
})

describe("a random score", () => {
  it("is made of cues of every kind, its edits JSON Patch's, anchored on times, words and the cue before", () => {
    const module = typeOf("flowchart")
    const start = SEEDS.get("flowchart")?.[0]
    if (start === undefined) throw new Error("No flowchart")
    const edit = { list: 0, kind: 2, at: 0, to: 0 }
    const cued = (kind: number, anchor: number) => ({ kind, anchor, delay: 50, length: 400, pick: 1, edits: [edit], order: 1 })
    const built = scoreOf(module, start, { seed: 0, cues: [cued(0, 0), cued(1, 1), cued(2, 2), cued(3, 3), cued(6, 2)] })
    expect(built.score.cues.map((cue) => [cue._tag, Object.keys(cue.at)[0]])).toEqual([["Edit", "ms"], ["Vary", "max"], ["Step", "after"], ["Pin", "max"], ["Drag", "after"]])
    expect(built.score.cues[0]?._tag === "Edit" ? built.score.cues[0].patch.map((op) => op.op) : []).toContain("add")
    const timeline = Score.resolve(module, built.score, { drag: Drag.performer(Drag.of(module)) })
    expect(timeline.problems).toEqual([])
    expect(timeline.changes).toHaveLength(5)
  })
})
