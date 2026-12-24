/**
 * Posing Parcel by drag (DESIGN-3 §10): a drop that moved a layer by hand saves it as a pose, which the layer holds,
 * and a pose made by hand is the state a script's `Posed` of its name reaches. A drop on a pose already named saves
 * nothing. Each of Parcel's own drags, replayed from a press, poses the part pressed; each state is guessed where a
 * render puts the part; and the drags keep the feel laws.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Actor from "effect-diagram/Actor"
import type * as Board from "effect-diagram/Board"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Page from "effect-diagram/Page"
import * as Part from "effect-diagram/Part"
import * as Patch from "effect-diagram/Patch"
import * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Stream from "effect/Stream"
import * as Body from "../src/Body.ts"
import * as Drawing from "../src/Drawing.ts"
import { Moving } from "../src/Motion.ts"
import * as Poses from "../src/Poses.ts"
import * as Posing from "../src/Posing.ts"
import { acted, offstage, posedAs, type State } from "../src/State.ts"
import { update } from "../src/Update.ts"

/** Parcel standing on the page, at ease. */
const standing: State = {
  ...offstage(1, { mittens: true }),
  on: "page",
  place: { x: 200, y: 350, scale: 1, rotate: 0 }
}

/** Parcel in a pose of the table. */
const posed = (state: State, name: string): State => Option.getOrElse(posedAs(state, name), () => state)

/** A drop onto a state: what a drag's last frame carries. */
const onto = (from: State, to: State, label: string): Diagram.Choice => ({
  key: label,
  gesture: "custom",
  label,
  patch: Patch.diff(Moving)(from, to),
  layout: []
})

/** The state a drop's choice lands on. */
const landed = (from: State, choice: Diagram.Choice): State =>
  Result.getOrThrow(Patch.apply(Moving)(from, choice.patch))

/** The state a script reaches with `Posed` of each name in turn, from a state that has the poses made by hand. */
const scripted = (from: State, ...names: ReadonlyArray<string>) =>
  Effect.reduce(names, () => from, (state, name) => update(state, Script.Posed.make({ name }))).pipe(
    Effect.provide(Page.layerOf(Page.snapshotOf({}, VIEW)))
  )
const VIEW = { x: 0, y: 0, width: 400, height: 400 }

/** A drop that squashed and sheared the box by hand, from a state. */
const squashed = (from: State): Diagram.Choice =>
  onto(from, { ...from, numbers: Poses.setting(from.numbers, { "body.squash": 0.85, "body.rack": 0.2 }) }, "Squash")

/** A press on a part, across the middle of its main mark. */
const middle = (key: string, at: Scene.Point): Posing.Pressed => ({ key, at, grab: { _tag: "Body", u: 0.5, v: 0.5 } })

/** A point no press is at, for a spec whose states the test only lists. */
const ANY: Scene.Point = { x: 0, y: 0 }

