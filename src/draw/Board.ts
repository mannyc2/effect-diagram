/**
 * A board: a diagram on a page and what a reader does to it, as data, with no DOM, no clock and no framework. Its
 * Model is what the reader pinned, what is under the pointer and the keyboard, the step being read, the way taken
 * at each fork of a reader's form, the zoom, the room it has, how big each card is, a drag under way, and the motion
 * playing. A press, a key, a size and a frame's time reach it as an `Event`, and `update` gives the next Model and
 * what the board asks of whatever shows it, a `Request`: focus a part, the next frame, a wait, or a word to the
 * page. `shown` is what is on screen. So the board is the same for every framework, and for a program with no
 * browser at all: the command line, a still and a video run events through `update` and draw `shown`.
 *
 * Nothing moves that the page didn't name. Each kind of interactivity is a value the page passes in `allow`: `pin`,
 * `steps`, `zoom`, and a drag (`Drag.of(type)` in effect-diagram/drag). A board allowed nothing is a still picture a
 * screen reader can read, and a page carries the code of only the kinds it names.
 *
 *   const board = { type: Pie.type, state: pie, allow: [Board.pin] }
 *   const [next, requests] = Board.update(model, { _tag: "Pressed", id: "slice:Dogs" }, board)
 *   Board.shown(next, board)      the picture, the slice pinned and the rest faded
 *
 * @since 0.1.0
 */
import { Function, Option } from "effect"
import * as Ties from "../internal/picture/Ties.ts"
import * as Description from "../internal/text/Description.ts"
import * as Mark from "../model/Mark.ts"
import type { Mark as MarkType, Picture, Point } from "../model/Mark.ts"
import * as Motion from "../picture/Motion.ts"
import * as Paint from "../picture/Paint.ts"
import * as PictureOps from "../picture/Picture.ts"
import * as View from "../picture/View.ts"
import type { Boards, Event, Model, Play, Playing, Sizes, Ways, Zoom } from "./BoardSchema.ts"
import type { At, Step } from "./Type.ts"

export { Boards, By, Chain, Event, Held, Memory, Model, Play, Playing, Ways, Zoom } from "./BoardSchema.ts"
// The sizes from their own module, not through BoardSchema.ts, so a still that reads them loads none of the board's
// Schemas: through BoardSchema.ts the bundler kept all of them, 1.6 KB gzipped in a still page.
export { Size, Sizes } from "./SizeSchema.ts"

// MODEL

/**
 * The picture at its own size, where it's drawn.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const UNZOOMED: Zoom = { scale: 1, x: 0, y: 0 }

const NO_WAYS: Ways = {}

const NO_SIZES: Sizes = {}

const STILL: Play = { playing: Option.none(), tickets: 0, hold: Option.none(), focus: Option.none() }

/**
 * A board with nothing pinned, held or playing, before it has measured its room.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const init = (config: Readonly<{ id: string; pinned?: string | undefined; step?: number | undefined }>): Model => ({
  id: config.id,
  pinned: Option.fromUndefinedOr(config.pinned),
  hover: Option.none(),
  cursor: Option.none(),
  step: Option.fromUndefinedOr(config.step),
  ways: NO_WAYS,
  zoom: UNZOOMED,
  width: Option.none(),
  sizes: NO_SIZES,
  held: Option.none(),
  play: STILL,
  said: ""
})

/**
 * The board with this id, or a new one when the page has none yet.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const at = (boards: Boards, id: string): Model => boards[id] ?? init({ id })

// REQUEST

/**
 * What a board asks of whatever shows it. `Focus` moves the keyboard's focus to a mark's control once it's drawn.
 * `Frame` asks for the screen's next frame, which comes back as the `Frame` event with its ticket, and `Hold` for a
 * wait, which comes back as `HoldEnded`. `Prepare` asks for a drag's targets to be worked out in slices before a
 * press. The rest tell the page: what a reader pinned, the mark under the pointer and the step being read changed,
 * a drag dropped a new state, and a change held once it ended has been held, so a page walking a board's steps
 * plays the next.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Request<S> =
  | Readonly<{ _tag: "Focus"; id: string }>
  | Readonly<{ _tag: "Frame"; ticket: number }>
  | Readonly<{ _tag: "Hold"; ticket: number; ms: number }>
  | Readonly<{ _tag: "Prepare"; part: string }>
  | Readonly<{ _tag: "ChangedPin"; pinned: Option.Option<string> }>
  | Readonly<{ _tag: "ChangedHover"; hover: Option.Option<string> }>
  | Readonly<{ _tag: "ChangedStep"; step: Option.Option<number> }>
  | Readonly<{ _tag: "Dropped"; state: S }>
  | Readonly<{ _tag: "HeldOver" }>

/**
 * What a board tells the page, of all it asks: the pin, the mark under the pointer or the step changed, or a change
 * held has been held. A drop is the page's to keep, as `Dropped`, and the rest are the presenter's to do.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Told = Extract<Request<never>, Readonly<{ _tag: "ChangedPin" | "ChangedHover" | "ChangedStep" | "HeldOver" }>>

/**
 * One step of a board: its next Model and what it asks.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Next<S> = readonly [Model, ReadonlyArray<Request<S>>]

const NOTHING: ReadonlyArray<never> = []

const same = (model: Model): Next<never> => [model, NOTHING]

// WHAT A BOARD DRAWS

/**
 * What a board needs of a type: how it draws a model, in the form its room takes where it has forms, its steps
 * where it has them, and how it places a model without paint where it can, which a drag probes with. A Type is one,
 * and so is a drawing a page made, `{ draw: () => picture }`. Its functions are methods, so a kind that reads no
 * state, such as `pin`, is one value for every type.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export interface Draws<S> {
  draw(model: S, options?: At): Picture
  readonly place?: { place(model: S, options?: At): Picture }["place"] | undefined
  readonly steps?: Reads<S, ReadonlyArray<Step>> | undefined
  readonly title?: Reads<S, string> | undefined
  /** The state said in words, as `Type.describe` says it: what the board's drawing says where it gives no words of its own. */
  readonly describe?: Reads<S, string> | undefined
}

/** A function of the state, checked both ways as a method's parameters are, so a Type's own fits. */
type Reads<S, A> = { read(model: S): A }["read"]

/**
 * A board as `update` and `shown` take it: the type, the state it draws, and the kinds the page allows.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Of<S> = Readonly<{ type: Draws<S>; state: S; allow?: ReadonlyArray<Allow<S>> | undefined }>

/**
 * A kind of interactivity: a value the page passes in `allow`, whose own functions the board calls. `update` takes
 * an event the board has already followed (the mark under the pointer, the cursor, a size, a frame) and gives the
 * next Model and its requests, or undefined where the kind takes no notice of it; the first kind that answers ends
 * the event, and a kind that holds the board, such as a drag with a part held, is asked first. `pressable` names
 * the marks a press reaches, and `grabbable` the marks a pointer takes hold of, as a drag's parts; each is a control
 * on the board. `shown` is what the board shows while the kind holds it, such as a drag's preview, and `prepare`
 * the work a press on a part would do, done before it a slice at a time (the `Prepare` request). A page can write a
 * kind of its own in this shape, so the set stays open. A kind that reads no state is an `Allow<never>`, which
 * serves every type.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export interface Allow<S> {
  readonly name: string
  update(model: Model, event: Event, board: Of<S>): Next<S> | undefined
  pressable?(picture: Picture, board: Of<S>): ReadonlySet<string>
  grabbable?(picture: Picture, board: Of<S>): ReadonlySet<string>
  shown?(model: Model): Picture | undefined
  /** Whether it holds the board now, so it hears an event before the other kinds. */
  holds?(model: Model): boolean
  prepare?(model: Model, board: Of<S>, part: string): Iterator<void> | undefined
}

const kindsOf = <S>(board: Of<S>): ReadonlyArray<Allow<S>> => board.allow ?? []

/** A drawing kept for a type at a room: a method, so one kept for any state serves the type's own. */
type Drawer<S> = { draw(state: S): Picture }

// NOTE: a cache of drawings: by the type, the room and the sizes, then the state drawn. It changes no result, only
// how often a type draws the same model at the same room, since a view is drawn again for every hover and every
// frame, and a drag draws each state it reaches with the same function, which its own caches know it by. The
// placements are kept the same way, apart, as a drag probes each state it tries with one.
const drawers = new WeakMap<object, Map<string, Drawer<never>>>()
const placers = new WeakMap<object, Map<string, Drawer<never>>>()

const MOST_ROOMS = 8

/** A drawing kept for each state an object is, as the drawers keep one: a state that's no object is drawn each time. */
const keptFor = <S>(draw: (state: S) => Picture): Drawer<S> => {
  const pictures = new WeakMap<object, Picture>()
  return {
    draw: (state) => {
      if (typeof state !== "object" || state === null) return draw(state)
      const kept = pictures.get(state)
      if (kept !== undefined) return kept
      const picture = draw(state)
      pictures.set(state, picture)
      return picture
    }
  }
}

/** The drawer kept by `key` in `cache` for the type, or `make`'s, kept there, the oldest let go past `most`. */
const keptAt = <S>(cache: WeakMap<object, Map<string, Drawer<never>>>, type: object, key: string, most: number, make: () => Drawer<S>): Drawer<S> => {
  const rooms = cache.get(type) ?? new Map<string, Drawer<never>>()
  const known: Drawer<S> | undefined = rooms.get(key)
  if (known !== undefined) return known
  const made = make()
  if (rooms.size >= most) rooms.clear()
  rooms.set(key, made)
  cache.set(type, rooms)
  return made
}

