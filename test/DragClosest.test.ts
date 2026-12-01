import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import type { Mark } from "effect-diagram"
import { Drag } from "effect-diagram/drag"
import { at, contextOf, dotIn, dragged, far, far2, Places, Pointer, START, stepAt, tens, whole } from "./dot.ts"
import type { Dot } from "./dot.ts"

// What a closest must do, said without its method, on the page of test/dot.ts: a dot drawn where its state says and
// held by its middle, in whole tens of pixels.

const drops = (spec: Drag.Spec<Dot>, pointers: ReadonlyArray<Mark.Point>, context = contextOf()): ReadonlyArray<Dot> =>
  dragged(spec, pointers, context).map((step) => step.drop)

describe("a closest", () => {
  it.prop("follows a state that puts the grab as near the pointer as any does", { places: Places, pointer: Pointer }, ({ places, pointer: place }) => {
    const states = places.map(tens)
    const pointer = tens(place)
    const step = stepAt(Drag.closest(states), pointer)
    const nearest = Math.min(...states.map((state) => far2(state, pointer)))
    expect(states.filter((state) => state === step.drop)).toHaveLength(1)
    expect(far2(step.drop, pointer)).toBe(nearest)
    expect(step.gap).toBeCloseTo(Math.sqrt(nearest), 9)
    // The state is shown whole: the dot is where the state has it, and so is the grab.
    expect(step.grab).toEqual({ x: step.drop.x, y: step.drop.y })
    expect(dotIn(step.preview())).toEqual({ x: step.drop.x, y: step.drop.y })
  })

  it("gives two states equally near to the one given first, as dragology's closest does", () => {
    const left = at(50, 50)
    const right = at(150, 50)
    // 50 from each.
    expect(stepAt(Drag.closest([left, right]), { x: 100, y: 50 }).drop).toBe(left)
    expect(stepAt(Drag.closest([right, left]), { x: 100, y: 50 }).drop).toBe(right)
  })

  it.prop(
    "keeps the last winner until another is nearer by more than its stickiness",
    { places: Places, first: Pointer, second: Pointer, sticks: whole(0, 6) },
    ({ places, first, second, sticks }) => {
      const states = places.map(tens)
      const pointer = tens(second)
      const context = contextOf()
      const spec = Drag.closest(states, { stickiness: sticks * 10 })
      const before = Drag.step(spec, context, Drag.start(spec, context), tens(first))
      const after = Drag.step(spec, context, before.memory, pointer)
      const kept = far(before.drop, pointer)
      const rival = Math.min(...states.filter((state) => state !== before.drop).map((state) => far(state, pointer)))
      // Too near to call: the rival is nearer by the stickiness to within what a root rounds off.
      if (Math.abs(kept - sticks * 10 - rival) < 1e-6) return
      if (rival < kept - sticks * 10) {
        expect(after.drop).not.toBe(before.drop)
        expect(far(after.drop, pointer)).toBeCloseTo(rival, 9)
      } else expect(after.drop).toBe(before.drop)
    }
  )

  it("lets the last winner go a pixel past its stickiness and not a pixel short, to a state given before it or after", () => {
    const [first, middle, last] = [at(50, 50), at(150, 50), at(250, 50)]
    const spec = Drag.closest([first, middle, last], { stickiness: 30 })
    const from = { x: 150, y: 50 }
    // At 214 the middle is 64 off and the last 36: nearer by 28. At 216 they are 66 and 34: nearer by 32.
    expect(drops(spec, [from, { x: 214, y: 50 }])).toEqual([middle, middle])
    expect(drops(spec, [from, { x: 216, y: 50 }])).toEqual([middle, last])
    // At 86 the middle is 64 off and the first 36. At 84 they are 66 and 34.
    expect(drops(spec, [from, { x: 86, y: 50 }])).toEqual([middle, middle])
    expect(drops(spec, [from, { x: 84, y: 50 }])).toEqual([middle, first])
    // With no stickiness the nearer wins at once.
    expect(drops(Drag.closest([first, middle, last]), [from, { x: 201, y: 50 }])).toEqual([middle, last])
  })

  it("ignores a remembered winner or lock that names no state", () => {
    const states = [at(50, 50), at(150, 50), at(250, 50)]
    const spec = Drag.closest(states, { stickiness: 30, lockPast: 15 })
    const context = contextOf()
    // 40 from the middle state, 60 from the first and 140 from the last.
    // A fraction names none either: 2.5 is not the last state, which is past the lock and would be held.
    for (const named of [3, 9, -4, 2.5]) {
      const memory = { ...Drag.start(spec, context), "": { last: named, locked: named } }
      expect(Drag.step(spec, context, memory, { x: 110, y: 50 }).drop).toBe(states[1])
    }
    // A winner kept as something other than a number is no winner.
    const odd = { ...Drag.start(spec, context), "": { last: true, locked: true } }
    expect(Drag.step(spec, context, odd, { x: 110, y: 50 }).drop).toBe(states[1])
  })

  it("names the state that won in a trace, and runs each state once", () => {
    const states = [at(50, 50), at(150, 50), at(250, 50)]
    const spec = Drag.closest(states)
    const context = contextOf()
    const { tree } = Drag.trace(spec, context, Drag.start(spec, context), { x: 140, y: 50 })
    expect(tree.won).toBe("/1")
    expect(tree.children.map((child) => [child.path, child.gap])).toEqual([["/0", 90], ["/1", 10], ["/2", 110]])
  })
})

