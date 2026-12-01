/**
 * The core's Board as an Effect UI component, so an Effect UI page names one Board: the core's, its kinds and its
 * Model among it, and `Board`, a component whose props are the board's id, the type it draws, the state and the
 * kinds a reader may use (`Board.pin`, `Board.steps`, `Board.zoom`, a drag from effect-diagram/drag), and whose
 * events are what the core tells the page. What a press, a key, a pointer and a frame do is the core's
 * (`effect-diagram`'s Board), and so is what the board draws, its elements (`Board.elements`). This module writes
 * those as Effect UI's view, sends each event they name as the board's message, and carries out what the core asks
 * (a focus, a frame, a wait, a press's work done before it). It holds no rule of its own.
 *
 *   Board.Board(h, { key: "pets", props: { id: "pets", type: Pie.type, state: pets, allow: [Board.pin] },
 *     onEmit: (event) => (event._tag === "ChangedPin" ? PageMessage.ChangedPinPets({ pinned: event.pinned }) : undefined) })
 *
 * A page that draws one figure makes its board once, `Board.create(figure, { allow, context })`, a component whose
 * props are the id and the state alone:
 *
 *   const Pets = Board.create(Figure.make(Pie, look), { allow: [Board.pin], context })
 *   view:    Pets(h, { key: "pets", props: { id: "pets", state: model.pets }, onEmit: (event) => ... })
 *
 * The board's messages (`BoardMessage`) are a change of one of the page's props, `ChangedPageState`,
 * `ChangedPageStep` and `ChangedPagePin`, and `Received`, which carries any core `Event` as it is, for `update` to
 * hand the core.
 *
 * A board whose page allows nothing is a still picture a screen reader can read (decision 8): its title, and the
 * description its type gives, with no control and nothing that moves. `Still` draws the same picture with none of
 * this module, for a page that only shows diagrams.
 *
 * A parent can't send an Effect UI child a message, so what a page does to its board is a prop the page gives, and
 * the board acts on a change of it (Effect UI's "Who owns the state"):
 *
 * - `pin`: the mark the board shows pinned. Its first value, and each change of it, moves the board's pin there, as
 *   the core's `Board.toPin` does. A reader's own press pins as before and tells the page `ChangedPin`, so a page
 *   that keeps the pin it hears and gives it back has it on the board again when the board is drawn anew.
 * - `transition`: a change of `state` is played from the picture the board showed to the new one, as the core's
 *   `Board.play` plays it. Without it, a change is drawn at once and stops what was playing, as `Board.still` does.
 * - `step`: the step the board shows. A change moves the board there, as `Board.toStep` does, played with
 *   `transition`. A reader's own pick moves the board as before and tells the page `ChangedStep`.
 * - `hold`: with `step`, each step the page moves the board to is held for `hold` milliseconds once its change ends,
 *   and the board then tells the page `HeldOver`, which answers with the next step: the core's `Board.next` walk.
 *
 *   view:    Walk(h, { key: "walk", props: { id: "walk", state, step: model.step, transition: { duration: 500, easing: "cubic-out" }, hold: 1600 },
 *              onEmit: (event) => (event._tag === "HeldOver" ? PageMessage.HeldOverWalk() : event._tag === "ChangedStep" ? ... : undefined) })
 *
 * The board keeps the state it last drew in its Model beside the core's, so it plays a change from what it showed: a
 * Subscription keyed on how many states it has taken runs while the page's differs, and sends `ChangedPageState`;
 * one keyed on the page's step sends `ChangedPageStep`, and one keyed on its pin `ChangedPagePin`. Each is read when
 * its change comes: changing `transition` or `hold` alone plays nothing.
 *
 * NOTE: `Board.tick` through `carry`, a page that keeps the board's clock, has no prop yet. To take it, give the board
 * a prop, and a Subscription keyed on it that sends the message `update` takes it by.
 *
 * @since 0.1.0
 */