/** The room under which a card may set its words larger: a phone's. */
const PHONE = 600

/** The picture in its type's words where it gives none of its own, as a still says them (`Type.still`). */
const described = <S>(type: Draws<S>, state: S, picture: Picture): Picture =>
  picture.description !== undefined || type.describe === undefined ? picture : { ...picture, description: type.describe(state) }

/**
 * How the board draws a state: what its type draws at the board's room and the sizes its cards were measured at, in
 * the form that room takes where the type has forms, in its type's words where it gives none, as a still draws it
 * there. A form a reader reads, as the flowchart's rail, is drawn again in that form with what its reader did: the
 * way taken at each fork, where the page allows a kind, the pin and the step, which the form shows the way of. A
 * still board draws every way at a fork, as no reader picks one, so it's what `Type.render` draws in its room. Each
 * is remembered for the same type, room, sizes and state, and a reader's form for the same ways, pin and step too,
 * as one function for as long as they stay, which a drag draws each state it reaches with.
 *
 * NOTE: the other way was a reader's form drawn once, with what its reader did, in place of the drawing. Then each
 * pin, way and step would key the drawing, so the board would draw every form its room tries again on each, not the
 * reader's form alone. To take it, pass the ways, the pin and the step in `options`, and return `wide`.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const drawer = <S>(model: Model, board: Of<S>): ((state: S) => Picture) =>
  keptBy(drawers, model, board, (state, at) => described(board.type, state, board.type.draw(state, at)))

/**
 * How the board places a state without paint, where its type can (`Draws.place`): each card and frame where the
 * board's drawing of it puts them, at the same room and sizes, in the form the drawing takes there, a reader's form
 * placed again with what its reader did, remembered as the drawings are. A drag probes each state it tries with it.
 * None where the type gives no placement.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const placer = <S>(model: Model, board: Of<S>): ((state: S) => Picture) | undefined => {
  const place = board.type.place
  return place === undefined ? undefined : keptBy(placers, model, board, (state, at) => place(state, at))
}

/**
 * The function of the state that `by` draws at the board's room and sizes, kept in `cache` by the type, the room
 * and the sizes, a reader's form drawn again with what its reader did.
 */
const keptBy = <S>(cache: WeakMap<object, Map<string, Drawer<never>>>, model: Model, board: Of<S>, by: (state: S, at: At) => Picture): ((state: S) => Picture) => {
  const options: At = {
    ...Option.match(model.width, { onNone: () => ({}), onSome: (room) => ({ room }) }),
    ...(Object.keys(model.sizes).length === 0 ? {} : { sizes: model.sizes })
  }
  const type = board.type
  const wide = keptAt<S>(cache, type, JSON.stringify(options), MOST_ROOMS, () => keptFor((state) => by(state, options))).draw
  const pinned = Option.getOrUndefined(model.pinned)
  const step = Option.getOrUndefined(model.step)
  const read: At = {
    ...(kindsOf(board).length === 0 ? {} : { ways: model.ways }),
    ...(pinned === undefined ? {} : { pinned }),
    ...(step === undefined ? {} : { step })
  }
  if (Object.keys(read).length === 0) return wide
  return (state) => {
    const picture = wide(state)
    const form = picture.form
    if (form?.reader !== true) return picture
    const at: At = { ...options, ...read, form: form.name }
    return keptAt<S>(cache, type, JSON.stringify(at), MOST_ROOMS, () => keptFor((each) => by(each, at))).draw(state)
  }
}

/**
 * What the type draws for the board's room: the state's own drawing, with nothing lit and nothing moving.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const drawn = <S>(model: Model, board: Of<S>): Picture => drawer(model, board)(board.state)

/** What a reader lit, for the one look: the mark pinned, a legend's entry for a kind among them, and the step being read. */
const litOf = <S>(model: Model, board: Of<S>): Paint.Lit => {
  const pinned = Option.getOrUndefined(model.pinned)
  return {
    ...(pinned === undefined ? {} : { pin: pinned }),
    ...(Option.isNone(model.step) || board.type.steps === undefined ? {} : { step: model.step.value, steps: board.type.steps(board.state) })
  }
}

/**
 * The share of a change's time gone, from 0 to 1: none until its first frame has come.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const progressOf = (playing: Playing): number =>
  Option.match(playing.at, {
    onNone: () => 0,
    onSome: (at) => Math.max(0, Math.min(1, (playing.now - at) / playing.plan.transition.duration))
  })

/** The frame on screen while a change plays, leaving where it is a part a reader holds; undefined when none plays. */
const playingFrame = (model: Model): Picture | undefined =>
  Option.getOrUndefined(Option.map(model.play.playing, (playing) => Motion.frame(playing.plan, progressOf(playing), Option.getOrUndefined(model.held)?.part)))

/**
 * A picture of the board's, lit with what the reader lit: the pin and the step written into each mark's opacity.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const lighted = <S>(model: Model, board: Of<S>, picture: Picture): Picture => Paint.lit(picture, litOf(model, board))

/**
 * The drawing as the board draws it now, lit, with no motion: the picture a change plays from and to.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const lit = <S>(model: Model, board: Of<S>): Picture => lighted(model, board, drawn(model, board))

/**
 * What is on screen: the frame of the change playing, or what a kind that holds the board shows, such as a drag's
 * preview, lit as the drawing is, or else the drawing at the board's room with what the reader lit written into
 * each mark's opacity. A video draws it at each time.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const shown = <S>(model: Model, board: Of<S>): Picture => {
  const frame = playingFrame(model)
  if (frame !== undefined) return frame
  for (const kind of kindsOf(board)) {
    const held = kind.shown?.(model)
    if (held !== undefined) return lighted(model, board, held)
  }
  return lit(model, board)
}

/**
 * How each mark is shown: pinned, under the pointer, held, a control a press or a pointer takes and the arrow keys'
 * stop, its tie to the pin and its place in the walk.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type MarkLook = Readonly<{
  /** It's the mark pinned: its control says it's pressed. */
  isPinned: boolean
  /** It's the mark under a mouse. */
  isHovered: boolean
  /** It draws the part pinned or the part under a mouse, which each take a tint (`Paint.tints`), every mark of the part. */
  tint: Paint.Tint
  /** The part a drag holds, or one of its own parts. */
  isHeld: boolean
  /** A press reaches it: the page allows a kind that takes its press. */
  isPressable: boolean
  /** A pointer takes hold of it, and Space picks it up: the page allows a drag that moves its part. */
  isGrabbable: boolean
  /** It's the one control of the board's that Tab stops at. */
  isCursor: boolean
  /** The board's room is under 600, a phone's, where a card may set its words larger. */
  isNarrow: boolean
  /** A card the board draws in an outline that isn't a plain box, as a node in a diamond is (`Cards.shaped`): the page's card holds its words alone. */
  isShaped: boolean
  focus: Paint.Focus
  step: Paint.Step
  /**
   * How much of the part shows before the look fades it: its mark's own opacity, 1 where it has none. A part far from
   * the pin shows at it, and its style's, under a mouse (`--ed-opacity`).
   */
  unfaded: number
}>

/**
 * The marks a press reaches, by id: those the kinds the page allows take a press on, and the ways at a reader's form's
 * forks, which a board takes a press on whatever it allows; none where it allows nothing.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const pressable: {
  <S>(board: Of<S>): (picture: Picture) => ReadonlySet<string>
  <S>(picture: Picture, board: Of<S>): ReadonlySet<string>
} = /* @__PURE__ */ Function.dual(2, <S>(picture: Picture, board: Of<S>): ReadonlySet<string> => {
  const ids = new Set<string>()
  const kinds = kindsOf(board)
  for (const kind of kinds) for (const id of kind.pressable?.(picture, board) ?? []) ids.add(id)
  if (kinds.length > 0) for (const mark of picture.marks) if (mark.press === true && Mark.wayOf(mark) !== undefined) ids.add(mark.id)
  return ids
})

/**
 * The marks a pointer takes hold of, by id: the parts the drags the page allows move, none where it allows none.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const grabbable: {
  <S>(board: Of<S>): (picture: Picture) => ReadonlySet<string>
  <S>(picture: Picture, board: Of<S>): ReadonlySet<string>
} = /* @__PURE__ */ Function.dual(2, <S>(picture: Picture, board: Of<S>): ReadonlySet<string> => {
  const ids = new Set<string>()
  for (const kind of kindsOf(board)) for (const id of kind.grabbable?.(picture, board) ?? []) ids.add(id)
  return ids
})

/** The board's controls, by id: each mark a press reaches or a pointer takes hold of. */
const controls = <S>(picture: Picture, board: Of<S>): ReadonlySet<string> => {
  const ids = new Set(pressable(picture, board))
  for (const id of grabbable(picture, board)) ids.add(id)
  return ids
}

/**
 * The marks a reader can press in reading order: by rows from the top, then from the left, as the arrow keys move.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const readingOrder: {
  (ids: ReadonlySet<string>): (picture: Picture) => ReadonlyArray<string>
  (picture: Picture, ids: ReadonlySet<string>): ReadonlyArray<string>
} = /* @__PURE__ */ Function.dual(2, (picture: Picture, ids: ReadonlySet<string>): ReadonlyArray<string> => {
  const ROW = 8
  return picture.marks
    .filter((mark) => ids.has(mark.id))
    .map((mark) => ({ mark, box: Mark.bounds(mark) }))
    .sort((a, b) => Math.round(a.box.y / ROW) - Math.round(b.box.y / ROW) || a.box.x - b.box.x)
    .map(({ mark }) => mark.id)
})

