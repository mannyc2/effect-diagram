/**
 * The docs character posed on a board (DESIGN-3 §10). Its drawing names its body and its face as parts, and its own
 * drags pose them on a real board: the body falls into the nearest of its poses (tall, squat, leaning left or right,
 * at rest), sticky by 8 px, and the face, grabbed by its mouth, blends toward a frown and a smile by the character's
 * join, which draws the state it makes, and a drop lands on it. A drop is saved as the pose `yours`, which a script
 * takes by name, and the drag laws hold on its models (`dragFeelV1`).
 */
import { expect, layer } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/DragV1"
import * as Mix from "effect-diagram/Mix"
import * as Page from "effect-diagram/Page"
import * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import { dragFeelV1 } from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { model } from "../examples/character-posed-on-a-board.ts"
import { actors, Character } from "../src/character/Character.ts"
import * as Posing from "../src/character/Posing.ts"
import { type BodyName, bodyOf, type BodyPose, Face, faceOf } from "../src/character/Rig.ts"
import { type Fact, start, type State, withMood, YOURS } from "../src/character/State.ts"
import { boxOf, centre, drag } from "./boardDrag.ts"

const view = { x: 0, y: 0, width: 400, height: 320 }
const page = { x: 0, y: 0, width: 1280, height: 800 }

const shapeOf = (s: State): BodyPose => ({ squash: s.body.squash, axis: s.body.axis, lean: s.body.lean })
const mouthOf = (scene: Scene.Scene) => Array.findFirst(scene.marks, (m) => m.id === "ch-mouth")

const decodeState = Schema.decodeUnknownEffect(Character.schema)

/** The board's model, checked by the character's Schema, and its scene: what a drop wrote is a state. */
const landedOn = <M>(recorded: Board.Recorded<M>) =>
  Effect.flatMap(
    SubscriptionRef.get(recorded.board.state),
    (s) => Effect.map(Effect.orDie(decodeState(s.model)), (m) => ({ model: m, scene: s.scene }))
  )

/** A script of facts one after another, planned from `first` on an empty page. */
const planned = (facts: ReadonlyArray<Fact>, first: State) =>
  Script.plan(Script.make(Array.map(facts, Script.after)), actors.full, first).pipe(
    Effect.provide(Page.layerOf(Page.snapshotOf({}, view)))
  )

/** Where each pull from the top of its head lands: up tall, down squat, over to either side. */
const pulls: ReadonlyArray<readonly [Scene.Point, BodyName]> = [
  [{ x: 0, y: -40 }, "tall"],
  [{ x: 0, y: 40 }, "squat"],
  [{ x: -40, y: 0 }, "leanLeft"],
  [{ x: 40, y: 0 }, "leanRight"]
]

