/**
 * Seek, motion chosen as dragology chooses a drag: the algebra as Schema'd data, each spec and goal read off a toy
 * body's drawing, the plan's problems, and properties over random specs: a frame is the same whatever order frames are
 * asked in, a plan is the same however often it is solved, and every way a spec can fail is a Problem, never a throw.
 */
import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import type { Mark, Problem } from "effect-diagram"
import { Seek } from "effect-diagram/score/seek"

// A toy body: a box at x, y on a 400 by 300 room, `open` wider, beside a floor tile and a shelf.
type Toy = Readonly<{ x: number; y: number; open: number }>
const REST: Toy = { x: 10, y: 10, open: 0 }
const box = (id: string, x: number, y: number, width: number, height: number): Mark.Mark =>
  ({ id, role: "node", of: [], shape: { type: "box", x, y, width, height } }) as Mark.Mark
const draw = (s: Toy): Mark.Picture => ({
  width: 400,
  height: 300,
  marks: [box("ball.body", s.x, s.y, 20 + 10 * s.open, 20), box("floor", 100, 200, 80, 10), box("shelf", 300, 60, 60, 10)]
})
const context: Seek.Context<Toy> = { start: REST, draw, room: { width: 400, height: 300 } }
const put = (path: string, value: number): Problem.Edit => ({ op: "replace", path, value })

describe("the algebra is data", () => {
  it("decodes and encodes every spec, goal and key, and refuses a spec it doesn't know", () => {
    const act: Seek.Act = {
      id: "all",
      mark: 1000,
      hold: 100,
      keys: [
        { at: -400, base: "from", spec: { _tag: "Fixed", patch: [put("/x", 1)] }, ease: "linear" },
        {
          at: 0,
          base: "before",
          spec: {
            _tag: "During",
            patch: [put("/open", 1)],
            spec: {
              _tag: "Closest",
              stickiness: 2,
              specs: [
                { _tag: "Vary", paths: ["/x", "/y"], start: [null, 4], low: [0, 0], high: [400, 300], constraint: { _tag: "And", all: [{ _tag: "LessThan", a: { path: "/x" }, b: 390 }, { _tag: "InOrder", terms: [0, { path: "/y" }, 300] }] } },
                { _tag: "Between", specs: [{ _tag: "Fixed", patch: [] }, { _tag: "Fixed", patch: [put("/y", 5)] }], weights: [0.5, 0.5] },
                { _tag: "WhenFar", near: { _tag: "Fixed", patch: [] }, far: { _tag: "Fixed", patch: [put("/x", 0)] }, gap: 10 }
              ]
            }
          },
          goals: [
            { _tag: "Touch", part: "body", on: "floor", toward: { x: 0, y: 1 }, bite: 4, within: 1 },
            { _tag: "Reach", part: "body", at: { x: 1, y: 2 }, anchor: { x: 0.5, y: 1 } },
            { _tag: "InView", parts: ["body"], pad: 4, weight: 4 },
            { _tag: "Share", part: "body", of: 0.2, within: 0.05 }
          ],
          ease: { kind: "bezier", x1: 0.4, y1: 0, x2: 0.6, y2: 1 },
          arc: { path: "/y", by: -20 },
          settle: { path: "/open", by: 0.2, hz: 3, decay: 4 },
          through: true
        }
      ],
      paths: [{ goals: [{ _tag: "InView", parts: ["body"] }], samples: [{ at: -200, patch: [] }], vary: { paths: ["/x"] }, most: 2 }]
    }
    const decoded = Schema.decodeUnknownSync(Seek.Act)(JSON.parse(JSON.stringify(act)))
    expect(Schema.encodeSync(Seek.Act)(decoded)).toEqual(JSON.parse(JSON.stringify(act)))
    expect(() => Schema.decodeUnknownSync(Seek.Spec)({ _tag: "Snap", patch: [] })).toThrow()
    expect(() => Schema.decodeUnknownSync(Seek.Goal)({ _tag: "Touch", part: "body" })).toThrow()
  })
})

