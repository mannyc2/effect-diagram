/**
 * The docs character posed on a board (DESIGN-3 §10). Its drawing names its body and its face as parts, and its own
 * drags pose them on a real board: the body falls into the nearest of its poses (tall, squat, leaning left or right,
 * at rest), sticky by 8 px, and the face, grabbed by its mouth, blends toward a frown and a smile by the character's
 * join, which draws the state it makes, and a drop lands on it. A drop is saved as the pose `yours`, which a script
 * takes by name, and the feel laws hold on its models (`dragFeel`), law by law and part by part: a law that finds a
 * bug is `it.fails` on the part that shows it, under the name m2-drag gave it, or a new one.
 */
import { describe, expect, it, layer } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import type * as DragTesting from "effect-diagram/DragTesting"
import * as Mix from "effect-diagram/Mix"
import * as Page from "effect-diagram/Page"
import * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import { dragFeel } from "effect-diagram/testing"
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

  it.effect("its drags reach both parts: each body pose but the one it is in, and each face", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.draw(Character, model)
      const reached = (id: string) =>
        Array.sort(
          Array.map(Diagram.moves(Character, model, scene, { collection: "layers", id }), (c) => c.key),
          Order.String
        )
      expect(reached("body")).toEqual(["pose:leanLeft", "pose:leanRight", "pose:squat", "pose:tall"])
      expect(reached("face")).toEqual(["face:happy", "face:unsure"])
    }))
})

// ── The feel laws on its models ─────────────────────────────────────────────────

/** The character's models the laws run on: at rest, in each mood, posed, and posed tall with a blended face. */
const models: ReadonlyArray<State> = [
  model,
  ...Array.map(["happy", "unsure", "oops"] as const, (m) => withMood(model, m)),
  posedAs("squat"),
  posedAs("leanLeft"),
  { ...posedAs("tall"), face: Mix.fromSchema(Face).mix(faceOf("unsure"), faceOf("happy"), 0.7) }
]

function posedAs(name: BodyName): State {
  return { ...model, body: { ...model.body, ...bodyOf(name) } }
}

/** The parts a board grabs: the body, and the face by its mouth. */
type Grabbed = "body" | "face"

const GRABBED: ReadonlyArray<Grabbed> = ["body", "face"]

/** A page's drags that leave every part but `id` still: a press elsewhere reaches nothing. */
const only = (id: Grabbed): Diagram.Override<State> => (generated, _model, part) =>
  part.id === id ? generated.all : Drag.closest([])

/** Every feel law (contract C2), in the order the suite reports them. */
const LAWS: ReadonlyArray<DragTesting.Law> = [
  "reach",
  "still",
  "small",
  "follow",
  "blend",
  "order",
  "escape",
  "fresh",
  "flick",
  "nestedReflow",
  "jitter",
  "zoomInvariance",
  "rateInvariance",
  "handoff",
  "chainRoundTrip",
  "rebase",
  "betweenExactAtVertices",
  "betweenFarField"
]

/**
 * Where a law has something to check: the face blends (a continuous state) and the body falls into poses (discrete
 * ones), so the laws that read a continuous state reach the face alone, and `zoomInvariance`, which reads the bands
 * between discrete states, the body alone.
 */
const reaches = (law: DragTesting.Law): ReadonlyArray<Grabbed> => {
  switch (law) {
    case "follow":
    case "blend":
    case "betweenExactAtVertices":
    case "betweenFarField":
      return ["face"]
    case "zoomInvariance":
      return ["body"]
    default:
      return GRABBED
  }
}

/** A bug a law finds, on the part that shows it. */
interface Known {
  readonly law: DragTesting.Law
  readonly on: Grabbed
  readonly bug: string
}

// `JOIN_FADES` came with m2-drag's follow-up (5334b58e): with the kernel's `fadeIn` off, follow and blend hold. Its
// second round (36847ac6) fixed the face's first-sample bug, and brought the first match made where the pointer leaves
// the tremor radius (`FIRST_MATCH`), and a fix for a rebase on a blend that does not reach the face's, blended by its
// join. jitter's still point inside the press's tremor radius, where its tremor made the first match, was the law's
// (m2-feel-laws now matches it by a move first); behind it, jitter finds `MOUTH_OUTRUNS`. What still and small found on
// the face, a landing at rest moving the mouth 0.58 px at once and the mouth outrunning the pointer, was the law's too:
// it read a mark drawn by a map of its own (the mouth's) with that map applied twice (feel/space.ts boxOf). Read once,
// both hold: the landing moves the mouth under the half px the engine's own measure found (view.ts landsUnseen).
const JOIN_FADES = "a between's render by its join fades in as a landed state's does (the kernel's `fadeIn`), so the " +
  "blend trails the pointer: the grab lags past the nearest listed state's distance, and the mouth jumps as the fade " +
  "catches up (m2-drag, M2)"
const FIRST_MATCH = "the first match is made with no stickiness toward the start: no state is the closest's winner " +
  "when the pointer leaves the tremor radius, so the squat pose takes it, and the start takes it back 5.23 px on at " +
  "zoom 0.5, under the 8 px stickiness; with the start planted as the winner it holds (match.ts pick; " +
  "drag/diagnosed-rigs.test.ts FIRST_NO_HOLD; m2-drag, M2)"