describe("a drop by hand", () => {
  it.effect("saves the layer it moved as a pose, which a script takes by name to the same state", () =>
    Effect.gen(function*() {
      const byHand = landed(standing, Posing.save(Moving)(squashed(standing), standing))
      expect(byHand.held.body).toBe("body-1")
      expect(byHand.poses["body-1"]).toEqual({ layer: "body", numbers: { "body.squash": 0.85, "body.rack": 0.2 } })
      expect(byHand.numbers.body.squash).toBe(0.85)
      const byScript = yield* scripted({ ...standing, poses: byHand.poses }, "body-1")
      expect(Equal.equals(byHand, byScript)).toBe(true)
    }))

  it.effect("keeps an attitude's own numbers in the pose, and a flap's pose leaves the attitude held", () =>
    Effect.gen(function*() {
      const noticing = posed(standing, "notice")
      const byHand = landed(noticing, Posing.save(Moving)(squashed(noticing), noticing))
      expect(byHand.held.name).toBe("")
      expect(byHand.numbers).toEqual(Poses.setting(noticing.numbers, { "body.squash": 0.85, "body.rack": 0.2 }))
      expect(Equal.equals(byHand, yield* scripted({ ...noticing, poses: byHand.poses }, "body-1"))).toBe(true)

      const opened = { ...noticing, numbers: Poses.setting(noticing.numbers, { "flaps.left.open": 40 }) }
      const lid = landed(noticing, Posing.save(Moving, { name: "peek" })(onto(noticing, opened, "Open"), noticing))
      expect(lid.held).toEqual({ ...noticing.held, leftFlap: "peek" })
      expect(lid.numbers).toEqual(opened.numbers)
      expect(Equal.equals(lid, yield* scripted({ ...noticing, poses: lid.poses }, "peek"))).toBe(true)
    }))

  it("keeps what it moved to hundredths, and saves nothing where it lands on a pose already named", () => {
    const fine = { ...standing, numbers: Poses.setting(standing.numbers, { "body.squash": 0.853_21 }) }
    expect(landed(standing, Posing.save(Moving)(onto(standing, fine, "Squash"), standing)).numbers.body.squash).toBe(
      0.85
    )
    const choice = onto(standing, posed(standing, "left-flap-up"), "Up")
    expect(Posing.save(Moving)(choice, standing)).toBe(choice)
    const again = landed(standing, Posing.save(Moving)(squashed(standing), standing))
    const back = onto(again, posed(again, "neutral"), "Back")
    expect(Posing.save(Moving)(back, again)).toBe(back)
  })

  it("offers each drag's states within the kit's ranges, the mittens' only while they are worn", () => {
    const reached = (plan: Posing.Plan) => Drag.reach(Posing.specOf(Moving, plan, undefined))
    const states = (plan: Posing.Plan) => Array.map(reached(plan), (choice) => landed(standing, choice))
    const atEdge = { ...standing, numbers: Poses.setting(standing.numbers, { "body.squash": 1.3, "body.rack": -0.6 }) }
    expect(Array.map(reached(Posing.side(atEdge, middle("box/front", ANY))), (c) => c.label)).toEqual([
      "The box squashed to 1.28, its top slid -0.6 across",
      "The box squashed to 1.3, its top slid -0.58 across"
    ])
    // The flap as it is (the drag reaches the state it starts in too), its poses but the one it is in, then the lid
    // opened a step by hand, still in that pose.
    const flaps = states(Posing.flap(Moving, standing, middle("flaps/left", ANY), "left"))
    expect(Array.map(flaps, (s) => [s.held.leftFlap, s.numbers.flaps.left.open])).toEqual([
      ["left-flap-shut", 0],
      ["left-flap-ajar", Body.degrees(0.5)],
      ["left-flap-up", 90],
      ["left-flap-back", Body.degrees(2.6)],
      ["left-flap-shut", 4]
    ])
    const hands = middle("hands/left", ANY)
    expect(Option.isNone(Posing.mitten(Moving, { ...standing, mittens: false }, hands, "left"))).toBe(true)
    // The hands as they are, at rest, then each pose of the hands that moves the left one.
    const lefts = Option.map(
      Posing.mitten(Moving, standing, hands, "left"),
      (plan) => Array.map(states(plan), (s) => s.held.hands)
    )
    expect(lefts).toEqual(Option.some(["hands-rest", "shrug", "hips", "hooray"]))
  })

  it("names a second pose of a layer after the first, and never takes a name of the table", () => {
    const first = landed(standing, Posing.save(Moving)(squashed(standing), standing))
    const taller = onto(first, { ...first, numbers: Poses.setting(first.numbers, { "body.squash": 1.2 }) }, "Stretch")
    expect(landed(first, Posing.save(Moving)(taller, first)).held.body).toBe("body-2")
    expect(landed(first, Posing.save(Moving, { name: "smile" })(taller, first)).held.body).toBe("body-2")
  })
})

/** Parcel as a board's drag target: its own drags. */
const target = DragTarget.make(Moving)