import { Command, Component, Mount, Subscription, UiSchema } from "@effect/ui"
import type { View } from "@effect/ui"
import { Html, HtmlSubscription } from "@effect/ui/html"
import { Context, Effect, Match, Option, Predicate, Schema, Stream } from "effect"
import { Drawer, type Figure, type Mark, Motion, type Type } from "effect-diagram"
import { Board as Core, Event, Model, Playing } from "effect-diagram/board"
import { Browser } from "effect-diagram/browser"
import * as Elements from "./internal/Elements.ts"

type MarkType = Mark.Mark

export * from "effect-diagram/board"

// MESSAGE

/**
 * What the board's view, its mount, its Subscription and its Commands tell its `update`: a change of the page's
 * `state`, `step` or `pin` prop, or `Received` carrying any core `Event` directly without tag renaming.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const BoardMessage = UiSchema.TaggedEnum({
  ChangedPageState: {},
  ChangedPageStep: {},
  ChangedPagePin: {},
  Received: { event: Event }
})
export type BoardMessage = typeof BoardMessage.Type

const received = (event: Event): BoardMessage => BoardMessage.Received({ event })

// EVENTS

/**
 * What a board tells its page, the core's word for each: the pin, the hover or the step changed, a held change has
 * been held, and a drag dropped a new state, which the page keeps as its state, or not.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const BoardEvents = UiSchema.TaggedEnum({
  ChangedPin: { pinned: Schema.Option(Schema.String) },
  ChangedHover: { hover: Schema.Option(Schema.String) },
  ChangedStep: { step: Schema.Option(Schema.Int) },
  HeldOver: {},
  Dropped: { state: Schema.Unknown }
})
export type BoardEvents = typeof BoardEvents.Type

// COMMANDS

/**
 * Moves the keyboard's focus to a mark's control once the view has drawn it, as Effect UI runs a Command once the
 * render its `update` caused is committed: an SVG mark's too. A later focus takes the place of one not yet made.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const FocusBoardMark = Command.make(
  "FocusBoardMark",
  { args: { board: Schema.String, mark: Schema.String }, mode: "switch" },
  ({ board, mark }) => Effect.sync(() => Browser.focus(board, mark)).pipe(Effect.as(Component.noop))
)

/**
 * Waits out a change's hold. A later hold takes the place of one under way, whose end the core would let go.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const HoldBoard = Command.make(
  "HoldBoard",
  { args: { ticket: Schema.Int, ms: Schema.Finite }, mode: "switch" },
  ({ ticket, ms }) => Effect.sleep(ms).pipe(Effect.as(received({ _tag: "HoldEnded", ticket })))
)

/** A press's work as `Board.prepared` gives it, which has no Schema of its own. */
const Work = Schema.declare((value: unknown): value is () => boolean => typeof value === "function", { identifier: "Board.Work" })

/**
 * Does a press's work before the press, `Board.prepared`'s, a step at a time: for a slice of about 4 ms after each
 * frame is painted, so the page stays smooth. A later hover or focus stops it, and a press finds what it placed.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const PrepareBoard = Command.make(
  "PrepareBoard",
  { args: { part: Schema.String, work: Work }, mode: "switch" },
  ({ work }) => Browser.prepare(work).pipe(Effect.as(Component.noop))
)

// MOUNT

/**
 * Watches the board while it's on the page: what `Browser.observe` hears of its room, its cards, the keys, a drag's
 * pointer, held by the plane while it's pressed, and zoom and pan, each as one of the core's events.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const ObserveBoard = Mount.makeStream("ObserveBoard", { args: {} }, (node: unknown) =>
  node instanceof HTMLElement ? Browser.events(node) : Stream.never)

// VIEW

/**
 * The page's own card for a card mark, with the state drawn and how the board shows the mark, written with the
 * board's own `h`, since the card is drawn in the board's view and a press on it is the board's; undefined draws the
 * mark itself.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Card<S> = { card(mark: MarkType, state: S, look: Core.MarkLook, h: Html.H<BoardMessage>): View.Input<BoardMessage, never> | undefined }["card"]

const Draws = Schema.declare((value: unknown): value is Core.Draws<unknown> => Predicate.isObject(value) && "draw" in value, { identifier: "Board.Draws" })

const Allow = Schema.declare((value: unknown): value is Core.Allow<unknown> => Predicate.isObject(value) && "update" in value, { identifier: "Board.Allow" })

// A card for a state the board can't know: `never`, so a page's `Card<S>` passes for it. The props' declaration
// writes `Card` out as a plain function, whose state is checked strictly, where `Card` itself is checked both ways.
const CardOf = Schema.declare((value: unknown): value is Card<never> => typeof value === "function", { identifier: "Board.Card" })

/**
 * What every board's props hold beside what it draws: its element's id, the page's cards and its class, and how the
 * page moves it: the mark it shows pinned, how a change of its state plays, the step it shows, and how long a step it
 * moves to is held.
 */