describe("a closest that locks", () => {
  // Dragology's own three cases of lockPast, with its numbers: two spokes out of the start, to the right and down.
  // A spoke blends the start and its far end, so it puts the grab at the foot of the pointer on the spoke.
  const home = at(0, 0)
  const spokes = [Drag.between([home, at(100, 0)]), Drag.between([home, at(0, 100)])]
  const shownAt = (spec: Drag.Spec<Dot>, pointers: ReadonlyArray<Mark.Point>): ReadonlyArray<Mark.Point | undefined> =>
    dragged(spec, pointers, contextOf({ start: home })).map((step) => dotIn(step.preview()))

  it("jumps between two spokes with no lockPast", () => {
    // 5 from the first spoke and 60 from the second, then 60 from the first and 40 from the second.
    expect(shownAt(Drag.closest(spokes), [{ x: 60, y: 5 }, { x: 40, y: 60 }])).toEqual([{ x: 60, y: 0 }, { x: 0, y: 60 }])
  })

  it("stays on its spoke until the grab is back within lockPast of where the drag began", () => {
    const shown = shownAt(Drag.closest(spokes, { lockPast: 10 }), [{ x: 60, y: 5 }, { x: 40, y: 60 }, { x: -10, y: 60 }])
    // The first spoke carries the grab 60 out, and holds it at 40 out though the second spoke is nearer the pointer.
    // A pointer left of the start has its foot on the first spoke at the start, which lets go: the second is 10 away.
    expect(shown).toEqual([{ x: 60, y: 0 }, { x: 40, y: 0 }, { x: 0, y: 60 }])
  })

  it("is free to change spoke while the grab is within lockPast of where the drag began", () => {
    expect(shownAt(Drag.closest(spokes, { lockPast: 10 }), [{ x: 6, y: 1 }, { x: 1, y: 6 }])).toEqual([{ x: 6, y: 0 }, { x: 0, y: 6 }])
  })

  // The start puts the grab at (40, 90). One state is 81 from there, one just 80, and one is the start's own place.
  const past = at(40, 171)
  const justAt = at(120, 90)
  const near = at(40, 90)
  const locking = Drag.closest([past, justAt, near], { lockPast: 80 })

  it("holds a winner whose grab is more than lockPast from where the start puts it, for as long as the drag lasts", () => {
    expect(drops(locking, [past, near, justAt, near])).toEqual([past, past, past, past])
    expect(drops(Drag.closest([past, justAt, near]), [past, near, justAt, near])).toEqual([past, near, justAt, near])
  })

  it("holds no winner whose grab is just lockPast away", () => {
    expect(drops(locking, [justAt, near, justAt])).toEqual([justAt, near, justAt])
  })

  it.prop(
    "holds the first winner past lockPast against every pointer after it",
    { places: Places, pointers: Schema.Array(Pointer).check(Schema.isMinLength(2)).check(Schema.isMaxLength(4)), reach: whole(0, 12) },
    ({ places, pointers, reach }) => {
      const states = places.map(tens)
      // Five pixels over a whole ten, which no two places in tens are apart, so that past and not past are exact.
      const lockPast = reach * 10 + 5
      let held: Dot | undefined
      dragged(Drag.closest(states, { lockPast }), pointers.map(tens)).forEach((step, index) => {
        const pointer = tens(pointers[index] ?? expect.fail("a step with no pointer"))
        if (held !== undefined) expect(step.drop).toBe(held)
        else {
          expect(far2(step.drop, pointer)).toBe(Math.min(...states.map((state) => far2(state, pointer))))
          if (far2(step.drop, START) > lockPast ** 2) held = step.drop
        }
      })
    }
  )

  // Dragology reads where a locked state draws the part from its preview, wherever the pointer is, and its rule for
  // a preview with no such part is: "A preview without the dragged element counts as far from home."
  const inOther = at(330, 230)
  const inBinThenOther = [{ x: 130, y: 230 }, { x: 330, y: 230 }]

  it("holds a drop target the pointer has been in, and reaches no other", () => {
    // The bin's state draws the dot at (130, 230): 90 across and 140 down from the start's (40, 90), past 10.
    const inBin = at(130, 230)
    const bins = [Drag.dropTarget("bin", inBin), Drag.dropTarget("other bin", inOther)]
    // In the other bin the first is still held, and it is out of reach there, so the start is drawn.
    expect(drops(Drag.closest(bins, { lockPast: 10 }), inBinThenOther)).toEqual([inBin, START])
    expect(drops(Drag.closest(bins), inBinThenOther)).toEqual([inBin, inOther])
  })

  it("holds a winner that draws no part to hold, as past the lock", () => {
    const gone: Dot = { x: 130, y: 230, isHidden: true }
    const spec = Drag.closest([Drag.dropTarget("bin", gone), Drag.dropTarget("other bin", inOther)], { lockPast: 10 })
    expect(drops(spec, inBinThenOther)).toEqual([gone, START])
  })

  it("lets go of a remembered lock on a state the check now fails", () => {
    const spec = Drag.closest([past, justAt, near], { lockPast: 80 })
    const context = contextOf({ check: (state) => state !== past })
    const memory = { ...Drag.start(spec, context), "": { last: 0, locked: 0 } }
    expect(Drag.step(spec, context, memory, past).drop).toBe(near)
  })

  it("lets go of a remembered lock on a failing state that draws no part to hold", () => {
    const hidden: Dot = { x: 40, y: 171, isHidden: true }
    const spec = Drag.closest([hidden, justAt, near], { lockPast: 80 })
    const context = contextOf({ check: (state) => state !== hidden })
    const memory = { ...Drag.start(spec, context), "": { last: 0, locked: 0 } }
    // The pointer is on the second state, which nothing holds the drag from.
    expect(Drag.step(spec, context, memory, justAt).drop).toBe(justAt)
  })
})

