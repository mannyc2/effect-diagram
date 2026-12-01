import { describe, expect, it } from "@effect/vitest"
import { Optic } from "effect"
import { type Mark, Picture as PictureOps } from "effect-diagram"
import { Drag } from "effect-diagram/drag"

// Every operator in HISTORY.md's "The whole operator set", each on its own, over one small world: a dot on a page with a bin in the
// corner, and, once made, a second dot.

type Dot = Readonly<{ x: number; y: number; made?: Mark.Point | undefined }>

const box = (id: string, at: Mark.Point, press = true): Mark.Mark => ({
  id,
  role: "dot",
  of: [],
  shape: { type: "box", x: at.x - 12, y: at.y - 12, width: 24, height: 24 },
  press
})

const draw = (state: Dot): Mark.Picture => ({
  title: "",
  width: 400,
  height: 300,
  marks: [
    { id: "bin", role: "bin", of: [], shape: { type: "box", x: 300, y: 200, width: 60, height: 60 } },
    box("dot", state),
    ...(state.made === undefined ? [] : [box("made", state.made)])
  ]
})

const START: Dot = { x: 50, y: 50 }
const at = (x: number, y: number): Dot => ({ x, y })

const contextOf = (start: Dot = START, part = "dot", extra: Partial<Drag.Context<Dot>> = {}): Drag.Context<Dot> => ({
  draw,
  part,
  anchor: { x: 0.5, y: 0.5 },
  start,
  ...extra
})

/** The spec stepped through each point from a press, as Drag.move does, and the last step. */
const drag = (spec: Drag.Spec<Dot>, points: ReadonlyArray<Mark.Point>, context = contextOf()): Drag.Step<Dot> => {
  let held = Drag.press(spec, context)
  let last: Drag.Step<Dot> | undefined
  for (const point of points) {
    const moved = Drag.move(held, point)
    held = moved.held
    last = moved.step
  }
  return last!
}

const dotOf = (picture: Mark.Picture, id = "dot"): Mark.Point => {
  const mark = PictureOps.find(picture, id)
  if (mark?.shape.type !== "box") throw new Error(`no ${id}`)
  return { x: mark.shape.x + 12, y: mark.shape.y + 12 }
}

describe("a state (fixed)", () => {
  it("shows its one state wherever the pointer is, and its gap is the pointer's distance from where it puts the grab", () => {
    const step = drag(Drag.fixed(at(100, 50)), [{ x: 100, y: 90 }])
    expect(step.drop).toEqual(at(100, 50))
    expect(step.gap).toBeCloseTo(40)
    expect(dotOf(step.preview())).toEqual({ x: 100, y: 50 })
  })
})

describe("vary", () => {
  it("moves the numbers at its paths until the grab is under the pointer", () => {
    const step = drag(Drag.vary(START, [["x"], ["y"]]), [{ x: 120, y: 80 }])
    expect(step.drop.x).toBeCloseTo(120, 3)
    expect(step.drop.y).toBeCloseTo(80, 3)
    expect(step.gap).toBeLessThan(0.01)
  })

  // REWRITE.md at f57f40e5a, step 2: "Drag.vary gains an overload over lenses, so a misspelt key is a type error."
  it("moves the numbers optics focus on as it moves those at their paths, and a key the state lacks is a type error", () => {
    const x = Optic.id<Dot>().key("x")
    const y = Optic.id<Dot>().key("y")
    const byOptic = drag(Drag.vary(START, [x, y]), [{ x: 120, y: 80 }])
    const byPath = drag(Drag.vary(START, [["x"], ["y"]]), [{ x: 120, y: 80 }])
    expect([byOptic.drop, byOptic.gap]).toEqual([byPath.drop, byPath.gap])
    const kept = drag(Drag.vary(START, [x, y], { constraint: (s) => Drag.lessThan(s.x, 90) }), [{ x: 150, y: 70 }])
    expect(kept.drop.x).toBeCloseTo(90, 3)
    // @ts-expect-error a dot has no z
    expect(() => Optic.id<Dot>().key("z")).not.toThrow()
  })

  it("keeps a constraint, and a pin keeps a number where the press had it", () => {
    const kept = drag(Drag.vary(START, [["x"], ["y"]], { constraint: (s) => Drag.lessThan(s.x, 90) }), [{ x: 150, y: 70 }])
    expect(kept.drop.x).toBeCloseTo(90, 3)
    expect(kept.drop.y).toBeCloseTo(70, 3)
    const pinned = drag(Drag.vary(START, [["x"], ["y"]], { pin: (s) => [s.y] }), [{ x: 150, y: 70 }])
    expect(pinned.drop.x).toBeCloseTo(150, 3)
    expect(pinned.drop.y).toBeCloseTo(50, 3)
  })

  it("varyWith moves numbers a function makes the state from, numbers that change together", () => {
    // One number moves the dot along a line down and to the right, twice as fast down.
    const along = Drag.varyWith([0], ([t = 0]) => at(50 + t, 50 + 2 * t))
    const step = drag(along, [{ x: 70, y: 90 }])
    expect(step.drop).toEqual({ x: expect.closeTo(70, 3), y: expect.closeTo(90, 3) })
  })
})