describe("a spec read off the drawing", () => {
  it("varies numbers until a part touches a target the way it goes, read off the marks", () => {
    const { solved } = Seek.solve({ _tag: "Vary", paths: ["/x", "/y"] }, [{ _tag: "Touch", part: "body", on: "floor", toward: { x: 0, y: 1 }, bite: 10 }], context, REST)
    expect(solved.readings[0]?.met).toBe(true)
    const body = Seek.boxOf(draw(solved.state), "body")!
    expect(Math.abs(body.y + body.height - 200)).toBeLessThanOrEqual(1)
    // The bite: the body covers 10 px of the floor across, to the goal's pixel, not its corner.
    expect(Math.min(body.x + body.width, 180) - Math.max(body.x, 100)).toBeGreaterThanOrEqual(9)
  })

  it("keeps the candidate that meets the goals, nearer first on a tie, and remembers the winner as plain data", () => {
    const specs: ReadonlyArray<Seek.Spec> = [{ _tag: "Fixed", patch: [put("/x", 0), put("/y", 0)] }, { _tag: "Fixed", patch: [put("/x", 300), put("/y", 40)] }]
    const { solved, memory } = Seek.solve({ _tag: "Closest", specs }, [{ _tag: "Touch", part: "body", on: "shelf", toward: { x: 0, y: 1 } }], context, REST)
    expect(solved.state.x).toBe(300)
    expect(solved.branch).toContain("/1/")
    expect(JSON.parse(JSON.stringify(memory))).toEqual(memory)
  })

  it("blends candidates by weight, switches far with a hysteresis, and composes a patch after a spec", () => {
    const between = Seek.solve({ _tag: "Between", specs: [{ _tag: "Fixed", patch: [put("/x", 0)] }, { _tag: "Fixed", patch: [put("/x", 100)] }], weights: [0.25, 0.75] }, [], context, REST)
    expect(between.solved.state.x).toBeCloseTo(75, 9)
    const far: Seek.Spec = { _tag: "WhenFar", near: { _tag: "Vary", paths: ["/x"], low: [0], high: [50] }, far: { _tag: "Fixed", patch: [put("/x", 300), put("/y", 40)] }, gap: 20 }
    const goal: Seek.Goal = { _tag: "Touch", part: "body", on: "shelf", toward: { x: 0, y: 1 } }
    const once = Seek.solve(far, [goal], context, REST)
    expect(once.solved.state.x).toBe(300)
    const during = Seek.solve({ _tag: "During", patch: [put("/open", 2)], spec: { _tag: "Fixed", patch: [put("/x", 5)] } }, [], context, REST)
    expect(during.solved.state).toEqual({ x: 5, y: 10, open: 2 })
  })

  it("holds a vary to its constraint before its goals", () => {
    const { solved } = Seek.solve(
      { _tag: "Vary", paths: ["/x", "/y"], constraint: { _tag: "LessThan", a: { path: "/x" }, b: 50 } },
      [{ _tag: "Reach", part: "body", at: { x: 200, y: 100 } }],
      context,
      REST
    )
    expect(solved.state.x).toBeLessThan(50.5)
    expect(solved.readings[0]?.met).toBe(false)
  })

  it("weighs one goal's pixel against another's", () => {
    // In view of the room, and at x 600, past its edge: both can't be met. Weighed the same, the body ends half way
    // between; in view weighing ten times, within a few pixels of the edge.
    const out = (weight: number) => {
      const goals: ReadonlyArray<Seek.Goal> = [{ _tag: "InView", parts: ["body"], weight }, { _tag: "Reach", part: "body", at: { x: 600, y: 20 }, anchor: { x: 0, y: 0.5 } }]
      const { solved } = Seek.solve({ _tag: "Vary", paths: ["/x"], low: [-1000], high: [1000] }, goals, context, REST)
      return solved.state.x + 20 - 400
    }
    expect(out(1)).toBeGreaterThan(100)
    expect(out(10)).toBeLessThan(3)
  })
})

