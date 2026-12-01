import { describe, expect, it } from "@effect/vitest"
import { Mark } from "effect-diagram"
import { type Act, Contact, Verbs } from "effect-diagram/score/act"
import { Cast, Perform, Poses, Scene, Verbs as Parcel } from "../examples/character/index.ts"
import { Envelope } from "../examples/index.ts"

// The proof by a second body (handoffs/character-kit/BRIEF.md, step 4): the verbs any body acts through its rig alone,
// acted by Parcel the box and by an envelope, two bodies that share nothing but the engine. Each verb's every touch is
// read off the picture drawn at its time, and so is the floor under each frame that stands.

const FLOOR = 340
const SIZE = { width: 640, height: 400 }
const SCALE = 0.8
const target = (id: string, x: number, y: number, width: number, height: number): Verbs.Target => ({ id, box: { x, y, width, height } })
const button = target("button", 330, FLOOR - 44, 130, 44)
const link = target("link", 400, FLOOR - 52, 90, 22)
const BOXES = new Map([button, link].map((each) => [each.id, each.box]))
const from = { x: 120, y: FLOOR }

type Acted = Readonly<{ name: string; move: Act.Move<unknown>; picture: (t: number) => Mark.Picture }>

const acted = <M>(body: string, verbs: ReturnType<typeof Verbs.body<M, Verbs.Parts>>, actor: Verbs.Actor<M>, picture: (move: Act.Move<M>, t: number) => Mark.Picture): ReadonlyArray<Acted> =>
  [
    ["travel", verbs.travel(actor, { from, to: { x: 420, y: FLOOR } })] as const,
    ["travel up", verbs.travel(actor, { from, to: { x: 395, y: button.box.y } })] as const,
    ["press", verbs.press(actor, { from, target: button })] as const,
    ["poke", verbs.poke(actor, { from: { x: 250, y: FLOOR }, target: link })] as const
  ].map(([verb, move]) => ({ name: `${body} ${verb}`, move, picture: (t: number) => picture(move, t) }))

const parcelActor = { model: Poses.apply(Cast.make("parcel"), "at-ease"), scale: SCALE, squash: "body.squash" }
const envelopeActor = { model: Envelope.REST, scale: SCALE, squash: "squash" }
const PARCEL = acted("parcel", Verbs.body(Perform.RIG), parcelActor, (move, t) =>
  Scene.draw({ ...move, contacts: [], at: (time) => ({ ...move.at(time), held: [], emote: undefined, trail: 0 }) }, t, { style: "kraft", size: SIZE }))
const ENVELOPE = acted("envelope", Verbs.body(Envelope.RIG), envelopeActor, (move, t) => Envelope.draw(move, t, SIZE, [button, link]))
const BOTH = [...PARCEL, ...ENVELOPE]

/** What a touch is on at its time: a floor's line, or the target's box as its pose has it. */
const on = (move: Act.Move<unknown>, contact: Act.Touched): Mark.Point | Mark.Box => {
  if (contact.target === "floor") return { x: contact.at.x - 320, y: contact.at.y, width: 640, height: 0 }
  const box = BOXES.get(contact.target)
  if (box === undefined) return contact.at
  const pose = move.at(contact.t).targets.find((each) => each.target === contact.target)
  const corners = [{ x: box.x, y: box.y }, { x: box.x + box.width, y: box.y }, { x: box.x, y: box.y + box.height }, { x: box.x + box.width, y: box.y + box.height }].map((corner) => (pose === undefined ? corner : { x: corner.x + pose.dx, y: corner.y + pose.dy }))
  const [xs, ys] = [corners.map((p) => p.x), corners.map((p) => p.y)]
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
}

/** A mark's outline in its own space: a path's points, its curves followed and not their handles; a box's corners. */
const outline = (shape: Mark.Shape): ReadonlyArray<Mark.Point> => {
  if (shape.type !== "path") return shape.type === "ellipse" ? [{ x: shape.cx, y: shape.cy + shape.ry }] : [{ x: shape.x, y: shape.y + shape.height }]
  let at: Mark.Point = { x: 0, y: 0 }
  return shape.segments.flatMap((segment): ReadonlyArray<Mark.Point> => {
    if (segment[0] === "Z") return []
    if (segment[0] !== "C") return [(at = { x: segment[1], y: segment[2] })]
    const [from, [, x1, y1, x2, y2, x, y]] = [at, segment]
    at = { x, y }
    const cubic = (a: number, b: number, c: number, d: number, u: number) => (1 - u) ** 3 * a + 3 * (1 - u) ** 2 * u * b + 3 * (1 - u) * u * u * c + u ** 3 * d
    return Array.from({ length: 32 }, (_, i) => ({ x: cubic(from.x, x1, x2, x, (i + 1) / 32), y: cubic(from.y, y1, y2, y, (i + 1) / 32) }))
  })
}

