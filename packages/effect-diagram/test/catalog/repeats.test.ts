/**
 * The held line's key once an end move is drawn (`DragTarget.heldAfter`), for a line keyed by its ends: `from->to`,
 * and where lines before it in the list join the same ends with no id of their own, `from->to#n`, the nth such line. An
 * end move that makes a line a repeat of an earlier one gives it that line's `#n`, counted in the state the move
 * applies to. What the engine and `Drag.targetOf` look for in a move's drawing, so a wrong key finds another line there,
 * or none.
 *
 * Worked by hand on a flowchart of four nodes, A to D, and six lines, each told apart by its words (a line that would
 * repeat another's ends, words and look is not offered). In order, with the keys the drawing gives them:
 *
 * | # | line             | key      |
 * |---|------------------|----------|
 * | 0 | a to b, "1"      | `a->b`   |
 * | 1 | d to b, "2"      | `d->b`   |
 * | 2 | a to b, "3"      | `a->b#2` |
 * | 3 | c to b, "4"      | `c->b`   |
 * | 4 | `x`: c to d, "5" | `x`      |
 * | 5 | c to a, "6"      | `c->a`   |
 *
 * - `d->b` (1) from A joins a to b, as 0 does before it: the second, `a->b#2`.
 * - `c->b` (3) from A: 0 and 2 before it: the third, `a->b#3`.
 * - `a->b` (0) from D joins d to b, as 1 does, but after it: the first, `d->b` (1 is `d->b#2` then).
 * - `a->b#2` (2) from C: 3 joins c to b after it: `c->b`.
 * - `a->b#2` (2) from D: 1 before it: `d->b#2`.
 * - `c->a` (5) to B: 3 before it: `c->b#2`.
 * - `c->a` (5) to D: 4 joins c to d before it, but it has an id and is keyed by it: `c->d`.
 * - `x` (4) to B: a line with an id keeps it.
 *
 * Under each key, the move's drawing shows the held line's own words. Checked on `DragTarget.make(Flowchart)` and
 * shown failing on a target whose repeat keeps no `#n` (its ends alone, as `heldAfter` with no state answered), one
 * that counts the lines after it too, and one that counts lines with an id.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import type * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Part from "effect-diagram/Part"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import { Flowchart, type Model_ } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { isText } from "../tags.ts"

type Model = Model_
type Line = Model["edges"][number]

const MODEL: Model = {
  nodes: Array.map(["a", "b", "c", "d"], (id) => ({ id, label: String.toUpperCase(id) })),
  edges: [
    { from: "a", to: "b", label: "1" },
    { from: "d", to: "b", label: "2" },
    { from: "a", to: "b", label: "3" },
    { from: "c", to: "b", label: "4" },
    { id: "x", from: "c", to: "d", label: "5" },
    { from: "c", to: "a", label: "6" }
  ]
}

/** Each line pressed, the move offered it, the held line's key once drawn and the words drawn under that key. */
const ANSWERS = [
  ["edges/d->b", "end:from:nodes/a", "edges/a->b#2", "2"],
  ["edges/c->b", "end:from:nodes/a", "edges/a->b#3", "4"],
  ["edges/a->b", "end:from:nodes/d", "edges/d->b", "1"],
  ["edges/a->b#2", "end:from:nodes/c", "edges/c->b", "3"],
  ["edges/a->b#2", "end:from:nodes/d", "edges/d->b#2", "3"],
  ["edges/c->a", "end:to:nodes/b", "edges/c->b#2", "6"],
  ["edges/c->a", "end:to:nodes/d", "edges/c->d", "6"],
  ["edges/x", "end:to:nodes/b", "edges/x", "5"]
] as const

/** The words a drawing shows under a line's key. */
const wordsUnder = (scene: Scene.Scene, key: string): string =>
  Option.match(Array.findFirst(Array.filter(scene.marks, isText), (m) => m.part === key && m.role === "label"), {
    onNone: () => "nothing",
    onSome: (m) => Array.join(m.lines, " ")
  })

/** Each row's move, found among the moves offered the pressed line, applied and drawn: the held key and its words. */
const table = (target: Diagram.DragTarget<Model>) =>
  Effect.gen(function*() {
    const { scene } = yield* Diagram.drawTotal(Flowchart, MODEL)
    return yield* Effect.forEach(ANSWERS, ([part, key]) =>
      Effect.gen(function*() {
        const ref = Option.getOrThrow(Part.fromKey(part))
        const offered = Array.findFirst(DragTarget.moves(Flowchart, MODEL, scene, ref), (c) => c.key === key)
        if (Option.isNone(offered)) return [part, key, "not offered", "nothing"]
        const choice = offered.value
        const grab: Drag.Grab = { _tag: "End", end: String.startsWith(key, "end:from") ? "from" : "to" }
        const held = target.heldAfter?.(part, choice, grab, MODEL) ?? part
        const drawn = yield* target.render(Option.getOrThrow(target.apply(MODEL, choice)), scene)
        return [part, key, held, wordsUnder(drawn, held)]
      }), { concurrency: 1 })
  })

