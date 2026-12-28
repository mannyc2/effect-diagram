/**
 * Poses laid over a state: which of them says what a field is, and what an additive field comes to. How one pose blends
 * into another is in `PoseBlend.test.ts`.
 */
import * as Pose from "@effect-diagram/motion/Pose"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

const State = Schema.Struct({
  x: Schema.Finite,
  lean: Schema.Finite.annotate(Pose.additive),
  steps: Schema.Int.annotate(Pose.additive),
  word: Schema.String.annotate(Pose.additive),
  face: Schema.Literals(["rest", "happy", "wince"])
})
type State = typeof State.Type

const rest: State = { x: 100, lean: 2, steps: 1, word: "so", face: "rest" }
const reducer = Pose.reducer(State)
const pose = (fields: Partial<State>) => Pose.make(rest, fields)

describe("poses over a state", () => {
  const cases: ReadonlyArray<readonly [string, ReadonlyArray<Pose.Pose<State>>, State]> = [
    ["none of them, leave it as it is", [], rest],
    ["one that sets nothing, leave it as it is", [Pose.empty(rest)], rest],
    ["one, set the fields it sets and no others", [pose({ face: "happy" })], { ...rest, face: "happy" }],
    ["two that set a field, have the later one's", [pose({ x: 5, face: "wince" }), pose({ x: 7 })], {
      ...rest,
      x: 7,
      face: "wince"
    }],
    ["add up a number that is additive, with the state's own", [pose({ lean: 5, steps: 2 }), pose({ lean: -11 })], {
      ...rest,
      lean: -4,
      steps: 3
    }],
    ["have the later of two words, additive or not", [pose({ word: "then" }), pose({ word: "now" })], {
      ...rest,
      word: "now"
    }],
    ["one of a whole state, are that but for what adds", [Pose.of<State>({ ...rest, x: 9, face: "happy" })], {
      ...rest,
      x: 9,
      face: "happy",
      lean: 4,
      steps: 2
    }]
  ]
  for (const [name, poses, state] of cases) {
    it(name, () => {
      expect(Pose.resolve(reducer, rest, poses)).toEqual(state)
    })
  }
})

describe("a pose on its way to another", () => {
  const blend = Pose.blend(State)

  it("adds the one's whole number before the middle and the other's from it on, none between", () => {
    const steps = (share: number) => blend(rest, pose({ steps: 3 }), pose({ steps: 8 }), share).steps
    expect([steps(0.25), steps(0.49), steps(0.5), steps(0.75)]).toEqual(Array.map([3, 3, 8, 8], Option.some))
    // From adding none, where only the other sets it.
    const taken = (share: number) => blend(rest, pose({}), pose({ steps: 8 }), share).steps
    expect([taken(0.25), taken(0.75)]).toEqual([Option.some(0), Option.some(8)])
  })
})
