/**
 * The nearest name to a misspelt one. An edit is a letter put in, taken out or changed, or two neighbours swapped; a
 * name reaches a third of its letters far. Each distance is counted by hand.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import { describe, expect, it } from "@effect/vitest"
import * as Option from "effect/Option"
import * as String from "effect/String"

const nearest = (name: string, candidates: ReadonlyArray<string>, options?: Parameters<typeof Problem.suggest>[2]) =>
  Option.getOrUndefined(Problem.suggest(name, candidates, options))

describe("Problem.suggest", () => {
  const edits: ReadonlyArray<readonly [name: string, meant: string, edits: number, how: string]> = [
    ["review", "review", 0, "the same"],
    ["reviews", "review", 1, "one letter out"],
    ["revew", "review", 1, "one letter in"],
    ["reviuw", "review", 1, "one letter other"],
    ["reveiw", "review", 1, "two neighbours swapped"],
    ["erveiw", "review", 2, "two pairs of neighbours swapped"],
    ["xreviewy", "review", 2, "a letter out at each end"],
    ["review", "xreviewy", 2, "a letter in at each end"],
    ["weiver", "review", 3, "written backwards: either end, and the middle two swapped"],
    ["src/parts/Node.ts", "src/parts/Edge.ts", 3, "paths that differ in the middle"],
    ["ab", "ba", 1, "the whole of it swapped"],
    ["abc", "ca", 3, "no letter moved twice: a swap and a letter in between are not one edit each"],
    ["", "abc", 3, "nothing yet"]
  ]
  for (const [name, meant, far, how] of edits) {
    it(`counts ${far} from "${name}" to "${meant}": ${how}`, () => {
      expect(nearest(name, [meant], { most: far })).toBe(meant)
      expect(nearest(meant, [name], { most: far })).toBe(name)
      expect(nearest(name, [meant], { most: far - 1 })).toBeUndefined()
    })
  }

  it("reaches a third of a name's letters, one at the least, and of a single letter none but itself", () => {
    const reach = (letters: number, wrong: number) =>
      nearest(`${String.repeat("x", wrong)}${String.repeat("a", letters - wrong)}`, [String.repeat("a", letters)])
    expect([reach(2, 1), reach(5, 1), reach(6, 2), reach(8, 2), reach(9, 3)]).not.toContain(undefined)
    expect([reach(1, 1), reach(2, 2), reach(5, 2), reach(6, 3), reach(8, 3), reach(9, 4)]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined
    ])
    expect(nearest("a", ["b", "a"])).toBe("a")
  })

  it("takes the fewest edits, the first of two as near, and never one it is told to avoid before another", () => {
    expect(nearest("step-3", ["step-x4", "step-1", "step-2"])).toBe("step-1")
    expect(nearest("step-3", ["step-1", "step-2"], { avoid: "step-1" })).toBe("step-2")
    expect(nearest("step-3", ["step-1", "step-2"], { avoid: "step-2" })).toBe("step-1")
    // Nearer than the others it is still the one, and so it is where it is the only one.
    expect(nearest("step-3", ["step-x4", "step-1"], { avoid: "step-1" })).toBe("step-1")
    expect(nearest("step-3", ["step-1"], { avoid: "step-1" })).toBe("step-1")
    expect(nearest("step-3", [])).toBeUndefined()
  })

  it("does not read on where a name's length alone is too far", () => {
    expect(nearest(String.repeat("a", 200_000), [String.repeat("b", 100_000), "c"], { most: 3 })).toBeUndefined()
  })
})