/** Whether a mark is the part, or one of its own parts: the mark whose id is the part's and a colon and more. */
const isPartOf = (part: string, id: string): boolean => id === part || id.startsWith(`${part}:`)

/**
 * A card drawn in an outline that isn't a plain box, as a graph's node in a shape is: the outline's marks, and the room its words take.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Shaped = Readonly<{ marks: ReadonlyArray<MarkType>; words: Mark.Box | undefined }>

/**
 * A picture's cards as a presenter draws them, with the page's own card in each card mark's box. `parts` are the
 * card marks that draw a part of another card, such as a node's label inside its box, by the card that draws
 * them: the card whose id begins theirs and whose part of the model holds theirs, the outermost where two do. A
 * part is named for its card as well as tied to it, since a drag's ghost of a card draws the same part of the
 * state as the card held, and neither is a part of the other. `shaped` are the cards whose outline isn't a plain
 * box, by the card's id: the outline, the sheets behind it and the parts over it, such as a cylinder's lid, each
 * at its card's opacity, since the card fades them as one, and the box its label and note take.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Cards = Readonly<{ parts: ReadonlyMap<string, string>; shaped: ReadonlyMap<string, Shaped> }>

const around = (a: Mark.Box, b: Mark.Box): Mark.Box => {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y }
}

// NOTE: each picture's cards are found once, so a render reads them in one pass. No caller can tell.
const cardCache = new WeakMap<Picture, Cards>()

/**
 * The picture's cards, its parts and its shaped outlines, as `Cards` says.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const cardsOf = (picture: Picture): Cards => {
  const known = cardCache.get(picture)
  if (known !== undefined) return known
  const cards = new Map(picture.marks.filter((mark) => mark.card === true).map((mark) => [mark.id, mark]))
  const parts = new Map<string, string>()
  for (const mark of cards.values()) {
    for (let cut = mark.id.lastIndexOf(":"); cut > 0; cut = mark.id.lastIndexOf(":", cut - 1)) {
      const card = cards.get(mark.id.slice(0, cut))
      if (card !== undefined && mark.of.length > 0 && Ties.startsWith(mark.of, card.of)) parts.set(mark.id, card.id)
    }
  }
  const outlines = new Map<string, Array<MarkType>>()
  const words = new Map<string, Mark.Box>()
  for (const mark of picture.marks) {
    const card = mark.card === true ? cards.get(parts.get(mark.id) ?? mark.id) : undefined
    if (card?.role !== "node") continue
    const { opacity: _, ...bare } = mark
    if (mark === card) outlines.set(card.id, [...(outlines.get(card.id) ?? []), { ...bare, role: "shape", press: false }])
    else if (mark.role === "node-detail" && mark.of.length === card.of.length) outlines.set(card.id, [...(outlines.get(card.id) ?? []), bare])
    else if (mark.role === "node-label" || mark.role === "node-note") {
      const known = words.get(card.id)
      const box = Mark.bounds(mark)
      words.set(card.id, known === undefined ? box : around(known, box))
    }
  }
  const shaped = new Map<string, Shaped>()
  for (const [id, outline] of outlines) {
    if (outline.length > 1 || outline[0]?.shape.type !== "box") shaped.set(id, { marks: outline, words: words.get(id) })
  }
  const made: Cards = { parts, shaped }
  cardCache.set(picture, made)
  return made
}

/**
 * What a board shows a presenter: the picture, its controls in reading order, how to show each mark, and its cards.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Seen = Readonly<{ picture: Picture; order: ReadonlyArray<string>; look: (mark: MarkType) => MarkLook; cards: Cards }>

/**
 * What a presenter draws for the board now: `shown`, with the look of each of its marks.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const seen = <S>(model: Model, board: Of<S>): Seen => seenOf(model, board, shown(model, board))

/** A picture the board shows, `shown` or a still's, with the look of each of its marks. */
const seenOf = <S>(model: Model, board: Of<S>, picture: Picture): Seen => {
  const drawing = drawn(model, board)
  const presses = pressable(drawing, board)
  const grabs = grabbable(drawing, board)
  const order = readingOrder(drawing, controls(drawing, board))
  const cursor = Option.getOrUndefined(Option.filter(model.cursor, (id) => order.includes(id))) ?? order[0]
  const light = Ties.lights(drawing.marks, litOf(model, board))
  const byId = new Map(drawing.marks.map((mark) => [mark.id, mark]))
  const pinned = Option.getOrUndefined(model.pinned)
  const hover = Option.getOrUndefined(model.hover)
  const tint = Ties.tints(drawing.marks, { pin: pinned, hover })
  const held = Option.getOrUndefined(model.held)?.part
  const isNarrow = Option.exists(model.width, (room) => room < PHONE)
  const { shaped } = cardsOf(drawing)
  return {
    picture,
    order,
    cards: cardsOf(picture),
    look: (mark) => {
      const drawn = byId.get(mark.id) ?? mark
      const [focus, step] = light(drawn)
      return {
        isPinned: mark.id === pinned,
        isHovered: mark.id === hover,
        tint: tint(drawn),
        isHeld: held !== undefined && isPartOf(held, mark.id),
        isPressable: presses.has(mark.id),
        isGrabbable: grabs.has(mark.id),
        isCursor: mark.id === cursor,
        isNarrow,
        isShaped: shaped.has(mark.id),
        focus,
        step,
        unfaded: drawn.opacity ?? 1
      }
    }
  }
}

const textOf = (mark: MarkType): string | undefined =>
  mark.title ?? mark.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" ")

// NOTE: each picture's names are found once, so a render names its parts in one pass. No caller can tell.
const nameCache = new WeakMap<Picture, ReadonlyMap<string, string>>()

/**
 * What each part of a picture is called, for its control's label and the live region: its title or its words, or
 * else the name its type gives it, as a flowchart names a line by its ends, or else the words of its own parts, as a
 * card's are in its label, or else its id.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const names = (picture: Picture): ReadonlyMap<string, string> => {
  const known = nameCache.get(picture)
  if (known !== undefined) return known
  const own = new Map<string, string>()
  const parts = new Map<string, Array<string>>()
  for (const mark of picture.marks) {
    const text = textOf(mark)
    if (text === undefined || text === "") continue
    own.set(mark.id, text)
    const cut = mark.id.lastIndexOf(":")
    if (cut > 0) parts.set(mark.id.slice(0, cut), [...(parts.get(mark.id.slice(0, cut)) ?? []), text])
  }
  const made = new Map(picture.marks.map((mark) => [mark.id, own.get(mark.id) ?? mark.name ?? parts.get(mark.id)?.join(" ") ?? mark.id]))
  nameCache.set(picture, made)
  return made
}

/**
 * A part's name as the live region says it: a title that is a sentence keeps its words and leaves the stop to what follows.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const spoken: {
  (id: string): (picture: Picture) => string
  (picture: Picture, id: string): string
} = /* @__PURE__ */ Function.dual(2, (picture: Picture, id: string): string => (names(picture).get(id) ?? id).replace(/[.\s]+$/, ""))

// PLAY