describe("a closest and the page's check", () => {
  it.prop(
    "never follows a state the check fails, however near, and draws the start where every state fails",
    { places: Places, pointer: Pointer, fails: Schema.Array(Schema.Boolean).check(Schema.isMinLength(7)).check(Schema.isMaxLength(7)) },
    ({ places, pointer: place, fails }) => {
      const states = places.map(tens)
      const pointer = tens(place)
      const passing = states.filter((_, index) => fails[index] !== true)
      const step = stepAt(Drag.closest(states), pointer, contextOf({ check: (state) => state === START || passing.includes(state) }))
      if (passing.length === 0) {
        expect([step.drop, step.path]).toEqual([START, "/start"])
        expect(dotIn(step.preview())).toEqual({ x: 40, y: 90 })
        return
      }
      expect(passing.filter((state) => state === step.drop)).toHaveLength(1)
      expect(far2(step.drop, pointer)).toBe(Math.min(...passing.map((state) => far2(state, pointer))))
      expect(step.gap).toBeCloseTo(far(step.drop, pointer), 9)
    }
  )

  it("asks the check about the state that would win, and about the next nearest only where that one fails", () => {
    const row = Array.from({ length: 100 }, (_, index) => at(index * 10, 50))
    const spec = Drag.closest(row)
    const asked: Array<Dot> = []
    const context = contextOf({
      check: (state) => {
        asked.push(state)
        return state.x !== 500
      }
    })
    // 3 from the state at 500, which fails, and 7 from the one at 510: a hundred states cost two checks.
    const step = Drag.step(spec, context, Drag.start(spec, context), { x: 503, y: 50 })
    expect(step.drop).toBe(row[51])
    expect(asked).toEqual([row[50], row[51]])
    // 2 from the state at 300, which passes: one more check.
    expect(Drag.step(spec, context, step.memory, { x: 302, y: 50 }).drop).toBe(row[30])
    expect(asked).toEqual([row[50], row[51], row[30]])
  })

  it("refuses a failing state that a transition wraps, as it does a bare one", () => {
    const bad = at(100, 50)
    const good = at(200, 50)
    const context = contextOf({ check: (state) => state !== bad })
    expect(stepAt(Drag.closest<Dot>([Drag.fixed(bad).pipe(Drag.branchTransition(false)), good]), { x: 110, y: 50 }, context).drop).toBe(good)
    expect(stepAt(Drag.closest([bad, good]), { x: 110, y: 50 }, context).drop).toBe(good)
  })
})