const Own = {
  /** The board's element's id, which its Model keeps from its first render: a board with a new one is a new board, so key it by the id. */
  id: Schema.String,
  card: Schema.optional(CardOf),
  className: Schema.optional(Schema.String),
  /**
   * The mark the board shows pinned, by its id, or none, given by the page. A fresh mount starts with it pinned, and a
   * change moves the pin there, as `Board.toPin` does, drawn at once, telling the page nothing, since it set it. The
   * same pin given again does nothing. A reader's own press, Escape or press on the ground pins or lets go as before
   * and tells the page `ChangedPin`; a page that keeps it gives it back, and a page that doesn't leaves the board at
   * the reader's pin until its pin changes. Left out, the pin is the board's and the reader's alone, and a board drawn
   * anew starts with none.
   */
  pin: Schema.optional(Schema.Option(Schema.String)),
  /**
   * How a change of the page's state, or of `step`, plays: from the picture the board shows, or from the frame on
   * screen while a change plays, to the new one, as `Board.play` plays it. Without it a change of the state is drawn
   * at once and stops what was playing, as `Board.still` stops it, and a change of the step is drawn at once. It's
   * read when a change comes, so changing it alone plays nothing. A state the page gives that is the same in every
   * field as the one the board draws, such as its own copy of a state the board dropped, is no change: the drop's
   * motion goes on. A fresh mount draws the state at once.
   */
  transition: Schema.optional(Playing.fields.plan.fields.transition),
  /**
   * The step the board shows, or none, given by the page. A change moves the board there, as `Board.toStep` does,
   * played with `transition`, and tells the page nothing, since it set it. The same step given again does nothing.
   * A reader's own pick moves the board and tells the page `ChangedStep`; a page that keeps it gives it back, and a
   * page that doesn't leaves the board at the pick until its step changes. A fresh mount starts at the step, drawn at
   * once. Left out, the step is the board's and the reader's alone.
   */
  step: Schema.optional(Schema.Option(Schema.Int)),
  /**
   * With `step`, how long each step the page moves the board to is held once its change ends, in milliseconds,
   * before the board tells the page `HeldOver`, which answers with the next step: the core's `Board.next` walk. Give
   * it for the steps to hold, and leave it out for the last, so the walk stops there, or give the last 0, so `HeldOver`
   * tells the page the walk's last change has ended and the page answers with nothing. A reader's press, Escape or pick
   * lets go of the hold, as `Board.stopped` does, so no `HeldOver` comes: the page hears the reader's `ChangedPin` or
   * `ChangedStep` instead. A change of the step the page makes while one is held lets go of that hold for its own.
   * A fresh mount holds nothing, so a walk under way when the board left the page doesn't go on.
   */
  hold: Schema.optional(Schema.Finite)
}

/**
 * A board's props: its element's id, the type it draws, the state, the kinds a reader may use, the page's cards and
 * its class, and how the page moves it (`pin`, `transition`, `step`, `hold`). The type and the kinds hold functions, which
 * Effect UI's log writes as placeholders.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const BoardProps = Schema.Struct({ ...Own, type: Draws, state: Schema.Unknown, allow: Schema.optional(Schema.Array(Allow)) })
export type BoardProps = typeof BoardProps.Type

/**
 * A board's Model: the core's, and the page's state as the board last took it, from the page or from its own drop,
 * with how many it has taken, so a change of the page's state plays from what the board drew.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type BoardModel<S = unknown> = Model & Readonly<{ taken: S; takes: number }>

/** What a board's props hold for `make`, whatever else they hold. */
type Given<S> = Readonly<{
  id: string
  state: S
  card?: Card<unknown> | undefined
  className?: string | undefined
  pin?: Option.Option<string> | undefined
  transition?: Motion.Transition | undefined
  step?: Option.Option<number> | undefined
  hold?: number | undefined
}>