/**
 * The board with nothing playing, as a press, or a drop with no motion, leaves it.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const still = (model: Model): Model => (Option.isNone(model.play.playing) ? model : { ...model, play: { ...model.play, playing: Option.none() } })

/**
 * How a change plays: its motion, how long its last picture is held before the page is told, and the mark the keys' focus goes back to once it ends.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Plays = Readonly<{ transition?: Motion.Transition | undefined; hold?: number | undefined; focus?: string | undefined }>

/**
 * A plan played: each part moves as the plan says, a frame at a time, and with `hold` the last picture is held that
 * many milliseconds once the change ends before the page is told (`HeldOver`). With `focus`, the keyboard's focus
 * goes back to that mark once it ends.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const played = (model: Model, plan: Motion.Plan, options: Omit<Plays, "transition"> = {}): Next<never> => {
  const ticket = model.play.tickets + 1
  return [
    {
      ...model,
      play: { playing: Option.some({ plan, at: Option.none(), now: 0, ticket }), tickets: ticket, hold: Option.fromUndefinedOr(options.hold), focus: Option.fromUndefinedOr(options.focus) }
    },
    [{ _tag: "Frame", ticket }]
  ]
}

/**
 * A change played, from the picture on screen to the next: a drop's, a step's, or the page's own when it changes the
 * state. A change while one plays starts from the frame on screen, so nothing jumps. A reader who asks for less
 * motion sees `to` at the next frame. With `hold` and `focus`, as `played`.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const play = (model: Model, from: Picture, to: Picture, options: Plays = {}): Next<never> =>
  played(model, Motion.plan(playingFrame(model) ?? from, to, options.transition ?? Motion.TRANSITION), options)

/**
 * Lets go of the hold: the change playing ends where it was going, and the page isn't told.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const stopped = (model: Model): Model => (Option.isNone(model.play.hold) ? model : { ...model, play: { ...model.play, hold: Option.none() } })

const framed = (model: Model, ticket: number, now: number, isReduced: boolean): Next<never> => {
  const playing = Option.getOrUndefined(Option.filter(model.play.playing, (each) => each.ticket === ticket))
  if (playing === undefined) return same(model)
  // A change's time runs from its first frame. A reader who asks for less motion is shown the plan with no time.
  const at = Option.getOrElse(playing.at, () => now)
  const plan = isReduced ? Motion.instant(playing.plan) : playing.plan
  if (now - at < plan.transition.duration) {
    return [{ ...model, play: { ...model.play, playing: Option.some({ ...playing, at: Option.some(at), now }) } }, [{ _tag: "Frame", ticket }]]
  }
  // Nothing moves while a change is held, so no frame is asked for. A part the keys dropped has the focus again.
  const ended = { ...model, play: { ...model.play, playing: Option.none(), focus: Option.none() } }
  const focus: ReadonlyArray<Request<never>> = Option.match(model.play.focus, { onNone: () => NOTHING, onSome: (id) => [{ _tag: "Focus", id }] })
  return Option.match(model.play.hold, { onNone: () => [ended, focus], onSome: (ms) => [ended, [...focus, { _tag: "Hold", ticket, ms }]] })
}

// A hold is over for the last change only, if it's still held: a change since, or a stop, let it go.
const holdEnded = (model: Model, ticket: number): Next<never> =>
  ticket !== model.play.tickets || Option.isSome(model.play.playing) || Option.isNone(model.play.hold)
    ? same(model)
    : [{ ...model, play: { ...model.play, hold: Option.none() } }, [{ _tag: "HeldOver" }]]

// UPDATE

const isSame = <A>(a: Option.Option<A>, b: Option.Option<A>): boolean => (Option.isNone(a) ? Option.isNone(b) : Option.isSome(b) && a.value === b.value)

const sameSizes = (a: Sizes, b: Sizes): boolean => {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => a[key]?.width === b[key]?.width && a[key]?.height === b[key]?.height)
}

/**
 * The board with the room it measured across and each card's size, as `update` keeps a `Measured`, and the board
 * as it was where neither changed, so a page keeps the Model it has. It's all a still keeps (`effect-diagram/ui`'s
 * `Still`), since a reader does nothing to it.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const measured = (model: Model, width: number, sizes: Sizes): Model => {
  const kept = sameSizes(model.sizes, sizes) ? model.sizes : sizes
  return isSame(model.width, Option.some(width)) && kept === model.sizes ? model : { ...model, width: Option.some(width), sizes: kept }
}

const hovering = (model: Model, hover: Option.Option<string>): Next<never> =>
  isSame(hover, model.hover) ? same(model) : [{ ...model, hover }, [{ _tag: "ChangedHover", hover }]]

const MOVES: Readonly<Record<string, (at: number, last: number) => number>> = {
  ArrowRight: (at) => at + 1,
  ArrowDown: (at) => at + 1,
  ArrowLeft: (at) => at - 1,
  ArrowUp: (at) => at - 1,
  Home: () => 0,
  End: (_, last) => last
}

/** The arrow keys, Home and End on a control: the cursor moves to the next control that way, in reading order. */
const cursorMoved = <S>(model: Model, board: Of<S>, id: string, key: string): Next<never> | undefined => {
  const move = MOVES[key]
  if (move === undefined) return undefined
  const drawing = drawn(model, board)
  const order = readingOrder(drawing, controls(drawing, board))
  const at = order.indexOf(id)
  if (at < 0) return undefined
  const target = order[Math.max(0, Math.min(order.length - 1, move(at, order.length - 1)))]
  return target === undefined || target === id ? same(model) : [{ ...model, cursor: Option.some(target) }, [{ _tag: "Focus", id: target }]]
}

/**
 * A way picked at a fork of a reader's form, as the board keeps it. A way that leaves the pinned part off the form lets
 * the pin go, so the form shows the way picked.
 */
const picked = <S>(model: Model, board: Of<S>, fork: string, to: string): Next<never> => {
  if (model.ways[fork] === to) return same(model)
  const next: Model = { ...model, ways: { ...model.ways, [fork]: to } }
  const pinned = Option.getOrUndefined(model.pinned)
  if (pinned === undefined) return same(next)
  const unpinned: Model = { ...next, pinned: Option.none() }
  return drawn(unpinned, board).marks.some((mark) => mark.id === pinned) ? same(next) : [unpinned, [{ _tag: "ChangedPin", pinned: Option.none() }]]
}

/** The way a mark of the board's drawing picks, by the mark's id, where it's one. */
const wayAt = <S>(model: Model, board: Of<S>, id: string): readonly [fork: string, to: string] | undefined => {
  const mark = drawn(model, board).marks.find((each) => each.id === id)
  return mark === undefined ? undefined : Mark.wayOf(mark)
}

/**
 * What the board follows of every event, whatever it allows: its room, the frames of a change, the pointer and the
 * keyboard's focus, and a way picked at a fork of its reader's form, by a press, Enter or Space on the way's mark.
 */
const followed = <S>(model: Model, event: Event, board: Of<S>): Next<never> | undefined => {
  switch (event._tag) {
    case "PickedWay":
      return picked(model, board, event.fork, event.to)
    case "Pressed": {
      const way = Option.isSome(model.held) ? undefined : wayAt(model, board, event.id)
      return way === undefined ? undefined : picked(model, board, ...way)
    }
    case "Measured":
      return same(measured(model, event.width, event.sizes))
    case "Frame":
      return framed(model, event.ticket, event.now, event.isReduced)
    case "HoldEnded":
      return holdEnded(model, event.ticket)
    case "Hovered":
      return Option.isSome(model.held) ? same(model) : hovering(model, event.id)
    case "Focused": {
      const [next, requests] = hovering(model, Option.some(event.id))
      return [{ ...next, cursor: Option.some(event.id) }, requests]
    }
    case "Blurred":
      return isSame(model.hover, Option.some(event.id)) ? hovering(model, Option.none()) : same(model)
    case "Key": {
      if (Option.isSome(model.held) || Option.isNone(event.id) || event.shift) return undefined
      const way = event.key === "Enter" || event.key === " " ? wayAt(model, board, event.id.value) : undefined
      return way === undefined ? cursorMoved(model, board, event.id.value, event.key) : picked(model, board, ...way)
    }
    default:
      return undefined
  }
}

/**
 * The work a press on a part would do, done before the press a step a call, true once it's done: what each kind
 * the page allows prepares for the part (a `Prepare` request asks for it). Undefined where there's none, or where
 * the part has stopped being the one a reader may press next, under the pointer or the keys' focus, or a part is
 * held: a later hover or focus asks for its own.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const prepared = <S>(model: Model, board: Of<S>, part: string): (() => boolean) | undefined => {
  if (Option.isSome(model.held) || !(isSame(model.hover, Option.some(part)) || isSame(model.cursor, Option.some(part)))) return undefined
  const works = kindsOf(board).flatMap((kind) => {
    const work = kind.prepare?.(model, board, part)
    return work === undefined ? [] : [work]
  })
  return works.length === 0 ? undefined : () => works.every((work) => work.next().done === true)
}

/** Events the board follows and then offers its kinds too, such as a hover a drag prepares for. */
const OFFERED: ReadonlySet<Event["_tag"]> = new Set(["Hovered", "Focused"])

/**
 * One step of a board, with only data in and out: the event followed, then offered to the kinds the page allows,
 * the one that holds the board first, until one answers.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const update = <S>(model: Model, event: Event, board: Of<S>): Next<S> => {
  const own = followed(model, event, board)
  if (own !== undefined && !OFFERED.has(event._tag)) return own
  const [after, told] = own ?? same(model)
  const kinds = kindsOf(board)
  const ordered = [...kinds.filter((kind) => kind.holds?.(after) === true), ...kinds.filter((kind) => kind.holds?.(after) !== true)]
  for (const kind of ordered) {
    const answer = kind.update(after, event, board)
    if (answer !== undefined) return [answer[0], [...told, ...answer[1]]]
  }
  return [after, told]
}

/**
 * Whether a board takes an event: whether `update` changes its Model or asks for anything. A presenter keeps the
 * browser from its own use of a key the board takes, and leaves it every other.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const takes = <S>(model: Model, event: Event, board: Of<S>): boolean => {
  const [next, requests] = update(model, event, board)
  return next !== model || requests.length > 0
}

// PIN

/**
 * The pin moved to a mark, or let go, and the live region says which part: "Write, pinned." or "Write, unpinned.",
 * as a drag says "Write, dropped.". The part is named in the drawing with it pinned, which draws it, as a rail draws
 * the way a pinned stop is on.
 */
const pinning = <S>(model: Model, board: Of<S>, pinned: Option.Option<string>): Next<never> => {
  if (isSame(pinned, model.pinned)) return same(model)
  // The two pins differ, so one of them is a part: the one pinned, or the one let go.
  const part = Option.orElse(pinned, () => model.pinned)
  const said = Option.match(part, {
    onNone: () => model.said,
    onSome: (id) => `${spoken(drawn({ ...model, pinned: part }, board), id)}, ${Option.isSome(pinned) ? "pinned" : "unpinned"}.`
  })
  return [{ ...model, pinned, said }, [{ _tag: "ChangedPin", pinned }]]
}

/** The pin moved to a mark, or let go where that mark has it, with the cursor on the mark. */
const toggled = <S>(model: Model, board: Of<S>, id: string): Next<never> => {
  const [next, requests] = pinning(model, board, isSame(model.pinned, Option.some(id)) ? Option.none() : Option.some(id))
  return [{ ...next, cursor: Option.some(id) }, requests]
}

