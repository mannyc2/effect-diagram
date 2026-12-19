// @vitest-environment happy-dom
/**
 * The site's character knows the poses its page's boards of it have saved (DESIGN-3 §10), so a tour takes the pose a
 * reader left on a board by its name: each live board on the page is asked for its model (`MODEL`,
 * islands/dropAsk.ts), the character's own models are read for their poses, and any other board's is left out. Then
 * the whole way, as the page plays it: a reader's drops on the board, the page's character starting from home, the
 * tour taking `yours`, and the pose held from then on, its body drawn tall to the tour's end.
 */
import { expect, it, layer } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as Page from "effect-diagram/Page"
import * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { model } from "../examples/character-posed-on-a-board.ts"
import { actors, Character } from "../src/character/Character.ts"
import { homeOf } from "../src/character/Mounts.ts"
import * as Posing from "../src/character/Posing.ts"
import { bodyOf } from "../src/character/Rig.ts"
import { Tour as TourFile } from "../src/character/Script.ts"
import * as Shapes from "../src/character/Shapes.ts"
import * as Site from "../src/character/Site.ts"
import { Fact, type State, YOURS } from "../src/character/State.ts"
import * as Tour from "../src/character/Tour.ts"
import { MODEL, type ModelAsk } from "../src/islands/dropAsk.ts"
import tours from "../tours/e-character-posed-on-a-board.json" with { type: "json" }
import { boxOf, centre, drag } from "./boardDrag.ts"

/** A board island on the page that answers the character's ask with its model, as `islands/Board.ts` does. */
const island = (answer: unknown): HTMLElement => {
  const el = document.createElement("div")
  el.setAttribute("data-island", "Board")
  el.addEventListener(MODEL, (e) => {
    if (!(e instanceof CustomEvent)) return
    // oxlint-disable-next-line typescript/consistent-type-assertions -- the character's ask, as the board reads it
    const ask = e.detail as ModelAsk
    ask.reply(answer)
  })
  return el
}

it("reads the poses its page's boards of it saved, and no other board's model", () => {
  const saved: State = { ...model, poses: { [YOURS]: { body: bodyOf("tall") } } }
  const boards = Array.map([saved, { cards: [{ id: "a", column: "open" }] }], island)
  document.body.append(...boards)
  expect(Site.posesOn(document)).toEqual({ [YOURS]: { body: bodyOf("tall") } })
  for (const b of boards) b.remove()
  expect(Site.posesOn(document)).toEqual({})
})

const view = { x: 0, y: 0, width: 1280, height: 800 }
const drawing = { x: 300, y: 200, width: 400, height: 320 }
const decodeTour = Schema.decodeUnknownEffect(TourFile)

/** The character's body as it is drawn in a state. */
const bodyBox = (s: State): Scene.Box => Scene.bounds(Array.filter(Shapes.marksOf(s), (m) => m.id === "ch-body"))

layer(Text.layerBuiltin)((it) => {
  it.effect("takes the pose a reader left on its board, from the board's model through home, and holds it", () =>
    Effect.scoped(Effect.gen(function*() {
      // A reader poses it on its board: the head pulled up into tall, then the chin pulled 16 px toward the smile (8 px
      // moves no mark of the face half a px, which lands nothing).
      const recorded = yield* Board.makeRecorded(Character)(model, { width: 400 })
      const head = boxOf((yield* SubscriptionRef.get(recorded.board.state)).scene, Posing.parts.body)
      const top = { x: head.x + head.width / 2, y: head.y + 4 }
      yield* drag(recorded, top, { x: top.x, y: top.y - 40 })
      const chin = centre(boxOf((yield* SubscriptionRef.get(recorded.board.state)).scene, Posing.parts.face))
      yield* drag(recorded, chin, { x: chin.x, y: chin.y + 16 })
      const left = (yield* SubscriptionRef.get(recorded.board.state)).model
      // The page's character starts from home, asking the board on its page for its model.
      const board = island(left)
      document.body.append(board)
      const first = homeOf(view, document)
      board.remove()
      const pose = first.poses[YOURS]
      expect(pose?.body).toEqual(bodyOf("tall"))
      expect(pose?.face).not.toEqual(first.face)
      // The tour as its file says it: a hop to the drawing, a line, `yours` taken, a line.
      const tour = yield* decodeTour(tours.tours[0])
      const facts = Array.flatMap(Tour.chaptersOf(tour.steps, {}), (c) => c.facts)
      const line = yield* Script.plan(Script.make(Array.map(facts, Script.after)), actors.full, first).pipe(
        Effect.provide(Page.layerOf(Page.snapshotOf({ drawing }, view)))
      )
      expect(line.problems).toEqual([])
      // From the end of the pose's move to the end of the tour, past the line said after it, the body is drawn tall.
      const taken = Option.getOrThrow(Array.findFirstIndex(facts, Fact.isAnyOf(["Posed"])))
      const span = Option.getOrThrow(Array.findFirst(line.spans, (s) => s.fact === taken))
      const end = Duration.toMillis(line.duration)
      expect(end - Duration.toMillis(span.end)).toBeGreaterThan(2000)
      for (let t = Duration.toMillis(span.end); t <= end; t += 100) {
        const b = bodyBox(yield* line.at(t))
        expect(b.height / b.width).toBeGreaterThan(1.5)
      }
      // And the face is the one left on the board.
      expect((yield* line.at(end)).face).toEqual(pose?.face)
    })))
})