/** A component of a board, whose props `boardOf` reads the board from, and `state` the Schema of its state. */
const make = <P extends Given<S>, S>(
  name: string,
  props: Schema.Codec<P, unknown>,
  state: Schema.Codec<S, unknown>,
  boardOf: (props: P) => Core.Of<S>
) =>
  Html.component({ name, props, model: Schema.Struct({ ...Model.fields, taken: state, takes: Schema.Int }), message: BoardMessage, events: BoardEvents }).make({
    init: ($) => ({
      ...Core.init({ id: $.props.id, pinned: Option.getOrUndefined($.props.pin ?? Option.none()), step: Option.getOrUndefined($.props.step ?? Option.none()) }),
      taken: $.props.state,
      takes: 0
    }),
    update: ($, message) => {
      const model = $.model
      const board = boardOf($.props)
      const { pin, transition, step, hold } = $.props
      const stepResult = Match.value(message).pipe(
        Match.withReturnType<Readonly<{ taken: S; next: Core.Next<S> }> | undefined>(),
        Match.tagsExhaustive({
          ChangedPageState: () => {
            // The page's state, played from the one the board drew, or drawn at once. One the same in every field is
            // no change, such as the page's copy of a state the board dropped, whose motion goes on.
            if ($.props.state === model.taken) return undefined
            const nextTaken = $.props.state
            const next: Core.Next<S> = Motion.same(nextTaken, model.taken)
              ? [model, []]
              : transition === undefined
              ? [Core.still(model), []]
              : Core.play(model, Core.lit(model, { ...board, state: model.taken }), Core.lit(model, board), { transition })
            return { taken: nextTaken, next }
          },
          ChangedPageStep: () => {
            // The page's step, played from the step shown, and held for the page's walk, or drawn at once.
            if (step === undefined || Option.getOrNull(step) === Option.getOrNull(model.step)) return undefined
            const moved = Core.toStep(model, step)
            const next: Core.Next<S> = transition === undefined && hold === undefined
              ? [Core.still(Core.stopped(moved)), []]
              : Core.play(moved, Core.lit(model, board), Core.lit(moved, board), { transition: transition ?? { duration: 0, easing: "linear" }, hold })
            return { taken: model.taken, next }
          },
          ChangedPagePin: () => {
            // The page's pin, drawn at once, as `Board.toPin` sets it.
            if (pin === undefined || Option.getOrNull(pin) === Option.getOrNull(model.pinned)) return undefined
            return { taken: model.taken, next: [Core.toPin(model, pin), []] }
          },
          Received: ({ event }) => ({ taken: model.taken, next: Core.update(model, event, board) })
        })
      )
      if (stepResult === undefined) return model
      let taken = stepResult.taken
      const [core, requests] = stepResult.next
      const commands: Array<ReturnType<typeof FocusBoardMark.make> | ReturnType<typeof HoldBoard.make> | ReturnType<typeof PrepareBoard.make> | Command.Interrupt> = []
      const told: Array<BoardEvents> = []
      for (const request of requests) {
        Match.value(request).pipe(
          Match.tag("Focus", ({ id }) => {
            commands.push(FocusBoardMark.make({ board: core.id, mark: id }))
          }),
          Match.tag("Frame", () => {
            // The frames' Subscription hears the screen while a change plays (`subscriptions`).
          }),
          Match.tag("Hold", ({ ticket, ms }) => {
            commands.push(HoldBoard.make({ ticket, ms }))
          }),
          Match.tag("Prepare", ({ part }) => {
            const work = Core.prepared(core, board, part)
            commands.push(work === undefined ? Command.interrupt(PrepareBoard) : PrepareBoard.make({ part, work }))
          }),
          Match.tag("Dropped", (dropped) => {
            // The board draws what it dropped, so the page that keeps it changes nothing.
            taken = dropped.state
            told.push(dropped)
          }),
          Match.orElse((event) => {
            told.push(event)
          })
        )
      }
      const kept = taken === model.taken ? (core === model ? model : { ...core, taken, takes: model.takes }) : { ...core, taken, takes: model.takes + 1 }
      return $.set(kept).run(...commands).emit(...told)
    },
    // NOTE: the core asks for each frame by its `Frame` request. Effect UI's frames are a Subscription, which runs
    // while the board has a change playing, the one thing the board asks a frame for, and gives the time since the
    // last frame, so a frame's time is the playing change's last time and that. The other way is a Command per
    // `Frame` request that waits for `requestAnimationFrame`.
    // The page's state is heard while it isn't the one the board took, keyed on how many it has taken, so each
    // state it takes ends the Subscription and a change after it starts another; the page's step and pin on their values.
    subscriptions: ({ model, props }) => {
      const playing = Option.getOrUndefined(model.play.playing)
      return [
        playing !== undefined &&
        HtmlSubscription.onAnimationFrame((delta) => received({ _tag: "Frame", ticket: playing.ticket, now: playing.now + delta, isReduced: Browser.isReduced() })),
        props.state !== model.taken && Subscription.make("BoardState", model.takes, () => Stream.make(BoardMessage.ChangedPageState())),
        props.step !== undefined && Subscription.make("BoardStep", Option.getOrNull(props.step), () => Stream.make(BoardMessage.ChangedPageStep())),
        props.pin !== undefined && Subscription.make("BoardPin", Option.getOrNull(props.pin), () => Stream.make(BoardMessage.ChangedPagePin()))
      ]
    },
    view: (h, model) => {
      const given = boardOf(h.props)
      // A change of the page's state that plays is drawn by its motion, so until it starts the board draws what it took.
      const board = h.props.transition !== undefined && h.props.state !== model.taken ? { ...given, state: model.taken } : given
      const card: Card<S> | undefined = h.props.card
      const cards = card === undefined ? undefined : (mark: MarkType, state: S, look: Core.MarkLook) => card(mark, state, look, h)
      return Elements.element(Core.elements(model, board, { card: cards, className: h.props.className }), h, received).onMount(ObserveBoard().pipe(Mount.map(received)))
    }
  })