/** The part of the model a mark draws, as far as its last place in a list: a slice, a column, a card in a column. */
const partOf = (mark: MarkType): string | undefined => {
  let last = mark.of.length - 1
  while (last >= 0 && typeof mark.of[last] !== "number") last--
  return last < 0 ? undefined : JSON.stringify(mark.of.slice(0, last + 1))
}

/**
 * The marks a pin takes a press on: those the type marks pressable, or, in a type that marks none, the first mark
 * drawn of each part of a list in its model, such as a pie's slices or a kanban's columns and cards.
 */
const pinnable = (picture: Picture): ReadonlySet<string> => {
  const own = picture.marks.filter((mark) => mark.press === true)
  if (own.length > 0) return new Set(own.map((mark) => mark.id))
  const parts = new Set<string>()
  const ids = new Set<string>()
  for (const mark of picture.marks) {
    const part = partOf(mark)
    if (part === undefined || parts.has(part)) continue
    parts.add(part)
    ids.add(mark.id)
  }
  return ids
}

/** Whether a kind other than pinning takes the mark, such as a drag of the part it draws. */
const isOthers = <S>(model: Model, board: Of<S>, id: string): boolean => {
  const drawing = drawn(model, board)
  return kindsOf(board).some((kind) => kind.name !== "pin" && (kind.pressable?.(drawing, board).has(id) === true || kind.grabbable?.(drawing, board).has(id) === true))
}

/**
 * Pinning: a press on a mark pins it, and what has no tie to it fades, until the reader presses it again, presses
 * Escape or presses the empty ground. The live region says each by the part's name. One mark is pinned at a time,
 * on any type: the marks the type marks pressable, or the first mark of each part where it marks none. Pressing one
 * moves the cursor to it. Enter on a control presses it, and so does Space but on a part a drag moves, where Space
 * picks the part up. A press or Escape ends a walk through the steps, as a pick does.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const pin: Allow<never> = {
  name: "pin",
  pressable: pinnable,
  update: (model, event, board) => {
    if (Option.isSome(model.held)) return undefined
    // A reader's press or Escape ends a walk, as a pick does: the hold is let go, and the pin shows at once.
    const ended = still(stopped(model))
    switch (event._tag) {
      case "Pressed":
        return toggled(ended, board, event.id)
      case "PressedGround":
        return pinning(ended, board, Option.none())
      case "Key":
        if (event.key === "Escape") return pinning(ended, board, Option.none())
        if (Option.isNone(event.id)) return undefined
        if (event.key === "Enter" || (event.key === " " && !isOthers(model, board, event.id.value))) return toggled(ended, board, event.id.value)
        return undefined
      default:
        return undefined
    }
  }
}

/**
 * The board with this mark pinned, or none, as a page's own controls set it, such as a select beside a pie: what has
 * no tie to it fades, as a reader's press fades it, and the page isn't told, since it set it. A reader's press on it
 * then lets it go, and tells the page.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const toPin = (model: Model, pinned: Option.Option<string>): Model => (isSame(pinned, model.pinned) ? model : { ...model, pinned })

/**
 * Whose clock a board plays by: the screen's frames, which a presenter asks for at each `Frame` request and brings
 * back as the `Frame` event, or the page's own, which gives each frame's time itself (`tick`), as a page that plays a
 * change on scroll, a test or a capture does.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Clock = "frames" | "page"

/**
 * The frame of the change playing at a time the page gives, for a board whose clock the page keeps: the `Frame`
 * event for the ticket the board waits on, as the screen's next frame brings it, and what that asks. A reader who
 * asks for less motion is shown its end at once. A board that plays nothing is left as it is.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const tick = (model: Model, now: number, isReduced = false): Next<never> =>
  Option.match(model.play.playing, { onNone: () => same(model), onSome: (playing) => framed(model, playing.ticket, now, isReduced) })

// STEPS

// A reader's form shows the way the step being read is on, so a new step lets go the ways a reader picked before it.
const stepTo = (model: Model, step: Option.Option<number>): Model =>
  ({ ...model, step, ...(Option.isSome(step) && model.ways !== NO_WAYS ? { ways: NO_WAYS } : {}) })

/**
 * The board at this step, or at none, as a page's own controls set it: a new step lets go the ways a reader picked.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const toStep = (model: Model, step: Option.Option<number>): Model => (isSame(step, model.step) ? model : stepTo(model, step))

/**
 * Stepping: a step picked lights its parts, and the steps before it less, and fades the rest. A reader's pick ends
 * a walk: the board shows the pick at once, and the hold under way is let go, so the page isn't told to walk on.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const steps: Allow<never> = {
  name: "steps",
  update: (model, event) => {
    if (event._tag !== "PickedStep") return undefined
    const ended = still(stopped(model))
    return isSame(event.step, model.step) ? same(ended) : [stepTo(ended, event.step), [{ _tag: "ChangedStep", step: event.step }]]
  }
}

/**
 * The board at the step after the one it reads, or at the first when it reads none or the last, and the change to
 * it played, held for `hold` unless it's the last step, after which the page is told (`HeldOver`) and walks on. A
 * board whose type has no steps is left as it was.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const next = <S>(model: Model, board: Of<S>, options: Readonly<{ hold: number; transition?: Motion.Transition | undefined }>): Next<never> => {
  const count = board.type.steps?.(board.state).length ?? 0
  if (count === 0) return same(model)
  const step = Option.match(model.step, { onNone: () => 0, onSome: (at) => (at + 1 < count ? at + 1 : 0) })
  const from = lit(model, board)
  const moved = toStep(model, Option.some(step))
  return play(moved, from, lit(moved, board), { transition: options.transition, hold: step + 1 < count ? options.hold : undefined })
}

// ZOOM

/** How far a reader zooms the picture, out and in, and how far each key zooms or pans it. */
const LEAST_SCALE = 0.5

const MOST_SCALE = 4

const KEY_ZOOM = 1.25

const KEY_PAN = 40

/**
 * The zoom with its scale held between the least and the most, and the picture kept a quarter in its room: what
 * every way of zooming and panning gives the board.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const bounded = (zoom: Zoom, width: number, height: number): Zoom => {
  const scale = Math.min(MOST_SCALE, Math.max(LEAST_SCALE, zoom.scale))
  const clamp = (value: number, size: number): number => Math.min(size * 0.75, Math.max(size / 4 - size * scale, value))
  return { scale: Math.round(scale * 1000) / 1000, x: Math.round(clamp(zoom.x, width)), y: Math.round(clamp(zoom.y, height)) }
}

/**
 * The zoom that scales by `by` about a point in the picture's room, so the point stays under the pointer.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const zoomedAbout = (zoom: Zoom, by: number, at: Point): Zoom => {
  const scale = Math.min(MOST_SCALE, Math.max(LEAST_SCALE, zoom.scale * by))
  const kept = scale / zoom.scale
  return { scale, x: at.x - (at.x - zoom.x) * kept, y: at.y - (at.y - zoom.y) * kept }
}

/**
 * The zoom that shows a view of the board's drawing, such as `View.around(picture, ["node:queue"])`, in a room of the
 * drawing's size: at the scale that fits it, held between half and four times, its middle at the room's middle.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const zoomTo: {
  (room: View.Room): (view: View.View) => Zoom
  (view: View.View, room: View.Room): Zoom
} = /* @__PURE__ */ Function.dual(2, (view: View.View, room: View.Room): Zoom =>
  bounded(View.zoom(view, room, Math.min(MOST_SCALE, Math.max(LEAST_SCALE, View.fit(view, room)))), room.width, room.height))

const zoomed = <S>(model: Model, board: Of<S>, zoom: Zoom): Next<never> => {
  const picture = drawn(model, board)
  const next = bounded(zoom, picture.width, picture.height)
  return next.scale === model.zoom.scale && next.x === model.zoom.x && next.y === model.zoom.y ? same(model) : same({ ...model, zoom: next })
}

const PANS: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [KEY_PAN, 0], ArrowRight: [-KEY_PAN, 0], ArrowUp: [0, KEY_PAN], ArrowDown: [0, -KEY_PAN] }

/**
 * Zooming and panning the picture: a wheel with Control or Command held about the pointer, + and - about the
 * middle, 0 back to its own size, a drag of the empty ground, and Shift with an arrow key, each held so the picture
 * stays a quarter in its room. A key on a part a drag holds is the drag's.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const zoom: Allow<never> = {
  name: "zoom",
  update: (model, event, board) => {
    switch (event._tag) {
      case "Wheeled":
        return zoomed(model, board, zoomedAbout(model.zoom, event.by, event.at))
      case "Panned":
        return zoomed(model, board, { ...model.zoom, x: model.zoom.x + event.x, y: model.zoom.y + event.y })
      case "Key": {
        if (Option.isSome(model.held)) return undefined
        const picture = drawn(model, board)
        const middle = { x: picture.width / 2, y: picture.height / 2 }
        const pan = event.shift ? PANS[event.key] : undefined
        if (event.key === "+" || event.key === "=") return zoomed(model, board, zoomedAbout(model.zoom, KEY_ZOOM, middle))
        if (event.key === "-") return zoomed(model, board, zoomedAbout(model.zoom, 1 / KEY_ZOOM, middle))
        if (event.key === "0") return zoomed(model, board, UNZOOMED)
        return pan === undefined ? undefined : zoomed(model, board, { ...model.zoom, x: model.zoom.x + pan[0], y: model.zoom.y + pan[1] })
      }
      default:
        return undefined
    }
  }
}

/**
 * Whether a board is zoomed or panned from the picture's own size and place.
 *
 * @stability stable
 * @category predicates
 * @since 0.1.0
 */