describe("dropTarget", () => {
  it("drops its state while the pointer is in the target's box, and nothing outside it", () => {
    const binned = at(330, 230)
    const spec = Drag.dropTarget("bin", binned)
    const inside = drag(spec, [{ x: 310, y: 250 }])
    expect(inside.drop).toBe(binned)
    expect(inside.gap).toBe(0)
    const outside = drag(spec, [{ x: 200, y: 250 }])
    expect(outside.drop).toBe(START)
    expect(outside.path).toBe("/start")
  })

  it("reads the target's box from another state where boundsFrom names one", () => {
    // In the state dropped there's no bin to read; the box comes from the start.
    const gone: Dot = { x: 0, y: 0, made: { x: 0, y: 0 } }
    const spec = Drag.dropTarget("bin", gone, { boundsFrom: START })
    expect(drag(spec, [{ x: 330, y: 230 }]).drop).toBe(gone)
  })
})

describe("closest", () => {
  const states = [at(50, 50), at(150, 50), at(250, 50)]

  it("follows whichever spec leaves the smallest gap", () => {
    expect(drag(Drag.closest(states), [{ x: 190, y: 60 }]).drop).toBe(states[1])
    expect(drag(Drag.closest(states), [{ x: 210, y: 60 }]).drop).toBe(states[2])
  })

  it("keeps the last winner by its stickiness", () => {
    const spec = Drag.closest(states, { stickiness: 30 })
    expect(drag(spec, [{ x: 190, y: 50 }, { x: 215, y: 50 }]).drop).toBe(states[1])
    expect(drag(spec, [{ x: 190, y: 50 }, { x: 225, y: 50 }]).drop).toBe(states[2])
  })

  it("holds a winner once it has carried the grab past lockPast", () => {
    const spec = Drag.closest(states, { lockPast: 80 })
    // The middle state carries the grab 100 from the start, past 80, so it holds even back at the start.
    expect(drag(spec, [{ x: 150, y: 50 }, { x: 55, y: 50 }]).drop).toBe(states[1])
    expect(drag(Drag.closest(states), [{ x: 150, y: 50 }, { x: 55, y: 50 }]).drop).toBe(states[0])
  })
})

describe("between", () => {
  const ends = [at(50, 50), at(250, 50)]

  it("blends the states inside the hull of their points, and drops the nearest", () => {
    const step = drag(Drag.between(ends), [{ x: 100, y: 80 }])
    expect(dotOf(step.preview()).x).toBeCloseTo(100)
    expect(step.gap).toBeCloseTo(30)
    expect(step.drop).toBe(ends[0])
  })

  it("pulls the blend toward the nearer state with sharpness", () => {
    const step = drag(Drag.between(ends, { sharpness: 3 }), [{ x: 100, y: 50 }])
    // Weights of 0.75 and 0.25, cubed and summed to one, put the dot at 50 + 200 x 1/28.
    expect(dotOf(step.preview()).x).toBeCloseTo(50 + 200 / 28, 1)
  })
})