describe("a plan in time", () => {
  const drop: Seek.Act = {
    id: "drop",
    mark: 1000,
    keys: [
      { at: -500, base: "from", spec: { _tag: "Fixed", patch: [] } },
      { at: 0, spec: { _tag: "Vary", paths: ["/x", "/y"] }, goals: [{ _tag: "Touch", part: "body", on: "floor", toward: { x: 0, y: 1 } }], arc: { path: "/y", by: -60 } },
      { at: 300, spec: { _tag: "Fixed", patch: [put("/open", 1)] }, settle: { path: "/open", by: 0.3, hz: 3, decay: 5 } }
    ]
  }

  it("lands the main key on its mark, blends the keys between, bows on the way and rocks after", () => {
    const plan = Seek.resolve([drop], context)
    expect(plan.problems).toEqual([])
    const landed = Seek.frame(plan, 1000)
    expect(Seek.read([{ _tag: "Touch", part: "body", on: "floor", toward: { x: 0, y: 1 } }], draw(landed), context.room)[0]?.met).toBe(true)
    // Half way in, the arc lifts the straight blend by its whole bow.
    const straight = (REST.y + landed.y) / 2
    expect(Seek.frame(plan, 750).y).toBeCloseTo(straight - 60, 6)
    // After the last key, the settle rocks and dies away.
    expect(Seek.frame(plan, 1400).open).not.toBeCloseTo(1, 3)
    expect(Seek.frame(plan, 4000).open).toBeCloseTo(1, 3)
  })

  it("passes a key through where the moves either side of it both move, and stops on one that asks to, through: false", () => {
    const keys = (through: boolean): Seek.Act => ({
      id: "line",
      mark: 1000,
      keys: [
        { at: -1000, base: "from", spec: { _tag: "Fixed", patch: [put("/x", 0)] } },
        { at: -500, spec: { _tag: "Fixed", patch: [put("/x", 100)] }, ease: { kind: "bezier", x1: 0.42, y1: 0, x2: 0.58, y2: 1 }, through },
        { at: 0, spec: { _tag: "Fixed", patch: [put("/x", 200)] }, ease: { kind: "bezier", x1: 0.42, y1: 0, x2: 0.58, y2: 1 } }
      ]
    })
    const speedAt = (plan: Seek.Plan<Toy>, ms: number) => (Seek.frame(plan, ms + 1).x - Seek.frame(plan, ms - 1).x) / 2
    const stops = Seek.resolve([keys(false)], context)
    const passes = Seek.resolve([keys(true)], context)
    expect(Math.abs(speedAt(stops, 500))).toBeLessThan(0.01)
    expect(speedAt(passes, 500)).toBeGreaterThan(0.15)
    expect(passes.acts[0]?.keys[1]?.pass).toBe(true)
    // Both still land each key on its time.
    expect(Seek.frame(passes, 500).x).toBeCloseTo(100, 9)
    expect(Seek.frame(passes, 1000).x).toBeCloseTo(200, 9)
  })

  it("holds a path's goals between the keys, putting in a key where the blend misses, and reports one it can't meet", () => {
    // From the left to the right of the room, through a blend that would leave it: the body must stay above y 40.
    const act = (most: number, high: number): Seek.Act => ({
      id: "over",
      mark: 1000,
      keys: [
        { at: -1000, base: "from", spec: { _tag: "Fixed", patch: [put("/x", 10), put("/y", 10)] } },
        { at: 0, spec: { _tag: "Fixed", patch: [put("/x", 360), put("/y", 10)] } }
      ],
      paths: [
        {
          goals: [{ _tag: "Reach", part: "body", at: { x: 0, y: 0 }, anchor: { x: 0, y: 0 }, within: 1e6 }, { _tag: "InView", parts: ["body"], pad: 0 }],
          samples: Array.from({ length: 11 }, (_, i) => ({ at: -1000 + i * 100, patch: [] })),
          vary: { paths: ["/y"], low: [0], high: [high] },
          most
        }
      ]
    })
    // A path met on its keys alone puts nothing in.
    const plain = Seek.resolve([act(3, 280)], context)
    expect(plain.acts[0]?.keys.length).toBe(2)
    expect(plain.problems).toEqual([])
    // A room too small for the blend: every sample past it is out of view; the path puts keys in, and reports.
    const small: Seek.Context<Toy> = { ...context, room: { width: 200, height: 300 } }
    const tight = Seek.resolve([act(2, 280)], small)
    expect(tight.problems.map((p) => p.code)).toContain("seek-path")
    expect(tight.acts[0]?.keys.some((k) => k.branch.endsWith("/via"))).toBe(true)
  })

  it("patches the state an act starts from by its enter before any key is solved, and sets the clock as it plays", () => {
    type Clocked = Toy & Readonly<{ ms: number; lid?: Readonly<{ x: number }> }>
    const clocked: Seek.Context<Clocked> = { start: { ...REST, ms: 0 }, draw, room: context.room, clock: "/ms" }
    // The lid isn't in the state until the act brings it on, and the main key searches its number for the shelf.
    const lift: Seek.Act = {
      id: "lift",
      mark: 1000,
      enter: [{ op: "add", path: "/lid", value: { x: 0 } }],
      keys: [
        { at: -400, base: "from", spec: { _tag: "Fixed", patch: [] } },
        { at: 0, spec: { _tag: "During", patch: [], spec: { _tag: "Vary", paths: ["/lid/x", "/x"], low: [0, 0], high: [10, 400] } }, goals: [{ _tag: "Reach", part: "body", at: { x: 300, y: 10 }, anchor: { x: 0, y: 0 } }] }
      ]
    }
    const plan = Seek.resolve([lift], clocked)
    expect(plan.problems).toEqual([])
    expect(plan.acts[0]?.keys[0]?.state.lid).toEqual({ x: 0 })
    expect(Seek.frame(plan, 1000).x).toBeCloseTo(300, 3)
    expect([600, 800, 1000, 2500].map((ms) => Seek.frame(plan, ms).ms)).toEqual([600, 800, 1000, 2500])
    // Before the act, the state is the context's, its clock untouched.
    expect(Seek.frame(plan, 100).ms).toBe(0)
    // An enter that names a place the state doesn't have is a problem, and the act isn't planned.
    const missed = Seek.resolve([{ ...lift, enter: [{ op: "replace", path: "/lid/x", value: 1 }] }], clocked)
    expect(missed.problems.map((p) => `${p.code} ${p.path}`)).toEqual(["seek-enter /0/enter"])
    expect(missed.acts).toEqual([])
  })

  it("reports each way a plan fails as a Problem with a path into the acts, and a change where one fixes it", () => {
    const plan = Seek.resolve(
      [
        drop,
        { id: "too-soon", mark: 1100, keys: [{ at: 0, spec: { _tag: "Fixed", patch: [put("/nope/x", 1)] } }] },
        { id: "unreachable", mark: 3000, keys: [{ at: 0, spec: { _tag: "Vary", paths: ["/x"], low: [0], high: [30] }, goals: [{ _tag: "Reach", part: "body", at: { x: 300, y: 50 } }] }] },
        { id: "no-main", mark: 5000, keys: [{ at: 10, spec: { _tag: "Fixed", patch: [] } }] },
        { id: "backwards", mark: 6000, keys: [{ at: 0, spec: { _tag: "Fixed", patch: [] } }, { at: -10, spec: { _tag: "Fixed", patch: [] } }] }
      ],
      context
    )
    const codes = plan.problems.map((p) => `${p.code} ${p.path}`)
    expect(codes).toContain("seek-room /1/mark")
    expect(codes).toContain("seek-spec /1/keys/0/patch")
    expect(codes).toContain("seek-unmet /2/keys/0/goals/0")
    expect(codes).toContain("seek-no-main /3/keys")
    expect(codes).toContain("seek-key-order /4/keys/1/at")
    expect(plan.problems.find((p) => p.code === "seek-room")?.change).toEqual({ op: "replace", path: "/1/mark", value: 1200 })
  })

  it("reports a draw that throws on a candidate, and goes on", () => {
    const throwing: Seek.Context<Toy> = { ...context, draw: (s) => (s.open > 1 ? (() => { throw new Error("too open") })() : draw(s)) }
    const plan = Seek.resolve([{ id: "open", mark: 0, keys: [{ at: 0, spec: { _tag: "Fixed", patch: [put("/open", 2)] }, goals: [{ _tag: "InView", parts: ["body"] }] }] }], throwing)
    expect(plan.problems.map((p) => p.code)).toContain("seek-draw")
  })
})