/** The lowest the body's own marks are drawn on the page. */
const lowest = (picture: Mark.Picture): number =>
  Math.max(...picture.marks.filter((mark) => /(^|\.)body($|\.)/.test(mark.id)).flatMap((mark) => outline(mark.shape).map((point) => Mark.place(mark, point).y)))

describe("the verbs any body has", () => {
  it("are acted by two bodies that share only the engine, each frame the same however it is reached", () => {
    for (const { name, move } of BOTH) {
      const times = [0, 0.2, move.contact, move.length / 2, move.length]
      expect(times.map((t) => move.at(t)), name).toEqual([...times].reverse().map((t) => move.at(t)).reverse())
    }
  })

  it("touch the same points at the same times, whichever body acts them", () => {
    const touches = (moves: ReadonlyArray<Acted>) => moves.map(({ move }) => move.contacts.map(({ t, by, target, at, kind }) => [t, by, target, Math.round(at.x * 1000) / 1000, Math.round(at.y * 1000) / 1000, kind]))
    expect(touches(PARCEL)).toEqual(touches(ENVELOPE))
    expect(touches(PARCEL).flat().map((touch) => touch[2])).toEqual([...Array.from({ length: 7 }, () => "floor"), "button", "link"])
    // A travel up hops along the floor it starts on and up onto the other at its last hop.
    expect(PARCEL[1]?.move.contacts.map((contact) => contact.at.y)).toEqual([FLOOR, FLOOR, button.box.y])
  })

  it("draw whatever touches on what it touches, within a pixel, read off the picture", () => {
    const off: Array<string> = []
    for (const { name, move, picture } of BOTH) {
      for (const contact of move.contacts) {
        const checked = Contact.check(picture(contact.t), { by: "body", at: on(move, contact), t: contact.t, target: contact.target })
        if (checked.problem !== undefined) off.push(`${name}: ${checked.problem.what}`)
      }
    }
    expect(off).toEqual([])
  })

  it("put the envelope's corner on the very point it pokes", () => {
    const [, , , poke] = ENVELOPE
    const contact = poke?.move.contacts[0]
    expect(contact === undefined || poke === undefined ? "none" : Contact.check(poke.picture(contact.t), { by: "body", at: contact.at }).problem).toBeUndefined()
  })

  it("stand on the floor whenever a frame says so, never under it", () => {
    const off: Array<string> = []
    let standing = 0
    for (const { name, move, picture } of BOTH) {
      for (let i = 0; i <= Math.round(move.length * 30); i++) {
        const t = i / 30
        const frame = move.at(t)
        if (frame.floor === undefined) continue
        // Parcel's side panels bow out under a load while his corners stay where they are (Shapes.ts, `bulge`), so
        // tipped over a corner his lower panel dips up to 1.06 px under the line the corner stands on.
        const gap = lowest(picture(t)) - (frame.floor + frame.shake.y)
        if (Math.abs(gap) > (name.startsWith("parcel") ? 1.1 : 1)) off.push(`${name} at ${t.toFixed(3)}: ${gap.toFixed(2)} px`)
        standing++
      }
    }
    expect(off).toEqual([])
    expect(standing).toBeGreaterThan(60)
  })

  it("let any body act the same script: Parcel's own verbs and the envelope's touch the same things in the same order", () => {
    const steps = [Verbs.step("travel", (at) => ({ from: at, to: { x: 250, y: FLOOR } })), Verbs.step("poke", (at) => ({ from: at, target: link })), Verbs.step("press", (at) => ({ from: at, target: button }))]
    const parcel = Verbs.script(Parcel.parcel, { model: parcelActor.model, scale: SCALE }, from, steps)
    const envelope = Verbs.script(Verbs.body(Envelope.RIG), envelopeActor, from, steps)
    const touched = (moves: ReadonlyArray<Act.Move<unknown, Act.Frame<unknown>, Act.Touched>>) => moves.flatMap((move) => move.contacts.filter((contact) => contact.target !== "floor").map((contact) => contact.target))
    expect(touched(parcel)).toEqual(["link", "button"])
    expect(touched(envelope)).toEqual(touched(parcel))
    for (const moves of [parcel, envelope]) for (let i = 1; i < moves.length; i++) expect(moves[i]?.start.x).toBeCloseTo(moves[i - 1]?.end.x ?? Number.NaN, 6)
  })
})