describe("whenFar", () => {
  it("hands over to the far spec past the gap, and back only within gapIn", () => {
    const near = Drag.vary(START, [["x"]], { constraint: (s) => Drag.inOrder([0, s.x, 200]) })
    const spec = near.pipe(Drag.whenFar(at(330, 230), { gapOut: 60, gapIn: 20 }))
    expect(drag(spec, [{ x: 150, y: 90 }]).drop.x).toBeCloseTo(150, 3)
    // 70 from the track: far.
    expect(drag(spec, [{ x: 150, y: 120 }]).drop).toEqual(at(330, 230))
    // Back to 40: still far, since it went out, until within 20.
    expect(drag(spec, [{ x: 150, y: 120 }, { x: 150, y: 90 }]).drop).toEqual(at(330, 230))
    expect(drag(spec, [{ x: 150, y: 120 }, { x: 150, y: 65 }]).drop.x).toBeCloseTo(150, 3)
  })

  const FAR = at(330, 230)

  /** The state each move drops: the dot stays at (50, 50), so the gap is how far right of it the pointer is. */
  const dropsAt = (options: Readonly<{ gap?: number; gapIn?: number; gapOut?: number }>, gaps: ReadonlyArray<number>): ReadonlyArray<Dot> => {
    const spec = Drag.fixed(START).pipe(Drag.whenFar(FAR, options))
    let memory = Drag.start(spec, contextOf())
    return gaps.map((gap) => {
      const step = Drag.step(spec, contextOf(), memory, { x: 50 + gap, y: 50 })
      memory = step.memory
      return step.drop
    })
  }

  it("goes far past its gap and comes back at it, where a gap is all it is given", () => {
    expect(dropsAt({ gap: 30 }, [30, 31, 30])).toEqual([START, FAR, START])
  })

  it("goes out past the wider of gapIn and gapOut and comes back within the narrower, whichever was given as which", () => {
    // Held 40 out, between the two, the drag stays on the side it is on. It goes far at 70 and comes back at 10.
    const gaps = [40, 40, 40, 70, 40, 40, 10, 40]
    const sides = [START, START, START, FAR, FAR, FAR, START, START]
    expect(dropsAt({ gapIn: 20, gapOut: 60 }, gaps)).toEqual(sides)
    expect(dropsAt({ gapIn: 60, gapOut: 20 }, gaps)).toEqual(sides)
    // A gapIn or a gapOut beside a gap takes the gap's place on its own way.
    expect(dropsAt({ gap: 60, gapIn: 20 }, gaps)).toEqual(sides)
    expect(dropsAt({ gap: 20, gapOut: 60 }, gaps)).toEqual(sides)
  })

  it("orders a gapIn or a gapOut given alone with the 50 the other one is", () => {
    // A gapOut of 30 beside a gapIn of 50: out past 50, and back within 30.
    expect(dropsAt({ gapOut: 30 }, [40, 40, 40, 51, 40, 30])).toEqual([START, START, START, FAR, FAR, START])
    // A gapIn of 60 beside a gapOut of 50: out past 60, and back within 50.
    expect(dropsAt({ gapIn: 60 }, [55, 55, 55, 61, 55, 50])).toEqual([START, START, START, FAR, FAR, START])
  })

  it("gives the far spec's own step once far, and a trace names the side taken", () => {
    const spec = Drag.fixed(START).pipe(Drag.whenFar(FAR, { gap: 30 }))
    const tracedAt = (gap: number) => Drag.trace(spec, contextOf(), Drag.start(spec, contextOf()), { x: 50 + gap, y: 50 })
    expect([tracedAt(30).tree.side, tracedAt(31).tree.side]).toEqual(["near", "far"])
    // 280 right of the dot the pointer is at (330, 50), which is 180 over where the far state puts the grab.
    const { step } = tracedAt(280)
    expect([step.drop, step.grab, step.gap]).toEqual([FAR, { x: 330, y: 230 }, 180])
  })
})

