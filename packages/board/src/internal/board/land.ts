/**
 * The commits that only draw: a re-form for a new width (`Board.resize`), and a new look from the host's live theme.
 * Neither is an edit: no version, nothing to undo, no veto. Each draws from the document as committed, outside any
 * transaction, then replaces the drawing (and the look, for a theme) in one, drawing again when the document's
 * version, its look or its drawing moved meanwhile.
 */
import * as Look from "@effect-diagram/scene/Look"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as TxRef from "effect/TxRef"
import { heldOf } from "../stage/hand.ts"
import { amend } from "./actor.ts"
import type { Size } from "./boardTypes.ts"
import { drawnFor } from "./commit.ts"
import { abortDrag, type Base, baseOf, committing, draw, type Drawn, drawnScene, type Live, tell } from "./live.ts"
import { cut, play } from "./play.ts"

/**
 * Draws the document as committed in `look` (its own, unless given), then commits the drawing and the look, unless the
 * document's version, its look or its drawing moved meanwhile: then it draws again. A new drawing
 * plays over the one it replaced (`shown`), and is told, with a part that went with the scene.
 */
const redraw = <M, E>(
  live: Live<M, E>,
  f: (base: Base<M>) => Effect.Effect<Drawn>,
  shown: (was: Drawn) => Effect.Effect<void>,
  look?: Look.Look
): Effect.Effect<void> =>
  Effect.gen(function*() {
    const base = yield* baseOf(live)
    const { doc, drawn: was } = base
    if (look === doc.look) return
    const drawn = yield* f(base)
    const { hoverGone, value } = yield* committing(
      live,
      Effect.gen(function*() {
        const now = yield* baseOf(live)
        if (now.doc.version !== doc.version || now.doc.look !== doc.look || now.drawn !== was) return false
        yield* TxRef.set(live.committed, { ...now, doc: { ...now.doc, look: look ?? doc.look }, drawn })
        return true
      })
    )
    if (!value) return yield* redraw(live, f, shown, look)
    if (drawn === was) return
    yield* shown(was)
    if (hoverGone) yield* tell(live, { _tag: "Hovered", part: Option.none() })
    yield* tell(live, { _tag: "Drawn", version: doc.version, provisional: false })
  })

/**
 * The box changed: re-forms the drawing for the new width, each card at least as big as the page measured it. A drag
 * in hand ends. The first width a view measures re-forms at once: its page showed that form already, by container
 * queries; a later one plays from the scene on screen.
 */
export const reform = <M, E>(
  live: Live<M, E>,
  width: number,
  measured?: Readonly<Record<string, Size>>
): Effect.Effect<void> =>
  Effect.gen(function*() {
    yield* abortDrag(live)
    if (measured !== undefined) yield* amend(live, { sizes: measured })
    yield* redraw(
      live,
      ({ doc, drawn }) => draw(live, doc.model, doc.look, width, drawn.scene),
      (was) =>
        was.width === undefined
          ? Effect.flatMap(drawnScene(live), (scene) => cut(live, scene))
          : play(live, drawnScene(live))
    )
  })

/**
 * A new look from the host's live theme (`Look.ThemeService`), landed as a look change draws (nothing, a repaint, or a
 * draw from the scene on screen) and played from it. It is the host's, not an edit: nothing to undo, no version, no
 * veto. A drag in hand ends first only when the look moves parts (`Look.affects` says `layout` or `redraw`); one that
 * only paints leaves it in hand, and the drag owns the screen (as for a change that lands under it: `commit.ts`'s
 * `after`), so nothing plays over it: the new paint shows as the drag ends.
 */
export const retheme = <M, E>(live: Live<M, E>, look: Look.Look): Effect.Effect<void> =>
  redraw(
    live,
    (base) => {
      const drawn = drawnFor(live, base, "look", { model: base.doc.model, look })
      const impact = Look.affects(base.doc.look, look)
      return impact === "none" || impact === "paint" ? drawn : Effect.andThen(abortDrag(live), drawn)
    },
    () => Effect.flatMap(heldOf(live), (held) => held?.drag === undefined ? play(live, drawnScene(live)) : Effect.void),
    look
  )
