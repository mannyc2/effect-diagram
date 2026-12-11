// @vitest-environment happy-dom
/**
 * The site's character knows the poses its page's boards of it have saved (DESIGN-3 §10), so a tour takes the pose a
 * reader left on a board by its name: each live board on the page is asked for its model (`MODEL`,
 * islands/dropAsk.ts), the character's own models are read for their poses, and any other board's is left out.
 */
import { expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import { model } from "../examples/character-posed-on-a-board.ts"
import { bodyOf } from "../src/character/Rig.ts"
import * as Site from "../src/character/Site.ts"
import { type State, YOURS } from "../src/character/State.ts"
import { MODEL, type ModelAsk } from "../src/islands/dropAsk.ts"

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