describe("switchToStateAndFollow (follow)", () => {
  it("jumps to a new state and carries on with a new part", () => {
    const made: Dot = { ...START, made: { x: 50, y: 50 } }
    const spec = Drag.follow(made, "made", Drag.varyWith<Dot>([50, 50], ([x = 0, y = 0]) => ({ ...START, made: { x, y } })))
    const step = drag(spec, [{ x: 140, y: 120 }])
    expect(step.part).toBe("made")
    expect(step.drop.made).toEqual({ x: expect.closeTo(140, 3), y: expect.closeTo(120, 3) })
    // The dot it started from stays put.
    expect(dotOf(step.preview())).toEqual({ x: 50, y: 50 })
  })

  it("takes the page's spec for the new part where it names none", () => {
    const made: Dot = { ...START, made: { x: 50, y: 50 } }
    const context = contextOf(START, "dot", { drag: (state, part) => (part === "made" ? Drag.fixed<Dot>({ ...state, made: { x: 90, y: 50 } }) : undefined) })
    const step = drag(Drag.follow(made, "made"), [{ x: 90, y: 50 }], context)
    expect(step.drop.made).toEqual({ x: 90, y: 50 })
  })
})

describe("withFloating (floating)", () => {
  const states = [at(50, 50), at(150, 50)]

  it("draws the held mark at the pointer over the state it would drop, with a ghost where it lands", () => {
    const step = drag(Drag.closest(states).pipe(Drag.floating({ ghost: true })), [{ x: 140, y: 120 }])
    expect(step.floating).toBe(true)
    const shown = step.preview()
    expect(dotOf(shown)).toEqual({ x: 140, y: 120 })
    expect(dotOf(shown, "ghost:dot")).toEqual({ x: 150, y: 50 })
    expect(PictureOps.find(shown, "ghost:dot")?.opacity).toBe(0.5)
  })

  it("holds the mark on a tether: the pointer's distance from the state's grab, cut by the function", () => {
    const step = drag(Drag.fixed(START).pipe(Drag.floating({ tether: (gap) => Math.min(gap, 30) })), [{ x: 150, y: 50 }])
    expect(dotOf(step.preview())).toEqual({ x: 80, y: 50 })
  })
})

describe("withSnapRadius (snapRadius)", () => {
  it("shows the state dropped whole once the grab comes within the radius of where it puts it", () => {
    // A between shows a blend and drops the nearer end: within 15 of an end, it shows that end whole.
    const spec = Drag.between([at(50, 50), at(250, 50)]).pipe(Drag.snapRadius(15))
    const near = drag(spec, [{ x: 60, y: 50 }])
    expect(near.drop).toEqual(at(50, 50))
    expect(dotOf(near.preview())).toEqual({ x: 50, y: 50 })
    expect(near.grab).toEqual({ x: 50, y: 50 })
    const free = drag(spec, [{ x: 100, y: 50 }])
    expect(dotOf(free.preview()).x).toBeCloseTo(100)
  })

  it("names its two branches when it moves between them, and with chain starts the drag again on a snap", () => {
    const spec = Drag.closest([at(200, 50), at(100, 50)]).pipe(Drag.floating(), Drag.snapRadius(15, { transition: true, chain: true }))
    const far = drag(spec, [{ x: 160, y: 90 }])
    expect(far.path.endsWith("/free")).toBe(true)
    expect(far.chain).toBeUndefined()
    const snapped = Drag.step(spec, contextOf(), Drag.start(spec, contextOf()), { x: 195, y: 55 })
    expect(snapped.path.endsWith("/snapped")).toBe(true)
    expect(snapped.branchTransition).toEqual(Drag.TRANSITION)
    expect(snapped.chain).toEqual({ transition: Drag.TRANSITION })
    expect(snapped.floating).toBe(false)
  })
})