const real = DragTarget.make(Flowchart)

/** The pressed lines' places in the list, by hand. */
const PLACE: Record<string, number> = { "a->b": 0, "d->b": 1, "a->b#2": 2, "c->b": 3, x: 4, "c->a": 5 }

/**
 * Broken: a target whose held line counts as a repeat the lines `counts` picks among the others joining its new ends
 * (`j` their place, `i` its own); the real count is of those before it with no id.
 */
const counting = (counts: (other: Line, j: number, i: number) => boolean): Diagram.DragTarget<Model> => ({
  ...real,
  heldAfter: (part, choice, _grab, state) => {
    const i = PLACE[String.slice(part, "edges/".length)] ?? -1
    const line = state.edges[i]
    if (line === undefined || line.id !== undefined) return part
    const [, end, node = ""] = String.split(choice.key, ":")
    const to = String.slice(node, "nodes/".length)
    const [from, into] = end === "from" ? [to, line.to] : [line.from, to]
    const n = Array.filter(state.edges, (o, j) => j !== i && o.from === from && o.to === into && counts(o, j, i)).length
    return n === 0 ? `edges/${from}->${into}` : `edges/${from}->${into}#${n + 1}`
  }
})

/** Broken: a repeat keeps no `#n`, keyed by its new ends alone, as `heldAfter` answered with no state to count in. */
const dropped = counting(() => false)
/** Broken: the lines after it are counted too. */
const countsAll = counting((o) => o.id === undefined)
/** Broken: a line with an id of its own is counted too. */
const countsIds = counting((_, j, i) => j < i)

describe("DragTarget.heldAfter: a line an end move makes a repeat takes its #n among the lines before it", () => {
  it.effect("six lines, eight moves, each worked by hand, the held line's words drawn under its key", () =>
    Effect.gen(function*() {
      expect(yield* table(real)).toEqual(ANSWERS)
      expect(yield* table(counting((o, j, i) => j < i && o.id === undefined))).toEqual(ANSWERS)
      for (const broken of [dropped, countsAll, countsIds]) expect(yield* table(broken)).not.toEqual(ANSWERS)
    }).pipe(Effect.provide(Testing.fixedText())))

  it("indexed single-op fast path matches Part.keysOf when an earlier line changes, replaces, or drops its id", () => {
    const choice = (patch: Diagram.Choice["patch"]): Diagram.Choice => ({
      key: "test",
      gesture: "custom",
      label: "test",
      patch,
      layout: []
    })
    // Editing an earlier line (j < start) out of the held line's ends drops its repeat suffix (#2 -> plain).
    expect(
      real.heldAfter?.(
        "edges/a->b#2",
        choice([{ op: "replace", path: "/edges/a->b/from", value: "d" }]),
        { _tag: "Body", u: 0.5, v: 0.5 },
        MODEL
      )
    ).toBe("edges/a->b")
    // Editing an earlier line (j < start) into the held line's ends bumps its repeat suffix (a->b#2 -> a->b#3).
    expect(
      real.heldAfter?.(
        "edges/a->b#2",
        choice([{ op: "replace", path: "/edges/d->b/from", value: "a" }]),
        { _tag: "Body", u: 0.5, v: 0.5 },
        MODEL
      )
    ).toBe("edges/a->b#3")
    // Whole-element replace at an earlier index updates the held line's #n count.
    expect(
      real.heldAfter?.(
        "edges/a->b#2",
        choice([{ op: "replace", path: "/edges/d->b", value: { from: "a", to: "b", label: "dup" } }]),
        { _tag: "Body", u: 0.5, v: 0.5 },
        MODEL
      )
    ).toBe("edges/a->b#3")
    // Removing an explicit id on an edge falls back to its end key (and takes #n when it joins an existing pair).
    expect(
      real.heldAfter?.(
        "edges/x",
        choice([{ op: "remove", path: "/edges/x/id" }]),
        { _tag: "Body", u: 0.5, v: 0.5 },
        MODEL
      )
    ).toBe("edges/c->d")
    const withIdRepeat: Model = {
      ...MODEL,
      edges: [...MODEL.edges, { id: "y", from: "a", to: "b", label: "named repeat" }]
    }
    expect(
      real.heldAfter?.(
        "edges/y",
        choice([{ op: "remove", path: "/edges/y/id" }]),
        { _tag: "Body", u: 0.5, v: 0.5 },
        withIdRepeat
      )
    ).toBe("edges/a->b#3")
  })
})