layer(Text.layerBuiltin)((it) => {
  it.effect("draws its body and its face, by a grip on its mouth, as parts a board grabs, with nothing to fix", () =>
    Effect.gen(function*() {
      const drawn = yield* Diagram.draw(Character, model)
      expect([...Drag.mainMarks(drawn.scene).keys()]).toEqual([Posing.parts.body, Posing.parts.face])
      expect(Array.map(drawn.problems, (p) => p.code)).toEqual([])
      // The grip is the mouth's: 28 px about the middle of its lower lip, painted with nothing.
      const grip = boxOf(drawn.scene, Posing.parts.face)
      expect([grip.width, grip.height]).toEqual([28, 28])
      expect(centre(grip).y).toBeGreaterThan(model.at.y)
    }))

  it.effect("falls into the nearest of the body's poses, sticky by 8 px, and saves the drop as the pose yours", () =>
    Effect.scoped(Effect.gen(function*() {
      const rest = boxOf((yield* Diagram.draw(Character, model)).scene, Posing.parts.body)
      const top = { x: rest.x + rest.width / 2, y: rest.y + 4 }
      for (const [by, name] of pulls) {
        const recorded = yield* Board.makeRecorded(Character)(model, { width: 400 })
        const shown = yield* drag(recorded, top, { x: top.x + by.x, y: top.y + by.y })
        expect(shown._tag === "Dragging" ? Option.getOrUndefined(shown.preview.choice)?.key : shown._tag).toBe(
          `pose:${name}`
        )
        const { model: m, scene } = yield* landedOn(recorded)
        expect(shapeOf(m)).toEqual(bodyOf(name))
        expect(m.poses[YOURS]).toEqual({ face: model.face, body: bodyOf(name) })
        if (name !== "leanRight") continue
        // A lean goes over its feet: the base stays where it stood, the head goes over to the right.
        const leant = boxOf(scene, Posing.parts.body)
        expect(leant.y + leant.height).toBeCloseTo(rest.y + rest.height, 9)
        expect(centre(leant).x - centre(rest).x).toBeGreaterThan(20)
      }
      // A small pull stays where it was: within 8 px of the start's own target, the start keeps winning.
      const again = yield* Board.makeRecorded(Character)(model, { width: 400 })
      yield* drag(again, top, { x: top.x, y: top.y - 6 })
      expect(shapeOf((yield* landedOn(again)).model)).toEqual(bodyOf("rest"))
    })))

  it.effect("blends its face toward a frown and a smile by its join: the state that makes is drawn and dropped on", () =>
    Effect.scoped(Effect.gen(function*() {
      const recorded = yield* Board.makeRecorded(Character)(model, { width: 400 })
      const before = yield* SubscriptionRef.get(recorded.board.state)
      // The character moves by a manner: its generated drags carry its join, which its face's `between` blends by.
      expect(Diagram.generate(Character, model, before.scene, { collection: "layers", id: "face" }).join).toBeDefined()
      const grip = centre(boxOf(before.scene, Posing.parts.face))
      // Pulled down toward the smile's mouth: a blend of the face it had, the frown and the smile. 16 px, which moves the
      // mouth some 7 px: 8 px moves no mark of the face half a px, and a blend drawn within half a screen px of the
      // start's scene lands nothing (spec 04 §4.1 law 13).
      const shown = yield* drag(recorded, grip, { x: grip.x, y: grip.y + 16 })
      expect(shown._tag).toBe("Dragging")
      if (shown._tag !== "Dragging") return
      // The join keys the state it makes by the weights: `join:` and each face's share.
      expect(String.startsWith(Option.getOrUndefined(shown.preview.choice)?.key ?? "", "join:")).toBe(true)
      const { model: m } = yield* landedOn(recorded)
      // Every number of the face is one mix of the faces by the same weights: the Schema's join. Only the smile opens
      // its mouth and only the frown tilts its brows, so those two give the weights. The mouth moves only up and down
      // between the faces, so each face puts the grip on one line straight down through it, and pulled down that line
      // the pointer sits between the face it had and the smile: a blend along a line weighs the two states either side
      // of the pointer (C2's `between`), so the frown weighs nothing, and the smile some but not all.
      const [had, frown, smile] = [model.face, faceOf("unsure"), faceOf("happy")]
      const toSmile = m.face.mouth.open / smile.mouth.open
      const toFrown = m.face.brows.tilt / frown.brows.tilt
      const weights = [1 - toSmile - toFrown, toFrown, toSmile]
      expect([Math.abs(toFrown), toSmile > 0, toSmile < 1]).toEqual([0, true, true])
      const mixed = (f: (face: Face) => number) => weights[0]! * f(had) + toFrown * f(frown) + toSmile * f(smile)
      expect(m.face.lid).toBeCloseTo(mixed((f) => f.lid), 9)
      expect(m.face.brows.lift).toBeCloseTo(mixed((f) => f.brows.lift), 9)
      expect(m.face.mouth.curve).toBeCloseTo(mixed((f) => f.mouth.curve), 9)
      expect(m.face.mouth.width).toBeCloseTo(mixed((f) => f.mouth.width), 9)
      // What the drag showed is that face drawn, not the three faces' marks mixed; the drop saved it.
      const drawn = yield* Diagram.draw(Character, m)
      expect(Option.isSome(mouthOf(shown.preview.scene))).toBe(true)
      expect(mouthOf(shown.preview.scene)).toEqual(mouthOf(drawn.scene))
      expect(m.poses[YOURS]).toEqual({ face: m.face, body: bodyOf("rest") })
    })))

  it.effect("takes the pose a drop saved by name, as it takes a mood", () =>
    Effect.gen(function*() {
      const pose = { face: faceOf("unsure"), body: bodyOf("leanRight") }
      const line = yield* planned([{ _tag: "Posed", name: YOURS }], { ...model, poses: { [YOURS]: pose } })
      expect(line.problems).toEqual([])
      const end = yield* line.at(Duration.toMillis(line.duration))
      expect({ face: end.face, body: shapeOf(end) }).toEqual(pose)
      const unknown = yield* planned([{ _tag: "Posed", name: "nobody's" }], model)
      expect(Array.map(unknown.problems, (p) => p.code)).toEqual(["script/unknown-pose"])
    }))

  it.effect("holds a pose's body through what it does next, upright only while a point reshapes it", () =>
    Effect.gen(function*() {
      const first: State = { ...start(page), poses: { [YOURS]: { body: bodyOf("leanRight") } } }
      const facts: ReadonlyArray<Fact> = [
        { _tag: "Posed", name: YOURS },
        { _tag: "Hovered", part: "box" },
        { _tag: "Said", text: "That one." }
      ]
      const line = yield* Script.plan(Script.make(Array.map(facts, Script.after)), actors.full, first).pipe(
        Effect.provide(Page.layerOf(Page.snapshotOf({ box: { x: 900, y: 500, width: 120, height: 60 } }, page)))
      )
      expect(line.problems).toEqual([])
      const at = (fact: number, name: string) =>
        Effect.flatMap(
          Effect.fromOption(Array.findFirst(line.moments, (m) => m.fact === fact && m.name === name)),
          (m) => line.at(m.time)
        )
      // Posed, it leans; pointing, it is an upright arrow; told a line after, it leans again.
      expect((yield* at(0, "end")).body.lean).toBeCloseTo(bodyOf("leanRight").lean, 9)
      const pointing = yield* at(1, "contact")
      expect([pointing.body.squash, pointing.body.lean, pointing.body.arrow]).toEqual([0, 0, 1])
      expect((yield* line.at(Duration.toMillis(line.duration))).body.lean).toBe(bodyOf("leanRight").lean)
    }))

  it.effect(
    "keeps the drag laws on its models, whose parts its drags reach: at rest, in each mood, posed",
    () =>
      Effect.gen(function*() {
        // The drags reach both parts, so the laws below check them: each body pose but the one it is in, each face.
        const { scene } = yield* Diagram.draw(Character, model)
        const reached = (id: string) =>
          Array.sort(
            Array.map(
              Drag.moves(Diagram.dragTargetV1(Character))(model, scene, { collection: "layers", id }),
              (c) => c.key
            ),
            Order.String
          )
        expect(reached("body")).toEqual(["pose:leanLeft", "pose:leanRight", "pose:squat", "pose:tall"])
        expect(reached("face")).toEqual(["face:happy", "face:unsure"])
        const blended = Mix.fromSchema(Face).mix(faceOf("unsure"), faceOf("happy"), 0.7)
        const posed = (name: BodyName): State => ({ ...model, body: { ...model.body, ...bodyOf(name) } })
        const models = [
          model,
          ...Array.map(["happy", "unsure", "oops"] as const, (m) => withMood(model, m)),
          posed("squat"),
          posed("leanLeft"),
          { ...posed("tall"), face: blended }
        ]
        const results = yield* dragFeelV1(Character, { models, runs: 28 })
        expect(Array.filter(results, (r) => !r.ok)).toEqual([])
      }),
    { timeout: 120_000 }
  )
})
