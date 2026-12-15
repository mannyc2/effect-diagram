/**
 * The commits that only draw: a re-form for a new width (`Board.resize`), and a new look from the host's live theme.
 * Neither is an edit: no version, nothing to undo, no veto. Each draws from the document as committed, outside any
 * transaction, then replaces the drawing (and the look, for a theme) in one, drawing again when the document's
 * version, its look or its drawing moved meanwhile.
 */
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Effect from "effect/Effect"
import * as FiberHandle from "effect/FiberHandle"
import * as Option from "effect/Option"
import * as TxRef from "effect/TxRef"
import type { Size } from "./boardTypes.ts"
import { drawnIn } from "./commit.ts"
import { abortDrag, type Base, baseOf, committing, draw, type Drawn, emit, type Live, tell } from "./live.ts"
import { play } from "./play.ts"

/** A drawing and the look it is drawn in. */
interface Drawing {
  readonly look: Look.Look
  readonly drawn: Drawn
}

/** What a drawing-only commit left: the base it drew from, its drawing, and whether a part went with the scene. */
interface Redrawn<M> extends Drawing {
  readonly base: Base<M>
  readonly hoverGone: boolean
}

/**
 * Draws from the document as committed (`f`; none: nothing to draw), then commits the drawing and its look, unless
 * the document's version, its look or its drawing moved meanwhile: then it draws again.
 */
const redraw = <M, E>(
  live: Live<M, E>,
  f: (base: Base<M>) => Effect.Effect<Option.Option<Drawing>>
): Effect.Effect<Option.Option<Redrawn<M>>> =>
  Effect.gen(function*() {
    const base = baseOf(live)
    const next = yield* f(base)
    if (Option.isNone(next)) return Option.none()
    const { drawn, look } = next.value
    const committed = yield* committing(
      live,
      Effect.gen(function*() {
        const doc = yield* TxRef.get(live.doc)
        const was = yield* TxRef.get(live.drawn)
        if (doc.version !== base.doc.version || doc.look !== base.doc.look || was !== base.drawn) return false
        if (look !== doc.look) yield* TxRef.set(live.doc, { ...doc, look })
        yield* TxRef.set(live.drawn, drawn)
        return true
      })
    )
    return committed.value
      ? Option.some({ base, look, drawn, hoverGone: committed.hoverGone })
      : yield* redraw(live, f)
  })

/** After a drawing-only commit: the part that went with the scene told, and the drawing. */
const told = <M, E>(live: Live<M, E>, done: Redrawn<M>) =>
  Effect.andThen(
    done.hoverGone ? tell(live, { _tag: "Hovered", part: Option.none() }) : Effect.void,
    tell(live, { _tag: "Drawn", version: done.base.doc.version, provisional: false })
  )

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
    if (measured !== undefined) live.sizes = measured
    const done = yield* redraw(live, (base) =>
      Effect.map(
        draw(live, base.doc.model, base.doc.look, width, base.drawn.scene),
        (d) => Option.some({ look: base.doc.look, drawn: { scene: d.scene, problems: d.problems, width } })
      ))
    if (Option.isNone(done)) return
    yield* done.value.base.drawn.width === undefined
      ? Effect.andThen(FiberHandle.clear(live.playing), emit(live, live.drawn.value.scene))
      : play(live, () => live.drawn.value.scene)
    yield* told(live, done.value)
  })

/** A look drawn as `Look.affects` says: nothing to draw, a repaint, or a draw (a drag in hand ends first). */
const relooked = <M, E>(live: Live<M, E>, base: Base<M>, look: Look.Look): Effect.Effect<Option.Option<Drawing>> => {
  if (base.doc.look === look) return Effect.succeedNone
  const was = base.drawn
  const impact = Look.affects(base.doc.look, look)
  if (impact === "none") return Effect.succeedSome({ look, drawn: was })
  if (impact === "paint") {
    const scene = Scene.repaint(was.scene, drawnIn(look, base.doc.model, live.diagram.name))
    return Effect.succeedSome({ look, drawn: { ...was, scene } })
  }
  return Effect.andThen(
    abortDrag(live),
    Effect.map(
      draw(live, base.doc.model, look, was.width, was.scene, true),
      (d) => Option.some({ look, drawn: { scene: d.scene, problems: d.problems, width: was.width } })
    )
  )
}

/**
 * A new look from the host's live theme (`Look.ThemeService`), landed as a look change draws (nothing, a repaint, or a
 * draw from the scene on screen) and played from it. It is the host's, not an edit: nothing to undo, no version, no
 * veto. A drag in hand ends first only when the look moves parts (`Look.affects` says `layout` or `redraw`); one that
 * only paints leaves it in hand, and the drag owns the screen (as for a change that lands under it: `commit.ts`'s
 * `after`), so nothing plays over it: the new paint shows as the drag ends.
 */
export const retheme = <M, E>(live: Live<M, E>, look: Look.Look): Effect.Effect<void> =>
  Effect.gen(function*() {
    const done = yield* redraw(live, (base) => relooked(live, base, look))
    if (Option.isNone(done) || done.value.drawn === done.value.base.drawn) return
    if (live.held?.phase._tag !== "Dragging") yield* play(live, () => live.drawn.value.scene)
    yield* told(live, done.value)
  })
