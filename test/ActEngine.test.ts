import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import type { Mark } from "effect-diagram"
import { Act, Engine } from "effect-diagram/score/act"

// The act contract and the engine over a rig (handoffs/parcel-moves/NOTES.md, "For the library", items 1 to 5 and 9),
// tested on a toy body here so the engine is held apart from Parcel: a post 50 pixels tall that leans, with an arm it
// aims and eyes that look.

type Toy = Readonly<{ lean: number; armX: number; armY: number; look: number; breath: number }>
const REST: Toy = { lean: 0, armX: 0, armY: -30, look: 0, breath: 0 }
const RIG: Engine.Rig<Toy, "top" | "bottom" | "arm"> = {
  anchor: () => ({ x: 0, y: 0 }),
  // The top leans over its foot: `lean` radians clockwise.
  touch: (model, by) => (by === "bottom" ? { x: 0, y: 0 } : by === "top" ? { x: 50 * Math.sin(model.lean), y: -50 * Math.cos(model.lean) } : { x: model.armX, y: model.armY }),
  aim: (model, by, at, weight) => (by === "arm" ? { ...model, armX: model.armX + (at.x - model.armX) * weight, armY: model.armY + (at.y - model.armY) * weight } : by === "look" ? { ...model, look: at.x } : undefined),
  set: (model, values) => ({ ...model, ...values }),
  get: (model, key) => (key === "lean" ? model.lean : 0),
  mix: (a, b, p) => ({ lean: a.lean + (b.lean - a.lean) * p, armX: a.armX + (b.armX - a.armX) * p, armY: a.armY + (b.armY - a.armY) * p, look: a.look + (b.look - a.look) * p, breath: a.breath }),
  idle: (model, t) => ({ ...model, breath: Math.sin(t) }),
  tip: { key: "lean", most: 1.3 }
}
const near = (a: Mark.Point, b: Mark.Point, digits = 6): void => {
  expect(a.x).toBeCloseTo(b.x, digits)
  expect(a.y).toBeCloseTo(b.y, digits)
}

describe("the act contract", () => {
  it("reads and writes a touch, a target's pose and an accent as JSON, and poses a point as CSS does", () => {
    const pose = { t: 1.2, target: "button", dx: 0, dy: 4, sx: 1, sy: 0.9, rotate: 90, origin: { x: 100, y: 50 } }
    expect(Schema.encodeSync(Act.TargetPose)(Schema.decodeUnknownSync(Act.TargetPose)(pose))).toEqual(pose)
    near(Act.posed(pose, { x: 110, y: 50 }), { x: 100, y: 64 })
    expect(Act.css(pose)).toEqual({ transformOrigin: "100px 50px", transform: "translate(0px, 4px) rotate(90deg) scale(1, 0.9)" })
    const touch = { t: 0.4, by: "bottom", target: "floor", at: { x: 1, y: 2 }, kind: "land" }
    expect(Schema.decodeUnknownSync(Act.Touched)(touch)).toEqual(touch)
    expect(() => Schema.decodeUnknownSync(Act.Accent)({ kind: "boom", at: { x: 0, y: 0 }, age: 0, life: 1, size: 1 })).toThrow()
  })

  it("keeps an accent alive over its life, and draws each by its kind under its place in the list", () => {
    const sparks: ReadonlyArray<Act.Spark> = [{ kind: "burst", t: 0.5, life: 0.2, at: { x: 0, y: 0 }, size: 10 }, { kind: "word", t: 0.6, life: 0.5, at: { x: 5, y: 5 }, size: 20, text: "THUMP" }]
    expect(Act.alive(sparks, 0.4)).toEqual([])
    expect(Act.alive(sparks, 0.65).map((accent) => [accent.kind, Math.round(accent.age * 100)])).toEqual([["burst", 15], ["word", 5]])
    const box = (accent: Act.Accent, id: string, p: number): ReadonlyArray<Mark.Mark> => [{ id, role: accent.kind, of: [], shape: { type: "box", x: accent.at.x, y: accent.at.y, width: p, height: p } }]
    const drawers: Act.Drawers = { burst: box, dust: box, speed: box, word: box, postmark: box, ink: box, select: box }
    const drawn = Act.draw(Act.alive(sparks, 0.65), drawers, "fx", (accent) => accent.kind === "word")
    expect(drawn.map((mark) => mark.id)).toEqual(["fx.1"])
    expect(drawn[0]?.shape.type === "box" ? drawn[0].shape.width : 0).toBeCloseTo(0.1, 9)
  })

  it("poses a picture's touched marks as CSS poses an element, and leaves the rest", () => {
    // A node 100 by 40 with a dot on it and an edge out, squashed under a slam about its bottom middle and pushed 10 across.
    const node: Mark.Mark = { id: "node:hub", role: "node", of: ["nodes", 0], shape: { type: "box", x: 0, y: 0, width: 100, height: 40, radius: 8 } }
    const dot: Mark.Mark = { id: "node:hub.dot", role: "dot", of: ["nodes", 0], shape: { type: "ellipse", cx: 50, cy: 20, rx: 4, ry: 4 } }
    const edge: Mark.Mark = { id: "edge:hub>air", role: "edge", of: ["edges", 0], shape: { type: "path", segments: [["M", 100, 20], ["L", 200, 20]] } }
    const picture: Mark.Picture = { width: 300, height: 100, marks: [node, dot, edge] }
    const squash = { t: 0, target: "node:hub", dx: 10, dy: 0, sx: 1.2, sy: 0.5, rotate: 0, origin: { x: 50, y: 40 } }
    const thingOf = (mark: Mark.Mark): string | undefined => (mark.role === "edge" ? undefined : "node:hub")
    const [box, ellipse, line] = Act.pose(picture, [squash], thingOf).marks
    // Each corner goes where Act.posed puts it, as the element's transform would.
    const corner = Act.posed(squash, { x: 0, y: 0 })
    near({ x: box?.shape.type === "box" ? box.shape.x : NaN, y: box?.shape.type === "box" ? box.shape.y : NaN }, corner)
    expect(box?.shape).toMatchObject({ width: 120, height: 20, radius: 4 })
    expect(ellipse?.shape).toMatchObject({ cx: 60, cy: 30, rx: 4.8, ry: 2 })
    expect(line).toBe(edge)
    // A turn is the mark's own, about the origin where the move takes it; a pose at rest changes nothing.
    const tipped = Act.pose(picture, [{ ...squash, sx: 1, sy: 1, rotate: 12 }]).marks[0]
    expect(tipped?.turn).toEqual({ angle: 12, x: 60, y: 40 })
    expect(Act.pose(picture, [Act.rest("node:hub", 0, { x: 0, y: 0 })])).toBe(picture)
  })
})