export const isZoomed = (model: Model): boolean => model.zoom.scale !== 1 || model.zoom.x !== 0 || model.zoom.y !== 0

/**
 * A board with its motion stopped where it was going and nothing held, as a page that sets its state outright leaves it.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const settled = (model: Model): Model => (Option.isNone(model.play.playing) && Option.isNone(model.held) ? model : { ...still(model), held: Option.none() })

// ELEMENTS

/**
 * The keys held with a key pressed: a presenter leaves a key pressed with Alt, Control or Command to the browser.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Modifiers = Readonly<{ altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }>

/**
 * What an element sends the board, each handler named by the core event it sends: `Pressed` and `PressedGround` at
 * a click, `Key` at a key pressed on it, and `Hovered` as a pointer comes over it and as it leaves, by the pointer's
 * kind. `Key` and `Hovered` give nothing where the board takes nothing: a key the browser keeps, a touch, and a mouse
 * already over the part. A presenter sends what each gives, and keeps the browser from its own use of a key it sends.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type On = Readonly<{
  Pressed?: Extract<Event, Readonly<{ _tag: "Pressed" }>> | undefined
  PressedGround?: Extract<Event, Readonly<{ _tag: "PressedGround" }>> | undefined
  Key?: ((key: string, modifiers: Modifiers) => Event | undefined) | undefined
  Hovered?: ((pointer: string, isOver: boolean) => Event | undefined) | undefined
}>

/**
 * One of the board's elements as a page's DOM holds it, with no framework: its tag, its attributes as HTML and SVG
 * write them, its style by each property's name as CSS reads it, the markup a host's resolver gave as its inner HTML,
 * the key a presenter keeps it by from one drawing to the next, what it sends the board, and its children. Each
 * presenter writes it as its framework's element, as it writes a mark's tree (`Paint.html`), and adds nothing. `C`
 * is what the page draws itself, its own card, which the board puts where it goes as `Own`.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Element<C = never> = Readonly<{
  tag: string
  attrs: Readonly<Record<string, string>>
  style?: Readonly<Record<string, string>> | undefined
  html?: string | undefined
  key?: string | undefined
  on?: On | undefined
  children: ReadonlyArray<Child<C>>
}>

/**
 * What the page drew, which a presenter puts where the board puts it, as it is.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Own<C> = Readonly<{ tag: "#own"; own: C }>

/**
 * An element's child: an element, words, or what the page drew.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Child<C = never> = Element<C> | Own<C> | string

/**
 * Whether a child is what the page drew.
 *
 * @stability stable
 * @category guards
 * @since 0.1.0
 */
export const isOwn = <C>(child: Child<C>): child is Own<C> => typeof child !== "string" && child.tag === "#own"

/**
 * What a page adds to its board's elements: its own card for a card mark, or undefined to draw the mark, and its figure's class.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type ElementOptions<S, C> = Readonly<{
  card?: { card(mark: MarkType, state: S, look: MarkLook): C | undefined }["card"] | undefined
  className?: string | undefined
}>

const el = <C>(tag: string, children: ReadonlyArray<Child<C>>, attrs: Readonly<Record<string, string>> = {}): Element<C> => ({ tag, attrs, children })

/** A class name for each word given, joined, the rest left out. */
const classed = (...names: ReadonlyArray<string | false | undefined>): string => names.filter((name) => typeof name === "string" && name !== "").join(" ")

/** The empty ground under the marks: a press on it lets the pin go. */
const GROUND: Element = { tag: "div", attrs: { class: "ed-ground" }, style: { position: "absolute", inset: "0" }, on: { PressedGround: { _tag: "PressedGround" } }, children: [] }

/** The classes a mark's look gives it: the tint of the part pinned and of the part under a mouse, held, and its tie to the pin. */
const lookClasses = (look: MarkLook): ReadonlyArray<string | false> => [
  look.tint.pinned && "ed-pinned",
  look.tint.hovered && "ed-hover",
  look.isHeld && "ed-held",
  look.focus !== "none" && `ed-${look.focus}`
]

/** A part a drag takes: its grip, and a finger's drag that is the drag's and not the page's scroll. */
const grip = (look: MarkLook): Readonly<Record<string, string>> => (look.isGrabbable ? { cursor: look.isHeld ? "grabbing" : "grab", "touch-action": "none" } : {})

/** A press on a mark. */
const pressOn = (id: string): On["Pressed"] => ({ _tag: "Pressed", id })

/**
 * What a control sends for a key pressed on it, by the key and whether Shift is held: the board's `Key` where the
 * board takes it (`keysOf`), and a plane's press for Enter and Space (`planeElements`). Nothing leaves the key to the
 * browser.
 */
type Keys = (key: string, shift: boolean) => Event | undefined

/** A key on the board's control for a mark, which the board's update reads: nothing where the board takes nothing from it. */
const keysOf = <S>(model: Model, board: Of<S>, id: string): Keys => (key, shift) => {
  const event: Event = { _tag: "Key", key, id: Option.some(id), shift }
  return takes(model, event, board) ? event : undefined
}

/**
 * What makes a mark a control: its Tab stop, its name, and the keys and press that reach the core. A key with Alt,
 * Control or Command, and a key `keys` gives nothing for, are the browser's. A part a drag takes is pressed by the
 * drag: a release where it was pressed is the press.
 */
const controlOf = (mark: MarkType, look: MarkLook, name: string, keys: Keys): Pick<Element, "attrs" | "on"> => ({
  attrs: {
    tabindex: look.isCursor ? "0" : "-1",
    "aria-pressed": look.isPinned || look.isHeld || mark.pressed === true ? "true" : "false",
    "aria-label": name,
    ...(look.isGrabbable ? { "aria-roledescription": "draggable" } : {})
  },
  on: {
    Pressed: look.isGrabbable ? undefined : pressOn(mark.id),
    Key: (key, modifiers) => (modifiers.altKey || modifiers.ctrlKey || modifiers.metaKey ? undefined : keys(key, modifiers.shiftKey))
  }
})

/** What the pointer reaches on a control's whole mark, a card's with what the page put in it: a drag's grip, and a mouse over it. */
const reachOf = (mark: MarkType, look: MarkLook): Pick<Element, "attrs" | "on"> => ({
  attrs: look.isGrabbable ? { "data-drag": "" } : {},
  on: { Hovered: (pointer, isOver) => (pointer !== "mouse" || (isOver && look.isHovered) ? undefined : { _tag: "Hovered", id: isOver ? Option.some(mark.id) : Option.none() }) }
})

/**
 * A far part's own opacity, where it isn't whole, as `--ed-opacity`: board.css's `.ed-far.ed-hover` shows the part
 * through the pin's fade at it under a mouse. A mark's is its own times its style's, as its group's `opacity` says it.
 */
const unfadedOf = (mark: MarkType, look: MarkLook): Readonly<Record<string, string>> => {
  const shows = look.focus === "far" ? Paint.shows(mark, look.unfaded) : undefined
  return shows === undefined || shows === "1" ? {} : { "--ed-opacity": shows }
}

/** A card's opacity as its box's style says it, to a thousandth. */
const cardOpacity = (value: number): string => String(Mark.r(value * 100) / 100)

/** A far card's own opacity, where it isn't whole, as `--ed-opacity`, written as its box's opacity is. */
const unfadedCardOf = (look: MarkLook): Readonly<Record<string, string>> =>
  look.focus === "far" && look.unfaded !== 1 ? { "--ed-opacity": cardOpacity(look.unfaded) } : {}

/** A mark's group with what its look writes in its style: a far part's own opacity. */
const unfadedGroup = (group: Element, mark: MarkType, look: MarkLook): Element => {
  const unfaded = unfadedOf(mark, look)
  return Object.keys(unfaded).length === 0 ? group : { ...group, style: { ...group.style, ...unfaded } }
}

/** What a reader's board adds to a part a reader presses or takes, over what the part draws: a mark's group or a card's box. */
type Control<C> = (drawn: Element<C>) => Element<C>

/**
 * A mark of the plane as Paint draws it, its look's classes and a far part's own opacity on its group, the group
 * inside its link where it has one, and its key on the outer element: the one rule for a mark, on a reader's board
 * and a still. A reader's board gives a control, which goes over the group.
 */
const markOf = (mark: MarkType, look: MarkLook, control?: Control<never>): Element => {
  const tree = Paint.html(Paint.mark(mark))
  const decorated = (given: Element): Element => {
    const group = unfadedGroup(given, mark, look)
    const drawn = { ...group, attrs: { ...group.attrs, class: classed(group.attrs["class"], ...lookClasses(look)) } }
    return control === undefined ? drawn : control(drawn)
  }
  const inner = tree.children[0]
  if (tree.tag === "a" && inner !== undefined && typeof inner !== "string") return { ...tree, key: mark.id, children: [decorated(inner)] }
  return { ...decorated(tree), key: mark.id }
}

/**
 * A control's group as a button: its keys and press, a mouse over it where the page hears one, a press anywhere in
 * its box though nothing is painted there, and over a line an outline 24 pixels across to press it by. A mark a
 * reader can't press or take stays as it's drawn.
 */