const BLEND_REBASE = "after a rebase, the face's between keeps the scene on screen only till a render of its join " +
  "lands (view.ts sceneOf's guard, 844d6e8b): happy, not yet faded in, weighs nothing (match.ts weighed), so that " +
  "render is the edit's face, its grab 8.80 px from the pointer, easing back as happy fades in; with the kernel's " +
  "`fadeIn` off too (drag/diagnosed-rigs.test.ts JOINED_REBASE; m2-drag, M2)"
// m2-diagnose found `BLEND_REBASE` and the three below but one the engine's, each cut down to the slider in
// `../../../packages/effect-diagram/test/drag/diagnosed-rigs.test.ts`, and `MOUTH_OUTRUNS` the law's and morph's. The
// law's part was small's, with the kernel's `fadeIn` off: the face's join moves the mouth point by point, its box's
// top edge the upper lip's middle while it frowns and its corners once it smiles, faster than the listed renders'
// boxes, which glides read alone. It reads a mark's move off its outline's points too now (feel/rate.ts;
// `../../../packages/effect-diagram/test/laws/drag-feel-rate.test.ts`), and small holds on the face with `fadeIn` off.
const RATE_MATCHES = "a 60 Hz move is matched at its own point alone, its coalesced points feeding the velocity only " +
  "(kernel.ts defaultKernel.matched): the start's narrow window between two poses at zoom 0.5 never shows at 60 Hz; " +
  "matching each coalesced point in turn holds it (spec 04 §4.1 law 12; drag/diagnosed-rigs.test.ts COALESCED; " +
  "m2-drag, M2)"
const MOUTH_OUTRUNS = "tremor moves the face's mouth past jitter's 4 px: at (97.06, 96.37), zoom 0.5, 4.31 px, as a " +
  "join's render crossfades in (JOIN_FADES), an open mouth into a closed one whose far corner morph pulls in " +
  "(drag/diagnosed-rigs.test.ts OPEN_INTO_CLOSED; m2-diagnose, M2); with the kernel's `fadeIn` off, 4.26 px at zoom " +
  "2 from the oops face, where the join moves the mouth over 2 px a px of the pointer, so a 2 px tremor " +
  "moves it past 4 px however it is drawn (jitter's fixed bound on a blend, spec 04 §4.1 item 11; for the lead, M2)"
const BODY_ROUND_TRIP =
  "the first match holds nothing for the start (match.ts pick; FIRST_MATCH's cause): at zoom 0.5 " +
  "tall's anchor is 5.75 px from the press, so tall takes the first match there, and back at the press the start, " +
  "5.75 px nearer, under the 8 px stickiness, never takes it back: tall, 32.90 px from the start (spec 04 law 13; " +
  "drag/diagnosed-rigs.test.ts FIRST_NO_HOLD; m2-drag, M2)"
const BODY_REBASE = "a regenerating rebase asks the target for its spec at the pointer, not at the drag's grab " +
  "(actor.ts Regenerate's specAt; a respec asks at the grab's point): core's catalog grabs the squat body elsewhere, " +
  "the stay is guessed under the pointer, takes the match, and is drawn with the grab 34.97 px off, held by tremor " +
  "(spec 04 §4.1 law 14; drag/diagnosed-rigs.test.ts REGRABBED; m2-drag, M2)"

const KNOWN: ReadonlyArray<Known> = [
  { law: "small", on: "body", bug: FIRST_MATCH },
  { law: "follow", on: "face", bug: JOIN_FADES },
  { law: "blend", on: "face", bug: JOIN_FADES },
  { law: "jitter", on: "face", bug: MOUTH_OUTRUNS },
  { law: "rateInvariance", on: "body", bug: RATE_MATCHES },
  { law: "chainRoundTrip", on: "body", bug: BODY_ROUND_TRIP },
  { law: "rebase", on: "body", bug: BODY_REBASE },
  { law: "rebase", on: "face", bug: BLEND_REBASE }
]

/** `law` on `id` alone: where it reaches the part it holds, having checked something; elsewhere it checked nothing. */
const holdsOn = (law: DragTesting.Law, id: Grabbed) =>
  Effect.map(dragFeel(Character, { models, drag: only(id), laws: [law] }), ([result]) => {
    if (!reaches(law).includes(id)) return expect(result?.message).toBe(`${law} checked nothing: no case reached it`)
    expect(result?.message).toBeUndefined()
    expect(result?.ok).toBe(true)
    expect(result?.checked).toBeGreaterThan(0)
  }).pipe(Effect.provide(Text.layerBuiltin))

describe("the feel laws on its models: at rest, in each mood, posed", () => {
  for (const law of LAWS) {
    for (const id of GRABBED) {
      const known = Array.findFirst(KNOWN, (k) => k.law === law && k.on === id)
      if (Option.isSome(known)) {
        it.effect.fails(`${law} on the ${id} fails: ${known.value.bug}`, () => holdsOn(law, id), 120_000)
      } else {
        it.effect(`${law} on the ${id}`, () => holdsOn(law, id), 120_000)
      }
    }
  }
})