describe("the engine", () => {
  it("brings each key in over its time from wherever the last had got to, and holds it", () => {
    const keys = [{ t: 0, model: REST }, { t: 1, model: { ...REST, lean: 1 }, dur: 0.5 }, { t: 1.2, model: { ...REST, lean: -1 }, dur: 0.4 }] as const
    const at = (t: number): number => Engine.keyed(RIG.mix, keys, t, { dur: 0.1, ease: (p) => p }).lean
    expect(at(0.9)).toBe(0)
    expect(at(1.1)).toBeCloseTo(0.2, 9)
    // The third starts from 0.4, where the second had got to, and is halfway at 1.4.
    expect(at(1.4)).toBeCloseTo(-0.3, 9)
    expect(at(9)).toBe(-1)
  })

  it("walks a path apart from its timing, bowed by its arc", () => {
    const spots = [{ t: 0, at: { x: 0, y: 100 } }, { t: 1, at: { x: 100, y: 100 }, dur: 1, arc: 30 }] as const
    expect(Engine.spotted(spots, 1.5)).toEqual({ x: 50, y: 70 })
    expect(Engine.spotted(spots, 1.5)).toEqual(Engine.spotted([spots[0], { ...spots[1], ease: (p) => p }], 1.5))
  })

  it("solves one number by halving, either way, and reads the band it reaches", () => {
    expect(Engine.solve((x) => x * x, 2, 0, 2)).toBeCloseTo(Math.SQRT2, 4)
    expect(Engine.solve((x) => 10 - x, 7, 0, 5)).toBeCloseTo(3, 4)
    expect(Engine.solve((x) => x, 9, 0, 5)).toBe(5)
    expect(Engine.solve((x) => x, -1, 0, 5)).toBe(0)
    expect(Engine.band((x) => Math.sin(x), 0, Math.PI)).toEqual({ low: 0, high: 1 })
    // The post's top, 50 over its foot upright, comes to 25 over it leaned 60 degrees.
    expect(Engine.tipTo(RIG, REST, "top", { x: 1, y: 0 }, 25, 1)).toBeCloseTo(-Math.PI / 3, 4)
  })

  it("finds the first number that brings a rise and a fall to a goal, as the band it reads reaches", () => {
    // Up from 0 to near 1 and down to -0.2 over 0 to π, as a flat box's far corner goes as it tips: halving across the
    // whole of it takes it as falling and stops at its start, where 0 is under the goal.
    const f = (x: number) => Math.sin(x) - (0.2 * x) / Math.PI
    expect(Engine.solve(f, 0.9, 0, Math.PI)).toBe(0)
    const found = Engine.first(f, 0.9, 0, Math.PI)
    expect(f(found)).toBeCloseTo(0.9, 4)
    expect(found).toBeLessThan(Math.PI / 2)
    // Past its band, the read nearest the goal: its top for a goal above it.
    expect(f(Engine.first(f, 2, 0, Math.PI))).toBeCloseTo(Engine.band(f, 0, Math.PI).high, 9)
    // Where f only falls or rises, the number `solve` finds.
    expect(Engine.first((x) => 10 - x, 7, 0, 5)).toBeCloseTo(Engine.solve((x) => 10 - x, 7, 0, 5), 4)
    expect(Engine.first((x) => x, 9, 0, 5)).toBe(5)
    expect(Engine.first((x) => x, -1, 0, 5)).toBe(0)
  })

  const plan: Engine.Plan<Toy, "top" | "bottom" | "arm", { said: string }> = {
    name: "tap",
    verb: "poke",
    length: 2,
    contact: 1,
    contacts: [{ t: 1, by: "top", target: "bell", at: { x: 240, y: 160 }, kind: "press" }],
    keys: [{ t: 0, model: REST }],
    spots: [{ t: 0, at: { x: 200, y: 200 } }],
    scale: 1,
    pin: (t) => (t >= 0.5 && t < 1.5 ? { by: "top", at: { x: 240, y: 160 }, floor: 200 } : undefined),
    look: () => ({ x: 300, y: 150 }),
    freezes: [{ t: 1, hold: 0.125, shake: 2 }],
    extra: (t) => ({ said: t < 1 ? "" : "ding" })
  }
  const move = Engine.build(RIG, plan)

  it("holds a pinned part on its point, the body on its floor tipped until the part is as high", () => {
    const frame = move.at(move.contact)
    expect(frame.place.y).toBe(200)
    // To a thousandth of a pixel: the tip is solved to a hundred-thousandth of a radian.
    near(Engine.toScene(RIG.anchor(frame.model), frame.place, RIG.touch(frame.model, "top")), { x: 240, y: 160 }, 3)
    expect(frame.said).toBe("ding")
    expect(move.at(0.2).model.lean).toBe(0)
  })

  it("adds a body's own to a frame and never lets them stand in for the engine's", () => {
    const own = Engine.build(RIG, { ...plan, extra: (t) => ({ said: "", t: t + 99, place: { x: 0, y: 0, scale: 9 } }) }).at(0.5)
    expect([own.t, own.place.scale, own.said]).toEqual([0.5, 1, ""])
  })

  it("aims a part the rig aims, and leaves the body where it stands", () => {
    const aimed = Engine.build(RIG, { ...plan, pin: () => ({ by: "arm", at: { x: 230, y: 150 } }) }).at(0.7)
    expect(aimed.place).toEqual({ x: 200, y: 200, scale: 1 })
    expect([aimed.model.armX, aimed.model.armY]).toEqual([30, -50])
    // Its eyes on the look's point, 100 to its right in its own picture.
    expect(aimed.model.look).toBe(100)
  })

  it("freezes on the touch: the hold's frames are its frame, shaken, and what follows is later by the hold", () => {
    expect(move.length).toBe(2.125)
    expect(move.contacts[0]?.t).toBe(1)
    expect(move.at(1.1).model).toEqual(move.at(1).model)
    expect(Math.hypot(move.at(1.03).shake.x, move.at(1.03).shake.y)).toBeGreaterThan(1)
    expect(move.at(1.625).model).toEqual(Engine.build(RIG, { ...plan, freezes: [] }).at(1.5).model)
  })

  it("is a pure function of its time, and plays one move after another with their touches in order", () => {
    const times = [0, 0.3, 1, 1.05, 1.7, 2.1]
    expect(times.map((t) => move.at(t))).toEqual([...times].reverse().map((t) => move.at(t)).reverse())
    const both = Act.seq([move, move], RIG.mix)
    expect(both.length).toBe(4.25)
    expect(both.contacts.map((contact) => contact.t)).toEqual([1, 3.125])
    expect(Act.track(both, 10)).toHaveLength(0)
  })

  it("keeps the pose a move leaves its target in through the moves after it, until one poses it again", () => {
    const pressed = { ...Act.rest("bell", 0, { x: 240, y: 170 }), dy: 4 }
    const leaves = Engine.build(RIG, { ...plan, after: [pressed] })
    const posing = Engine.build(RIG, { ...plan, targets: (t) => (t > 0.5 ? [Act.rest("bell", t, pressed.origin)] : []) })
    const played = Act.seq([leaves, move, posing], RIG.mix)
    const bell = (t: number): ReadonlyArray<number> => played.at(t).targets.filter((pose) => pose.target === "bell").map((pose) => pose.dy)
    expect([bell(1), bell(3), bell(4.4), bell(5)]).toEqual([[], [4], [4], [0]])
    expect(played.after).toEqual([])
  })
})