/**
 * The board: what its type draws of the state, lit and moving as the core says, each mark a reader can press or take a
 * control, and the page's card in each card mark's box. Its events are what the core tells the page.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const Board = make("Board", BoardProps, Schema.Unknown, (props: BoardProps): Core.Of<unknown> => ({ type: props.type, state: props.state, allow: props.allow }))

// CREATE

/**
 * What a figure's board is made with: the kinds a reader may use, none leaving a still picture (decision 8); the
 * page's one Context, whose drawer draws the figure; and the component's name, which a page with two figures' boards
 * gives each.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type CreateOptions<S> = Readonly<{
  allow?: ReadonlyArray<Core.Allow<S>> | undefined
  context?: Context.Context<never> | undefined
  name?: string | undefined
}>

/**
 * A board for a figure, made once at the top of a page's module, as `@effect/ui-kit`'s components are: the figure
 * taken as it is and drawn by the drawer of the page's Context (`Drawer.fromContext`), else by `Drawer.DEFAULT`, and
 * the kinds a reader may use. Its props are the board's id, the state, the page's cards and its class, and how the
 * page moves it (`pin`, `transition`, `step`, `hold`).
 *
 *   const Visitors = Board.create(Figure.make(Pie, DONUT), { allow: [Board.pin], context })
 *   view:    Visitors(h, { key: "visitors", props: { id: "visitors", state: model.visitors }, onEmit: (event) => ... })
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const create = <M, P extends Type.Places>(figure: Figure.Figure<M, P>, options: CreateOptions<M> = {}) => {
  const type = Drawer.fromContext(options.context ?? Context.empty()).toType(figure)
  const allow = options.allow ?? []
  const State = Schema.declare((value: unknown): value is M => value !== undefined, { identifier: "Board.State" })
  const Props = Schema.Struct({ ...Own, state: State })
  return make(options.name ?? "Board", Props, State, (props: typeof Props.Type): Core.Of<M> => ({ type, state: props.state, allow }))
}