const buttonOf = (mark: MarkType, look: MarkLook, name: string, keys: Keys, hearsMouse: boolean): Control<never> => (group) => {
  if (!look.isPressable && !look.isGrabbable) return group
  const target = PictureOps.target(mark)
  const control = controlOf(mark, look, name, keys)
  const reach = reachOf(mark, look)
  // The outline paints nothing, whatever stroke the mark's style gives what's in its group.
  const hit: ReadonlyArray<Element> = target === mark || target.shape.type !== "path"
    ? []
    : [{ tag: "path", attrs: { class: "ed-hit", d: Mark.Path.d(target.shape.segments), fill: "none", stroke: "none", "pointer-events": "fill" }, children: [] }]
  return {
    ...group,
    attrs: { ...group.attrs, role: "button", ...control.attrs, ...reach.attrs },
    // A control's style is the style its mark gives its group, as a still draws it, with the control's own over it
    // where the two set the same property. A part drawn in SVG is inline unless it says otherwise, and a browser
    // takes touch-action from a block alone: left inline, a finger's drag scrolls the page and the browser takes
    // the pointer away.
    style: { ...group.style, "pointer-events": target.shape.type === "path" ? "auto" : "all", cursor: "pointer", ...grip(look), ...(look.isGrabbable ? { display: "block" } : {}) },
    on: { ...control.on, ...(hearsMouse ? reach.on : {}) },
    children: [...group.children, ...hit]
  }
}

/** A card drawn in its outline: the outline from the picture's marks in the card's box, and the page's card in the room its words take. */
const shapedOf = <C>(shaped: Shaped, box: Mark.Box, content: C): ReadonlyArray<Element<C>> => [
  {
    tag: "svg",
    attrs: { class: "ed-outline", "aria-hidden": "true", viewBox: `${box.x} ${box.y} ${box.width} ${box.height}`, preserveAspectRatio: "none" },
    children: shaped.marks.map((mark) => ({ ...Paint.html(Paint.mark(mark)), key: mark.id }))
  },
  ...(shaped.words === undefined
    ? []
    : [{
      tag: "div",
      attrs: { class: "ed-words" },
      style: {
        left: `${Mark.r(shaped.words.x - box.x)}px`,
        top: `${Mark.r(shaped.words.y - box.y)}px`,
        width: `${Mark.r(shaped.words.width)}px`,
        height: `${Mark.r(shaped.words.height)}px`
      },
      children: [{ tag: "#own", own: content }]
    } satisfies Element<C>])
]

/**
 * The page's card in a card mark's box, at the mark's opacity, in its outline where it's shaped: the one rule for a
 * card, on a reader's board and a still. The box takes its part's kind's class, as the mark's group does, so a page's
 * rule for the kind reaches the card. A reader's board gives a control, which goes over the box.
 */
