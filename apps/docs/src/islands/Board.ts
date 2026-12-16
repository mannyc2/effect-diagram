/**
 * An example drawn as a live board: its parts drag where the type's Schema allows, by pointer or keyboard. The page
 * passes its column's width, so the server ships the form for that column (PLAN.md's step 13 note: without it every
 * board re-formed when it first measured), and server and browser both measure with the bundled tables. It answers
 * the docs character's asks (`dropAsk.ts`): where a part it carries goes, where the part is once it is let go, and
 * the board's model; and it takes the character's pointer as a reader's.
 */
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Diagram from "effect-diagram/Diagram"
import type * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { pipe } from "effect/Function"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type { Renderer } from "effect/ui"
import { Html, HtmlHydrate, HtmlServer } from "effect/ui/html"
import * as Carry from "./Carry.ts"
import { DROP, type DropAsk, LANDED, type LandedAsk, MODEL, type ModelAsk } from "./dropAsk.ts"
import { each } from "./each.ts"

/** What the server and the browser both build the board from: it rides in `<script id="<place>-props">`. */
export const Props = Schema.Struct({ model: Schema.Unknown, width: Schema.Finite, label: Schema.String })
export type Props = typeof Props.Type
const decodeProps = Schema.decodeResult(Schema.fromJsonString(Props))

/** A page's own board (an example's board island): the model it starts from and the page's drags, from the props. */
export type Own = (props: Props) => { readonly props: Props; readonly drag: Diagram.Override<any> }

const pageFor = (board: Board.Board<unknown>, label: string) => {
  const view = BoardView.make(board, { label, scheme: "auto" })
  return Html.component({ name: "DocsBoard", model: Schema.Null, message: Schema.Never }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => view(h)
  })
}

const boardOf = (diagram: Diagram.Any, props: Props, drag?: Diagram.Override<any>) =>
  Board.make(diagram, props.model, { width: props.width, target: Diagram.dragTarget(diagram, { drag }) }).pipe(
    Effect.provideService(Text.TextMetrics, Text.metricsBuiltin)
  )

export const render = (key: string, diagram: Diagram.Any, props: Props, drag?: Diagram.Override<any>) =>
  Effect.gen(function*() {
    const board = yield* boardOf(diagram, props, drag)
    return yield* HtmlServer.renderToHtml(pageFor(board, props.label), {}, { budget: 0, key, static: true })
  }).pipe(Effect.scoped)

const encodePropsJson = Schema.encodeResult(Schema.fromJsonString(Props))

/** Encodes the props for their script, escaping `<` and JS line separators so `</script>` cannot break out. */
export const encodeProps = (props: Props): string =>
  pipe(
    Result.getOrThrow(encodePropsJson(props)),
    String.replace(/</g, "\\u003c"),
    String.replace(/\u2028/g, "\\u2028"),
    String.replace(/\u2029/g, "\\u2029")
  )

/** Hydrates every board on the page from its own props script; a page's own board through `own`. */
export const hydrateAll = (diagram: Diagram.Any, own?: Own): void =>
  each("Board", (place, state) => {
    const text = document.getElementById(`${place.id}-props`)?.textContent
    if (text === null || text === undefined) return
    const props = Result.getOrThrow(decodeProps(text))
    const mine = own?.(props)
    hydrate(diagram, mine?.props ?? props, mine?.drag)(place, state)
  })

/** The drawing shown, as `BoardView` maps a pointer into it: its viewBox drawn into its box at one scale, centred. */
const shownIn = (container: Element) =>
  Option.map(
    Array.findFirst(container.querySelectorAll<SVGSVGElement>("svg.ed-root"), (s) => s.clientWidth > 0),
    (svg) => {
      const r = svg.getBoundingClientRect()
      const v = svg.viewBox.baseVal
      const k = Math.max(v.width / r.width, v.height / r.height)
      const dx = r.left + (r.width - v.width / k) / 2
      const dy = r.top + (r.height - v.height / k) / 2
      return {
        toScene: (p: Scene.Point) => ({ x: (p.x - dx) * k, y: (p.y - dy) * k }),
        toClient: (p: Scene.Point) => ({ x: p.x / k + dx, y: p.y / k + dy })
      }
    }
  )

/** The board's answer to the docs character's ask: where a part it holds goes when it drops (`Carry.ts`). */
const answer =
  (diagram: Diagram.Any, board: Board.Board<unknown>, container: Element, drag?: Diagram.Override<any>) =>
  (e: Event): void => {
    if (!(e instanceof CustomEvent)) return
    // oxlint-disable-next-line typescript/consistent-type-assertions -- the character's ask, between two bundles
    const ask = e.detail as DropAsk
    const shown = Option.getOrUndefined(shownIn(container))
    if (shown === undefined) return ask.reply(undefined)
    Effect.gen(function*() {
      const s = yield* SubscriptionRef.get(board.state)
      const target = Diagram.dragTarget(diagram, { look: s.look, width: s.width, drag })
      return yield* Carry.dropPlace(target, s.model, s.scene, { ...ask, at: shown.toScene(ask.at) })
    }).pipe(
      Effect.match({ onFailure: () => ask.reply(undefined), onSuccess: (p) => ask.reply(shown.toClient(p)) }),
      Effect.provideService(Text.TextMetrics, Text.metricsBuiltin),
      Effect.runFork
    )
  }

/**
 * The board's answer once the character lets go: where the part is when the drop has landed (`Carry.landed`), from
 * the board's version as the ask comes, which is before the release it waits on.
 */
const where = (board: Board.Board<unknown>) => (e: Event): void => {
  if (!(e instanceof CustomEvent)) return
  // oxlint-disable-next-line typescript/consistent-type-assertions -- the character's ask, between two bundles
  const ask = e.detail as LandedAsk
  const since = SubscriptionRef.getUnsafe(board.state).version
  Effect.runFork(Effect.map(Carry.landed(board, ask, since), (l) => ask.reply(Option.getOrUndefined(l))))
}

/** The board's model as it is, for the poses a drop on the character's own board saves. */
const modelOf = (board: Board.Board<unknown>) => (e: Event): void => {
  if (!(e instanceof CustomEvent)) return
  // oxlint-disable-next-line typescript/consistent-type-assertions -- the character's ask, between two bundles
  const ask = e.detail as ModelAsk
  ask.reply(SubscriptionRef.getUnsafe(board.state).model)
}

export const hydrate =
  (diagram: Diagram.Any, props: Props, drag?: Diagram.Override<any>) =>
  (container: Element, state: Renderer.State): void => {
    Effect.gen(function*() {
      const board = yield* boardOf(diagram, props, drag)
      const listeners = [
        [DROP, answer(diagram, board, container, drag)],
        [LANDED, where(board)],
        [MODEL, modelOf(board)]
      ] as const
      yield* Effect.acquireRelease(
        Effect.sync(() => Array.forEach(listeners, ([name, l]) => container.addEventListener(name, l))),
        () => Effect.sync(() => Array.forEach(listeners, ([name, l]) => container.removeEventListener(name, l)))
      )
      return yield* Layer.launch(HtmlHydrate.hydrate(pageFor(board, props.label), {}, container, state))
    }).pipe(Effect.scoped, Effect.runFork)
  }