/** The middle of a part's main mark, as Parcel in a state draws it. */
const middleOf = (scene: Scene.Scene, key: string): Scene.Point => {
  const main = Option.getOrThrow(Option.fromNullishOr(Drag.mainMarks(scene).get(key)))
  const box = Scene.boundsOf(scene, [main.id])
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** A pointer's path from one point to another, in steps of at most 4 px. */
const walk = (from: Scene.Point, to: Scene.Point): ReadonlyArray<Scene.Point> => {
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 4))
  return Array.makeBy(
    steps + 1,
    (i) => ({ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps })
  )
}

/** A part of Parcel in a state dragged along a path from where it is pressed: what a drop at the path's end does. */
const dragged = (model: State, part: Part.Ref, path: (scene: Scene.Scene) => ReadonlyArray<Scene.Point>) =>
  Effect.gen(function*() {
    const { scene } = yield* Diagram.draw(Moving, model)
    const previews = yield* Stream.runCollect(Drag.play(target, model, scene, Part.key(part), path(scene)))
    return Option.flatMap(Array.last(Array.fromIterable(previews)), (preview) => preview.choice)
  })

/** The state a drop lands on, by the target as a board lands it. */
const dropped = (model: State, choice: Option.Option<Diagram.Choice>): Option.Option<State> =>
  Option.flatMap(choice, (c) => target.apply(model, c))

/** A part's middle moved by some px. */
const from = (key: string, by: Scene.Point) => (scene: Scene.Scene) => {
  const at = middleOf(scene, key)
  return walk(at, { x: at.x + by.x, y: at.y + by.y })
}

/**
 * Where the mouth is pulled from its middle so the face blends two faces. Each attitude's face puts the mouth's middle
 * on one line straight down through it: standing, the smile 0.75 px above it, the grin 0.19 px below, hmm 1.30, the
 * laugh 1.38 and the gasp 5 (turned, -0.90, -0.09, 1.54, 1.08 and 4.83). Off that line and level between hmm and the
 * gasp, the pointer falls on the faces' hull at the edge between those two, so `between` weighs those two alone (C2);
 * their eyes and their mouths differ, so the blend's are no face of the table's. On v1, which weighed every face by
 * its distance, the tests pulled 8 px down; C2's `between` takes the gasp alone there, which saves nothing.
 */
const BLENDS: Scene.Point = { x: 6, y: 3 }