describe("withChaining (chaining)", () => {
  it("starts the drag again from each state it reaches, so each step's change is the next one's start", () => {
    // A closest over the dot's neighbours 40 either way, chained: a long drag walks it along.
    const neighbours = (state: Dot): Drag.Spec<Dot> => Drag.closest([state, at(state.x - 40, state.y), at(state.x + 40, state.y)]).pipe(Drag.chaining())
    const context = contextOf(START, "dot", { drag: (state) => neighbours(state) })
    const points = Array.from({ length: 15 }, (_, index) => ({ x: 50 + (index + 1) * 10, y: 50 }))
    const step = drag(neighbours(START), points, context)
    expect(step.drop).toEqual(at(210, 50))
    expect(step.branchTransition).toEqual(Drag.TRANSITION)
  })
})

describe("onDrop", () => {
  it("changes the state a release keeps, by a value or a function of it", () => {
    const value = drag(Drag.fixed(at(100, 50)).pipe(Drag.onDrop(at(0, 0))), [{ x: 100, y: 50 }])
    expect(value.drop).toEqual(at(0, 0))
    expect(dotOf(value.preview())).toEqual({ x: 100, y: 50 })
    const fn = drag(Drag.fixed(at(100, 50)).pipe(Drag.onDrop((s: Dot) => ({ ...s, y: s.y + 1 }))), [{ x: 100, y: 50 }])
    expect(fn.drop).toEqual(at(100, 51))
  })
})

describe("during", () => {
  it("changes every step's state before it's shown", () => {
    const snapToTen = (s: Dot): Dot => ({ ...s, x: Math.round(s.x / 10) * 10 })
    const step = drag(Drag.vary(START, [["x"], ["y"]]).pipe(Drag.during(snapToTen)), [{ x: 123, y: 80 }])
    expect(step.drop.x).toBe(120)
    expect(dotOf(step.preview()).x).toBe(120)
    expect(step.gap).toBeCloseTo(3, 2)
  })
})

describe("withBranchTransition (branchTransition)", () => {
  it("sets the motion for a change of branch, or none", () => {
    const states = [at(50, 50), at(150, 50)]
    const slow = { duration: 500, easing: "elastic-out" } as const
    expect(drag(Drag.closest(states).pipe(Drag.branchTransition(slow)), [{ x: 140, y: 50 }]).branchTransition).toEqual(slow)
    expect(drag(Drag.closest(states).pipe(Drag.branchTransition(false)), [{ x: 140, y: 50 }]).branchTransition).toBe(false)
  })
})

describe("withDropTransition (dropTransition)", () => {
  it("sets the motion from the last preview to the state dropped, or none", () => {
    const states = [at(50, 50), at(150, 50)]
    expect(drag(Drag.closest(states).pipe(Drag.dropTransition(true)), [{ x: 140, y: 50 }]).dropTransition).toEqual(Drag.TRANSITION)
    expect(drag(Drag.closest(states).pipe(Drag.dropTransition(false)), [{ x: 140, y: 50 }]).dropTransition).toBe(false)
  })
})

describe("trace and tree", () => {
  it("say what each part of a spec found, and which part won", () => {
    const spec = Drag.closest<Dot>([at(50, 50), at(150, 50), Drag.dropTarget("bin", at(330, 230))]).pipe(Drag.floating())
    const context = contextOf()
    const { step, tree } = Drag.trace(spec, context, Drag.start(spec, context), { x: 140, y: 60 })
    expect(tree.tag).toBe("Floating")
    const closest = tree.children[0]!
    expect(closest.tag).toBe("Closest")
    expect(closest.won).toBe("/1")
    expect(closest.children.map((child) => child.gap)).toEqual([expect.closeTo(Math.hypot(90, 10)), expect.closeTo(Math.hypot(10, 10)), Infinity])
    expect(step.drop).toEqual(at(150, 50))
    expect(Drag.tree(spec)).toEqual({
      tag: "Floating",
      path: "",
      label: "floating",
      children: [{
        tag: "Closest",
        path: "",
        label: "closest",
        children: [
          { tag: "Fixed", path: "/0", label: "fixed", children: [] },
          { tag: "Fixed", path: "/1", label: "fixed", children: [] },
          { tag: "DropTarget", path: "/2", label: "drop on bin", children: [] }
        ]
      }]
    })
  })
})