// ---------------------------------------------------------------------------------------------- random specs

/** A small random spec over the toy's numbers, and now and then a path it doesn't have. */
const specOf = (next: () => number, depth: number): Seek.Spec => {
  const paths = ["/x", "/y", "/open", "/nope"]
  const pick = <A>(xs: ReadonlyArray<A>): A => xs[Math.floor(next() * xs.length) % xs.length]!
  const leaf = (): Seek.Spec =>
    next() < 0.5
      ? { _tag: "Fixed", patch: [put(pick(paths), Math.round(next() * 300))] }
      : { _tag: "Vary", paths: [pick(paths.slice(0, 3))], low: [0], high: [300] }
  if (depth <= 0) return leaf()
  const kind = Math.floor(next() * 5)
  if (kind === 0) return { _tag: "Closest", specs: [specOf(next, depth - 1), specOf(next, depth - 1)] }
  if (kind === 1) return { _tag: "Between", specs: [specOf(next, depth - 1), specOf(next, depth - 1)], weights: [next(), next()] }
  if (kind === 2) return { _tag: "WhenFar", near: specOf(next, depth - 1), far: specOf(next, depth - 1), gap: 10 + next() * 40 }
  if (kind === 3) return { _tag: "During", patch: [put(pick(paths.slice(0, 3)), Math.round(next() * 2))], spec: specOf(next, depth - 1) }
  return leaf()
}
const goalOf = (next: () => number): Seek.Goal => {
  const kind = Math.floor(next() * 4)
  if (kind === 0) return { _tag: "Touch", part: "body", on: next() < 0.5 ? "floor" : "shelf", toward: { x: 0, y: 1 } }
  if (kind === 1) return { _tag: "Reach", part: "body", at: { x: Math.round(next() * 400), y: Math.round(next() * 300) } }
  if (kind === 2) return { _tag: "InView", parts: ["body"], pad: 5 }
  return { _tag: "Share", part: "body", of: 0.05 + next() * 0.1 }
}
const Seed = Schema.Struct({ seed: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 2 ** 30 })), acts: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 4 })) })
const randomOf = (seed: number) => {
  let s = seed
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const actsOf = (seed: number, count: number): ReadonlyArray<Seek.Act> => {
  const next = randomOf(seed)
  return Array.from({ length: count }, (_, i) => ({
    id: `act ${i}`,
    mark: 600 + i * Math.round(300 + next() * 900),
    keys: [
      { at: -Math.round(100 + next() * 400), base: "from" as const, spec: specOf(next, 1) },
      { at: 0, spec: specOf(next, 2), goals: next() < 0.8 ? [goalOf(next)] : [], through: next() < 0.5 },
      { at: Math.round(100 + next() * 300), spec: specOf(next, 1), ease: "cubic-out" as const }
    ]
  }))
}

describe("random specs", () => {
  it.prop("solve the same plan however often, and give the same frame in any order", { random: Seed }, ({ random }) => {
    const acts = actsOf(random.seed, random.acts)
    const a = Seek.resolve(acts, context)
    const b = Seek.resolve(acts, context)
    expect(JSON.stringify(b)).toEqual(JSON.stringify(a))
    const end = Math.max(...a.acts.map((act) => act.end)) + 500
    const times = Array.from({ length: 24 }, (_, i) => Math.round((i * end) / 23))
    const forward = times.map((ms) => Seek.frame(a, ms))
    const shuffled = [...times].map((ms, i) => [ms, (i * 7919) % 24] as const).sort((x, y) => x[1] - y[1])
    const backward = new Map(shuffled.map(([ms]) => [ms, Seek.frame(a, ms)]))
    times.forEach((ms, i) => expect(backward.get(ms)).toEqual(forward[i]))
  })

  it.prop("never throw, and make every failure a Problem whose path is in the acts", { random: Seed }, ({ random }) => {
    const acts = actsOf(random.seed, random.acts)
    const plan = Seek.resolve(acts, context)
    for (const problem of plan.problems) {
      const [, index] = problem.path.split("/")
      expect(acts[Number(index)], problem.path).toBeDefined()
    }
    // Each key's unmet goal is reported, at its place.
    plan.acts.forEach((act, i) =>
      act.keys.forEach((key, j) =>
        key.readings.forEach((reading) => {
          if (!reading.met) expect(plan.problems.some((p) => p.code === "seek-unmet" && p.path === `/${i}/keys/${j}/goals/${reading.goal}`)).toBe(true)
        })
      )
    )
    // A patch of a path the toy doesn't have is a seek-spec problem, never a state with it.
    const nope = JSON.stringify(acts).includes("/nope")
    if (nope) expect(plan.problems.some((p) => p.code === "seek-spec") || plan.acts.every((act) => act.keys.every((k) => !("nope" in (k.state as object))))).toBe(true)
    plan.acts.forEach((act) => act.keys.forEach((k) => expect("nope" in (k.state as object)).toBe(false)))
  })
})