describe("a closest with nothing in reach", () => {
  const far = at(300, 200)
  /** The gap the closest itself found, which a step that falls back to the start doesn't show. */
  const gapOf = (spec: Drag.Spec<Dot>, pointer: Mark.Point, context = contextOf()): number => Drag.trace(spec, context, Drag.start(spec, context), pointer).tree.gap

  it("draws the start where it has no states, and is out of reach", () => {
    const none = Drag.closest<Dot>([])
    const step = stepAt(none, { x: 100, y: 50 })
    expect([step.drop, step.path]).toEqual([START, "/start"])
    expect(dotIn(step.preview())).toEqual({ x: 40, y: 90 })
    expect(gapOf(none, { x: 100, y: 50 })).toBe(Infinity)
    // Out of reach is past any gap, so a whenFar around it takes its far side.
    expect(stepAt(none.pipe(Drag.whenFar(far, { gap: 1000 })), { x: 100, y: 50 }).drop).toBe(far)
  })

  it("draws the start where every state fails the check, and is out of reach", () => {
    const context = contextOf({ check: (state) => state === START || state === far })
    for (const states of [[at(100, 50)], [at(100, 50), at(200, 50)]]) {
      const spec = Drag.closest(states)
      expect(stepAt(spec, { x: 110, y: 50 }, context).drop).toBe(START)
      expect(gapOf(spec, { x: 110, y: 50 }, context)).toBe(Infinity)
      expect(stepAt(spec.pipe(Drag.whenFar(far, { gap: 1000 })), { x: 110, y: 50 }, context).drop).toBe(far)
      // What the closest itself gives is its first state, out of reach, as dragology's gives the first of its
      // options where none is nearer than another. A trace names it.
      expect(Drag.trace(spec, context, Drag.start(spec, context), { x: 110, y: 50 }).tree.won).toBe("/0")
    }
  })

  it("draws the start where no state draws the part held", () => {
    const spec = Drag.closest<Dot>([{ x: 100, y: 50, isHidden: true }, { x: 200, y: 50, isHidden: true }])
    expect(stepAt(spec, { x: 110, y: 50 }).drop).toBe(START)
    expect(gapOf(spec, { x: 110, y: 50 })).toBe(Infinity)
  })

  it("follows a state in reach past one that is nearer and draws no part to hold", () => {
    const hidden: Dot = { x: 100, y: 50, isHidden: true }
    const seen = at(200, 50)
    expect(stepAt(Drag.closest([hidden, seen]), { x: 110, y: 50 }).drop).toBe(seen)
  })

  it("gives no stickiness to a state after a step in which nothing won", () => {
    // The dot slides along one of two rows, and the check fails it left of 100.
    const upper = Drag.varyWith<Dot>([50], ([x = 0]) => at(x, 100))
    const lower = Drag.varyWith<Dot>([50], ([x = 0]) => at(x, 200))
    const context = contextOf({ check: (state) => state === START || state.x >= 100 })
    const steps = dragged(Drag.closest([upper, lower], { stickiness: 30 }), [{ x: 50, y: 160 }, { x: 150, y: 160 }], context)
    // At 50 across both rows fail, and the start is drawn. At 150 the lower row is 40 away and the upper 60, and
    // neither was the last winner.
    expect(steps.map((step) => step.drop.y)).toEqual([90, 200])
  })

  it("locks onto no drop target the pointer has not been in", () => {
    const inBin = at(130, 230)
    const inOther = at(330, 230)
    const spec = Drag.closest([Drag.dropTarget("bin", inBin), Drag.dropTarget("other bin", inOther)], { lockPast: 10 })
    // Outside both bins, then inside the other bin.
    expect(drops(spec, [{ x: 200, y: 100 }, { x: 330, y: 230 }])).toEqual([START, inOther])
  })
})