const cardOf = <C>(mark: MarkType, look: MarkLook, content: C, outline: Shaped | undefined, control?: Control<C>): Element<C> => {
  const box = Mark.placed(Mark.bounds(mark))
  const card: Element<C> = {
    tag: "div",
    key: mark.id,
    attrs: { class: classed("ed-card", `ed-${mark.role.replace(/[^A-Za-z0-9_-]/g, "-")}`, Paint.kindClass(mark.kind), ...lookClasses(look), outline !== undefined && "ed-shaped"), "data-mark": mark.id },
    style: {
      position: "absolute",
      left: `${box.x}px`,
      top: `${box.y}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
      display: "grid",
      isolation: "isolate",
      ...(mark.opacity === undefined ? {} : { opacity: cardOpacity(mark.opacity) }),
      ...unfadedCardOf(look)
    },
    children: outline === undefined ? [{ tag: "#own", own: content } satisfies Own<C>] : shapedOf(outline, box, content)
  }
  return control === undefined ? card : control(card)
}

/**
 * A control's card: a button of its own beside what the page drew, so what a reader can press in the card is no
 * button's child, a drag's grip, and a mouse over it. A card a reader can't press or take stays as it's drawn.
 */
const pressOf = <S, C>(model: Model, board: Of<S>, mark: MarkType, look: MarkLook, name: string): Control<C> => (card) => {
  if (!look.isPressable && !look.isGrabbable) return card
  const control = controlOf(mark, look, name, keysOf(model, board, mark.id))
  const reach = reachOf(mark, look)
  return {
    ...card,
    attrs: { ...card.attrs, ...reach.attrs },
    style: { ...card.style, ...grip(look) },
    on: reach.on,
    children: [{ tag: "button", attrs: { type: "button", class: "ed-press", "data-mark": mark.id, ...control.attrs }, on: control.on, children: [] }, ...card.children]
  }
}

/** A layer of the plane's marks: an SVG over the whole plane that takes no pointer itself, so only its controls do. */
const layerOf = <C>(children: ReadonlyArray<Element<C>>, className: string, width: number, height: number): Element<C> => ({
  tag: "svg",
  attrs: { class: className, width: String(width), height: String(height), viewBox: `0 0 ${width} ${height}` },
  style: { position: "absolute", left: "0", top: "0", overflow: "visible", "pointer-events": "none" },
  children
})

/**
 * How a plane draws each mark and the page's card in a card mark's box, by the one rule for each (`markOf`,
 * `cardOf`): a reader's board with a control over each part a press or a pointer reaches (`controlled`), and a
 * still with none (`stillElements`).
 */
type Drawing<C> = Readonly<{
  mark: (mark: MarkType, look: MarkLook) => Element<C>
  card: (mark: MarkType, look: MarkLook, content: C, outline: Shaped | undefined) => Element<C>
}>

/** A reader's board's drawing: each mark and card as `markOf` and `cardOf` draw them, a control over each a reader presses or takes, named for its part. */
const controlled = <S, C>(model: Model, board: Of<S>): Drawing<C> => {
  const named = names(drawn(model, board))
  return {
    mark: (mark, look) => markOf(mark, look, buttonOf(mark, look, named.get(mark.id) ?? mark.id, keysOf(model, board, mark.id), true)),
    card: (mark, look, content, outline) => cardOf(mark, look, content, outline, pressOf(model, board, mark, look, named.get(mark.id) ?? mark.id))
  }
}

/** What a reader's board draws on its plane besides the marks: the empty ground under them, and the zoom it holds. */
type Reach = Readonly<{ ground: boolean; zoom: boolean }>

/**
 * The plane: the marks of what the board shows now in paint order, the page's card in each card mark's box, the marks
 * before the first card under the cards and the rest over them, at the zoom the board holds.
 */
const planeOf = <S, C>(model: Model, board: Of<S>, shows: Seen, card: ElementOptions<S, C>["card"], draw: Drawing<C>, reach: Reach): Element<C> => {
  const { picture, cards } = shows
  const isHeld = Option.isSome(model.held)
  // The page's card for each card mark it draws; the marks of a card it draws are its card's to draw.
  const own = new Map<string, C>()
  if (card !== undefined) {
    for (const mark of picture.marks) {
      if (mark.card !== true || cards.parts.has(mark.id)) continue
      const content = card(mark, board.state, shows.look(mark))
      if (content !== undefined) own.set(mark.id, content)
    }
  }
  const under: Array<Element<C>> = []
  const over: Array<Element<C>> = []
  const drawnCards: Array<Element<C>> = []
  for (const mark of picture.marks) {
    const whole = cards.parts.get(mark.id)
    if (whole !== undefined && own.has(whole)) continue
    const look = shows.look(mark)
    const content = own.get(mark.id)
    if (content !== undefined) drawnCards.push(draw.card(mark, look, content, cards.shaped.get(mark.id)))
    else (drawnCards.length === 0 ? under : over).push(draw.mark(mark, look))
  }
  const width = Mark.r(picture.width)
  const height = Mark.r(picture.height)
  const layer = (children: ReadonlyArray<Element<C>>, className: string): Element<C> => layerOf(children, className, width, height)
  const at = model.zoom
  return {
    tag: "div",
    attrs: { class: classed("ed-plane", isHeld && "ed-dragging"), ...(reach.zoom ? { "data-zoom": `${at.scale} ${at.x} ${at.y}` } : {}) },
    style: {
      position: "relative",
      width: `${width}px`,
      height: `${height}px`,
      "margin-inline": "auto",
      ...(isZoomed(model) ? { transform: `translate(${at.x}px, ${at.y}px) scale(${at.scale})`, "transform-origin": "0 0" } : {}),
      ...(isHeld ? { "user-select": "none", "-webkit-user-select": "none" } : {})
    },
    children: [...(reach.ground ? [GROUND] : []), layer(under, "ed-marks"), ...drawnCards, ...(over.length === 0 ? [] : [layer(over, "ed-marks ed-over")])]
  }
}

/**
 * What a page that keeps a figure's pin and its mouse itself, as the casebook does, says of the figure's plane: the
 * picture, the part pinned and the part a mouse is over, by their marks' ids, whether a press on each mark the picture
 * marks pressable reaches the page, and whether the page hears a mouse come over a part and leave it.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type PlaneLook = Readonly<{
  picture: Picture
  pressed?: string | undefined
  hover?: string | undefined
  presses?: ((mark: MarkType) => boolean) | undefined
  hearsMouse?: boolean | undefined
}>

/**
 * A picture's marks on a plane whose page keeps the pin, in paint order and lit by the one look, as the board's plane
 * draws them with no ground and no cards: `Plane` in effect-diagram/ui. A mark a press reaches is a control as the
 * board's are (`buttonOf`). Each control is a Tab stop of its own, since the page holds no cursor to move between
 * them, and Enter and Space press it. What each sends is the core's `Pressed` and `Hovered`, which the page's
 * presenter sends as the page's own Messages.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const planeElements = (look: PlaneLook): Element => {
  const { picture, pressed, hover } = look
  const focus = Ties.focusOf(picture.marks, picture.marks.find((mark) => mark.id === pressed))
  const tint = Ties.tints(picture.marks, { pin: pressed, hover })
  const named = names(picture)
  const own = new Map(picture.marks.map((mark) => [mark.id, mark.opacity ?? 1]))
  const marks = Paint.lit(picture, { pin: pressed }).marks.map((mark) => {
    const isPressable = mark.press === true && look.presses?.(mark) === true
    const shown: MarkLook = {
      isPinned: pressed === mark.id,
      isHovered: hover === mark.id,
      tint: tint(mark),
      isHeld: false,
      isPressable,
      isGrabbable: false,
      isCursor: true,
      isNarrow: false,
      isShaped: false,
      focus: focus(mark),
      step: "none",
      unfaded: own.get(mark.id) ?? 1
    }
    const keys: Keys = (key) => (key === "Enter" || key === " " ? pressOn(mark.id) : undefined)
    return markOf(mark, shown, buttonOf(mark, shown, named.get(mark.id) ?? mark.id, keys, look.hearsMouse === true))
  })
  const width = Mark.r(picture.width)
  const height = Mark.r(picture.height)
  return {
    tag: "div",
    attrs: { class: "ed-plane" },
    style: { position: "relative", width: `${width}px`, height: `${height}px`, "margin-inline": "auto" },
    children: [layerOf(marks, "ed-marks", width, height)]
  }
}

/** A card's look in its copy out of sight: nothing lit, held or under the keys. */
const unlit = (look: MarkLook): MarkLook => ({ ...look, isPinned: false, isHovered: false, tint: { pinned: false, hovered: false }, isHeld: false, isCursor: false, focus: "none", step: "none" })

/**
 * A copy of each of the page's cards, out of sight, at the width its words take on the plane: the box's, or the room
 * inside a shape. A presenter measures their heights, and the type draws each box at least that tall. A copy is drawn
 * with nothing lit, so a press, a hover or a step measures nothing new, and takes its card's kind's class, so a page's
 * rule for the kind styles the copy as it styles the card.
 */
const measureOf = <S, C>(model: Model, board: Of<S>, card: NonNullable<ElementOptions<S, C>["card"]>, shows: Seen): ReadonlyArray<Element<C>> => {
  const picture = drawn(model, board)
  const cards = cardsOf(picture)
  const copies: Array<Element<C>> = []
  for (const mark of picture.marks) {
    if (mark.card !== true || cards.parts.has(mark.id)) continue
    const content = card(mark, board.state, unlit(shows.look(mark)))
    if (content === undefined) continue
    const words = cards.shaped.get(mark.id)?.words
    const width = words === undefined ? Mark.placed(Mark.bounds(mark)).width : Mark.r(words.width)
    const kind = Paint.kindClass(mark.kind)
    copies.push({ tag: "div", key: mark.id, attrs: { ...(kind === undefined ? {} : { class: kind }), "data-measure": mark.id }, style: { display: "grid", width: `${width}px` }, children: [{ tag: "#own", own: content }] })
  }
  return copies.length === 0 ? [] : [{
    tag: "div",
    attrs: { class: "ed-measure", "aria-hidden": "true", inert: "" },
    style: { position: "absolute", left: "0", top: "0", width: "0", height: "0", overflow: "hidden", visibility: "hidden", "pointer-events": "none", contain: "strict" },
    children: copies
  }]
}

/** A block's words, what its Markdown marks strong in `strong`. */
const runsOf = (runs: ReadonlyArray<Description.Run>): ReadonlyArray<Child> => runs.map((run) => (run.strong ? el("strong", [run.text]) : run.text))

/**
 * A list's items, each with the list of its own items in it: numbered where its first item is, from that item's
 * number, as a flowchart's steps are.
 */
const itemsOf = (items: ReadonlyArray<Description.Item>): Element => {
  const start = items[0]?.number
  const children = items.map((item) => el("li", [...runsOf(item.runs), ...(item.items.length === 0 ? [] : [itemsOf(item.items)])]))
  return start === undefined ? el("ul", children) : el("ol", children, start === 1 ? {} : { start: `${start}` })
}

/**
 * A still's words for a screen reader, as elements of their own: the blocks the core reads from its type's Markdown
 * (`Description.blocks`), so a reader hears no `#` or pipe. A heading starts at `h3`, under a page's `h1` and the `h2`
 * of the section a figure sits in, and goes a level down for each `#` more, to `h6`.
 *
 * NOTE: the other way was for the page to say the level its figure's headings start at, as a figure under an `h3` or
 * straight under the `h1` would want. To take it, give `ElementOptions` a `heading` and start the list below at it.
 */
const describedOf = (blocks: ReadonlyArray<Description.Block>): ReadonlyArray<Element> =>
  blocks.map((block) => {
    switch (block._tag) {
      case "Heading":
        return el(["h3", "h4", "h5"][block.level - 1] ?? "h6", runsOf(block.runs))
      case "Paragraph":
        return el("p", runsOf(block.runs))
      case "List":
        return itemsOf(block.items)
      case "Table":
        return el("table", [
          el("thead", [el("tr", block.head.map((cell) => el("th", runsOf(cell))))]),
          el("tbody", block.rows.map((row) => el("tr", row.map((cell) => el("td", runsOf(cell))))))
        ])
    }
  })

/**
 * A still's words for a screen reader, its picture's description as elements: its drawing's own or its type's, and
 * none where a page's drawing gives none.
 */
const saidOf = (picture: Picture): ReadonlyArray<Element> =>
  picture.description === undefined ? [] : [el("div", describedOf(Description.blocks(picture.description)), { class: "ed-said" })]

/**
 * The figure a board's elements are: named by its title, what comes before its plane, the plane in a box that
 * scrolls across, and what follows it.
 */
const figureOf = <C>(model: Model, title: string | undefined, className: string | undefined, plane: Element<C>, before: ReadonlyArray<Element<C>>, after: ReadonlyArray<Element<C>>): Element<C> => ({
  tag: "figure",
  attrs: { id: model.id, class: classed("ed-board", "ed-figure", Option.isSome(model.play.playing) && "ed-playing", className), ...(title === undefined ? {} : { "aria-label": title }) },
  style: { position: "relative", contain: "inline-size" },
  children: [...before, { tag: "div", attrs: { class: "ed-wide" }, style: { position: "relative", "overflow-x": "auto" }, children: [plane] }, ...after]
})

/**
 * The board's elements as a page draws them, which every presenter writes as its framework's: a figure named by its
 * title, the empty ground under it, the plane in a box that scrolls across, the page's cards measured out of sight
 * once the board knows its room, and its live region. Each mark a reader can press or take is a control, and each
 * handler sends the core event it's named by. A still board, one its page allows nothing, has no control, no ground
 * and nothing that moves, and its region holds its type's words for a screen reader, as `stillElements` draws it.
 *
 *   const figure = Board.elements(model, { type: Pie.type, state: pie, allow: [Board.pin] })
 *   figure.children            the ground, the plane's box and the live region
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const elements = <S, C = never>(model: Model, board: Of<S>, options: ElementOptions<S, C> = {}): Element<C> => {
  const allow = kindsOf(board)
  const isStill = allow.length === 0
  const { card } = options
  const picture = drawn(model, board)
  const shows = seen(model, board)
  const plane = planeOf(model, board, shows, card, controlled<S, C>(model, board), { ground: !isStill, zoom: allow.includes(zoom) })
  // What a still picture says to a screen reader, and what a board's live region says of a press or a drag.
  const said: ReadonlyArray<Element> = isStill ? saidOf(picture) : [el("div", [model.said], { class: "ed-said", "aria-live": "polite" })]
  return figureOf<C>(model, picture.title, options.className, plane, isStill ? [] : [GROUND], [
    // Until the board knows its room, its drawing isn't the one its cards go in.
    ...(card === undefined || Option.isNone(model.width) ? [] : measureOf(model, board, card, shows)),
    ...said
  ])
}

// STILL

/** A still's plane holds nothing a reader reaches: no ground under its marks, and no zoom of a reader's own. */
const STILL_REACH: Reach = { ground: false, zoom: false }

/**
 * A still board's elements: what `elements` gives a board allowed nothing, with none of a reader's board's code, so a
 * page that only shows diagrams loads no control, no live region and nothing that moves (`effect-diagram/ui`'s
 * `Still`). It draws what the board draws for its room and the sizes its cards were measured at, lit with a pin or a
 * step a page set it at, the page's cards in their boxes, and its type's words for a screen reader. What a board
 * allows is left out, since a still allows nothing, and a change a page plays on it shows where it ends.
 *
 *   const figure = Board.stillElements(model, { type: Pie.type, state: pie })
 *   figure.children            the plane's box, the cards measured out of sight, and the type's words
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const stillElements = <S, C = never>(model: Model, board: Of<S>, options: ElementOptions<S, C> = {}): Element<C> => {
  const still: Of<S> = { type: board.type, state: board.state }
  const { card } = options
  const shows = seenOf(model, still, lit(model, still))
  // Each mark and card by the one rule a reader's board draws it by, with no control over any.
  const drawing: Drawing<C> = { mark: markOf, card: cardOf }
  const picture = drawn(model, still)
  return figureOf<C>(model, picture.title, options.className, planeOf(model, still, shows, card, drawing, STILL_REACH), [], [
    ...(card === undefined || Option.isNone(model.width) ? [] : measureOf(model, still, card, shows)),
    ...saidOf(picture)
  ])
}