describe("a drag of Parcel's", () => {
  it.effect("side squashes the box, and its drop is a pose a script takes by name", () =>
    Effect.gen(function*() {
      const choice = yield* dragged(standing, { collection: "box", id: "front" }, from("box/front", { x: 0, y: -16 }))
      expect(Option.map(choice, (c) => c.label)).toEqual(
        Option.some(expect.stringMatching(/^The box squashed to 1\.\d+, .*, saved as body-1$/))
      )
      const byHand = Option.getOrThrow(dropped(standing, choice))
      expect(byHand.held.body).toBe("body-1")
      expect(byHand.numbers.body.squash).toBeGreaterThan(1)
      expect(Equal.equals(byHand, yield* scripted({ ...standing, poses: byHand.poses }, "body-1"))).toBe(true)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("corner spins the box, as far as the face pressed shows", () =>
    Effect.gen(function*() {
      const points = Drawing.points(standing.build, acted(standing.numbers, standing.act), standing.place)
      const corner = Option.getOrThrow(Option.fromNullishOr(points["corners.top.frontRight"]))
      const press = { x: corner.x - 3, y: corner.y + 3 }
      const choice = yield* dragged(standing, { collection: "box", id: "front" }, () =>
        walk(press, { x: press.x + 24, y: press.y }))
      expect(Option.map(choice, (c) =>
        c.label)).toEqual(Option.some(expect.stringMatching(/^The box turned -?\d+(\.\d+)?°, saved as body-1$/)))
      const spun = Option.getOrThrow(dropped(standing, choice))
      expect(spun.numbers.body.turn).not.toBe(standing.numbers.body.turn)
      expect(Equal.equals(spun, yield* scripted({ ...standing, poses: spun.poses }, "body-1"))).toBe(true)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("flap stays in its pose for a small move, and further opens to where the pointer takes it", () =>
    Effect.gen(function*() {
      const part = { collection: "flaps", id: "left" }
      expect(yield* dragged(standing, part, from("flaps/left", { x: 2, y: -2 }))).toEqual(Option.none())
      const choice = yield* dragged(standing, part, from("flaps/left", { x: 0, y: -48 }))
      expect(Option.map(choice, (c) => c.label)).toEqual(
        Option.some(expect.stringMatching(/^The left flap opened \d+(\.\d+)?°, saved as leftFlap-1$/))
      )
      const opened = Option.getOrThrow(dropped(standing, choice))
      expect(opened.held).toEqual({ ...standing.held, leftFlap: "leftFlap-1" })
      expect(Equal.equals(opened, yield* scripted({ ...standing, poses: opened.poses }, "leftFlap-1"))).toBe(true)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("face goes between faces, blended by Parcel's join, and its drop saves the eyes and the mouth", () =>
    Effect.gen(function*() {
      const choice = yield* dragged(standing, { collection: "face", id: "mouth" }, from("face/mouth", BLENDS))
      expect(Option.map(choice, (c) => c.label)).toEqual(
        Option.some(expect.stringMatching(/%, saved as eyes-1 and mouth-1$/))
      )
      const blended = Option.getOrThrow(dropped(standing, choice))
      expect([blended.held.eyes, blended.held.mouth]).toEqual(["eyes-1", "mouth-1"])
      expect(Equal.equals(blended, yield* scripted({ ...standing, poses: blended.poses }, "eyes-1", "mouth-1"))).toBe(
        true
      )
    }).pipe(Effect.provide(Testing.fixedText())))
})

/** Parcel placed off the page's middle, smaller and leaning, posed. */
const placed: State = { ...posed(standing, "hello"), place: { x: 420, y: 300, scale: 0.85, rotate: 8 } }

/** Parcel turned on the spot and leaning, as a walk leaves it, over the poses it holds. */
const turned: State = { ...standing, numbers: Poses.setting(standing.numbers, { "body.turn": 20, "body.lean": -0.1 }) }

describe("a drop of Parcel's own drags", () => {
  it.effect.each(
    [
      ["a side", "box/front", { x: 0, y: -20 }],
      ["a flap", "flaps/left", { x: 0, y: -30 }],
      ["a mitten", "hands/right", { x: 30, y: -30 }],
      ["the mouth", "face/mouth", { x: 0, y: 12 }],
      ["an eye", "eyes/left", { x: 0, y: -10 }]
    ] as const
  )("where the pointer pressed changes nothing: %s", ([, key, by]) =>
    Effect.gen(function*() {
      const there = from(key, by)
      const choice = yield* dragged(standing, Option.getOrThrow(Part.fromKey(key)), (scene) => {
        const out = there(scene)
        return [...out, ...Array.reverse(out)]
      })
      expect(Option.match(choice, { onNone: () => [], onSome: (c) => c.patch })).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("moves only what the part's poses move: a turn Parcel has over its poses stays", () =>
    Effect.gen(function*() {
      const lid = yield* dragged(turned, { collection: "flaps", id: "left" }, from("flaps/left", { x: 0, y: -60 }))
      const opened = Option.getOrThrow(dropped(turned, lid))
      expect(opened.numbers.flaps.left.open).toBeGreaterThan(turned.numbers.flaps.left.open)
      expect(opened.numbers.body).toEqual(turned.numbers.body)
      const face = yield* dragged(turned, { collection: "face", id: "mouth" }, from("face/mouth", BLENDS))
      expect(Option.getOrThrow(dropped(turned, face)).numbers.body).toEqual(turned.numbers.body)
    }).pipe(Effect.provide(Testing.fixedText())))
})

describe("each state of Parcel's drags", () => {
  it.effect.each(
    [
      ["a side", standing, "box/front"],
      ["a side, placed", placed, "box/front"],
      ["a flap", standing, "flaps/left"],
      ["a flap, placed", placed, "flaps/right"],
      ["the face", standing, "face/mouth"],
      ["an eye, placed", placed, "eyes/left"],
      ["a mitten", standing, "hands/right"],
      ["a mitten, placed", placed, "hands/left"]
    ] as const
  )("is guessed where a render puts the part pressed: %s", ([, model, key]) =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.draw(Moving, model)
      const at = middleOf(scene, key)
      const states = Drag.reach(target.specAt(model, scene, key, at), target)
      expect(states.length).toBeGreaterThan(0)
      const misses = yield* Effect.forEach(states, (choice) =>
        Effect.map(Drag.targetOf(target, model, scene, key, at, choice), (drawnAt) => {
          const guessed = Option.getOrThrow(Posing.grabbedIn(landed(model, choice), middle(key, at)))
          return Math.hypot(guessed.x - drawnAt.x, guessed.y - drawnAt.y)
        }), { concurrency: 1 })
      expect(Array.filter(misses, (miss) =>
        miss >= 1e-6)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))
})

const { $is: interactionIs } = /*#__PURE__*/ Data.taggedEnum<Board.Interaction>()
/** Whether a board has a part in hand. */
const isDragging = /*#__PURE__*/ interactionIs("Dragging")

/** The preview a board's drag shows, while one goes on. */
const previewOf = <M>(s: Board.State<M>) => (isDragging(s.interaction) ? s.interaction.preview : undefined)

/** Parcel's own actor, as still as a drag's states are between moves: no breath or blink while a pose holds. */
const actor = { ...Actor.make(Moving), idle: undefined }

describe("Parcel on a board", () => {
  it.effect("a flap pulled across its poses swings into each by Parcel's manner, as a script posing it so does", () =>
    Effect.scoped(
      Effect.gen(function*() {
        const s = yield* Testing.TestSession.make(Moving)(standing)
        const scene = (yield* s.state).scene
        const at = middleOf(scene, "flaps/left")
        const spec = target.specAt(standing, scene, "flaps/left", at)
        // The flap pressed, and the pointer taken in one move to where the press lands in each pose in turn.
        yield* s.drag(at, at, { steps: 1, release: false })
        expect((yield* s.state).selection).toEqual(["flaps/left"])
        let from = standing
        for (const name of ["left-flap-ajar", "left-flap-up", "left-flap-back"]) {
          const choice = Option.getOrThrow(Array.findFirst(Drag.reach(spec, target), (c) => c.key === `pose:${name}`))
          yield* s.move(yield* Drag.targetOf(target, standing, scene, "flaps/left", at, choice))
          expect(Option.getOrUndefined(previewOf(yield* s.state)?.shown ?? Option.none())?.key).toBe(`pose:${name}`)
          yield* s.frame(320)
          // Each frame each 16 ms is Parcel drawn as a script that poses it by name moves it, then the drag's frame: the
          // pose's render, once it has faded in where it landed under the pointer at rest (C2's `still`).
          const shown = previewOf(yield* s.state)
          const line = yield* Script.plan(Script.make([Script.after(Script.Posed.make({ name }))]), actor, from)
          const length = Duration.toMillis(line.duration)
          expect(length).toBeGreaterThan(120)
          const want = yield* Effect.forEach(
            Array.range(0, Math.ceil(length / 16) - 1),
            (i) => Effect.flatMap(line.at(16 * i), (state) => target.render(state, scene)),
            { concurrency: 1 }
          )
          expect((yield* s.frames).slice(-want.length - 1)).toEqual([...want, shown?.scene])
          expect(want[Math.floor(want.length / 2)]).not.toEqual(shown?.scene)
          from = Option.getOrThrow(posedAs(standing, name))
          expect(shown?.scene).toEqual(yield* target.render(from, scene))
        }
        yield* s.release(yield* s.at("flaps/left"))
        expect((yield* s.state).model.held.leftFlap).toBe("left-flap-back")
      }).pipe(Effect.provide(Layer.mergeAll(Testing.fixedText(), Page.layerOf(Page.snapshotOf({}, VIEW)))))
    ))
})
