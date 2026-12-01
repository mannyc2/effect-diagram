/**
 * The Schemas of a board's Model and its Events, for what writes a board down and reads it back: a page's own
 * Model, a test, a video's script. Running a board needs none of them, so they live apart from `Board.ts`, as
 * `MarkSchema.ts` lives apart from `Mark.ts`, and `Board` gives each of them under the same name. Bun keeps a
 * Schema made of `Schema.String` and its like even where it's marked pure, since reading a property of another
 * module might do something, so a module that holds one costs every bundle that imports it. This one is dropped
 * whole from a bundle that reads none of its names, such as the drag's, which runs a board (`effect-diagram/drag`
 * weighed 1,502 bytes less gzipped once they moved here).
 */
import { Schema } from "effect"
import * as MarkSchema from "../model/MarkSchema.ts"
import * as MotionSchema from "../internal/picture/MotionSchema.ts"
import { Sizes } from "./SizeSchema.ts"

export { Size, Sizes } from "./SizeSchema.ts"

/**
 * The way a reader took at each fork of a reader's form: the fork's key to where the way starts (decision 4).
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Ways = /* @__PURE__ */ Schema.Record(Schema.String, Schema.String)
export type Ways = typeof Ways.Type

/**
 * How the picture is zoomed and panned: `scale` times its size, moved `x` and `y` pixels from its place. A reader
 * zooms with a pinch, or a wheel with Control or Command held, and with + and - on the board; drags the empty
 * space to pan, or holds Shift with an arrow key; and 0 puts it back.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Zoom = /* @__PURE__ */ Schema.Struct({ scale: Schema.Finite, x: Schema.Finite, y: Schema.Finite })
export type Zoom = typeof Zoom.Type

/**
 * A change playing: its plan, when its first frame came (none until then), the time now in milliseconds, and which change it is.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Playing = /* @__PURE__ */ Schema.Struct({
  plan: MotionSchema.Plan,
  at: /* @__PURE__ */ Schema.Option(Schema.Finite),
  now: Schema.Finite,
  ticket: Schema.Int
})
export type Playing = typeof Playing.Type

/**
 * The motion playing, if any: a drop's, a step's or the page's. `tickets` counts the changes, so a frame for one
 * that has ended is let go, and `hold` is how long the last change is held once it ends before the page is told.
 * `focus` is the mark the keyboard's focus goes back to once it ends: a part the keys dropped, which the new
 * drawing may have moved in the page.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Play = /* @__PURE__ */ Schema.Struct({
  playing: /* @__PURE__ */ Schema.Option(Playing),
  tickets: Schema.Int,
  hold: /* @__PURE__ */ Schema.Option(Schema.Finite),
  focus: /* @__PURE__ */ Schema.Option(Schema.String)
})
export type Play = typeof Play.Type

const PointSchema = /* @__PURE__ */ Schema.Struct({ x: Schema.Finite, y: Schema.Finite })

const Slot = /* @__PURE__ */ Schema.Record(
  Schema.String,
  /* @__PURE__ */ Schema.Union([Schema.Finite, Schema.Boolean, /* @__PURE__ */ Schema.Array(Schema.Finite)])
)

/**
 * What a drag remembers between its steps, as plain data.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Memory = /* @__PURE__ */ Schema.Record(Schema.String, Slot)
export type Memory = typeof Memory.Type

/**
 * How a part was taken: by a pointer, or picked up from the keyboard.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const By = /* @__PURE__ */ Schema.Literals(["pointer", "keyboard"])
export type By = typeof By.Type

/**
 * A point where a drag started again from a state it reached, a chain, and what it remembered just before.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Chain = /* @__PURE__ */ Schema.Struct({ at: PointSchema, before: Memory })
export type Chain = typeof Chain.Type

/**
 * A drag under way, as plain data: no state of the page's and no function, so a Model holding one can be written
 * down and read back. The drag that made it finds its own values again from the board's state: the spec a press on
 * `grabbed` starts, with what it found there (`began`), started again at each of `chains`, and stepped from
 * `before` at `at` for the state a release drops now. The board itself reads the part held, how it was taken, and
 * the drag's preview, `shown`.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Held = /* @__PURE__ */ Schema.Struct({
  /** The mark held, which a chain or a follow may change from the one pressed. */
  part: Schema.String,
  /** The mark the press took. */
  grabbed: Schema.String,
  /** The point held, as fractions across and down the held mark's own box. */
  anchor: PointSchema,
  /** Where the last step was made: the pointer, or where an arrow key sent it. */
  at: PointSchema,
  /** Where the next arrow key starts from: the pointer, or the grabbed point where the keys hold the part. */
  pointer: PointSchema,
  by: By,
  /** Where the pointer pressed, and whether it has gone further than a click's slop from there. */
  pressedAt: PointSchema,
  isMoved: Schema.Boolean,
  /** What the drag found at its press: each target's point. */
  began: Memory,
  chains: /* @__PURE__ */ Schema.Array(Chain),
  /** What the drag remembered before its last step, and what it remembers now. */
  before: Memory,
  memory: Memory,
  /** The branch the last step took. */
  path: Schema.String,
  /** The last step's preview. */
  shown: MarkSchema.Picture,
  dropTransition: /* @__PURE__ */ Schema.optional(/* @__PURE__ */ Schema.Union([MotionSchema.Transition, /* @__PURE__ */ Schema.Literal(false)]))
})
export type Held = typeof Held.Type

/**
 * A board's state. `pinned` is the mark a reader pressed, by its id: a node, a line, a slice, or a legend's entry
 * for a kind, which lights the kind. `hover` is the mark under a mouse or the keyboard's focus, `cursor` the mark
 * the arrow keys move from, `step` the step being read, and `ways` the way taken at each fork of a reader's form.
 * `width` is the room the board has across and `sizes` each card's measured size, None and empty until the board
 * is on a page and has measured them. `held` is a drag under way, `play` the motion playing, and `said` what the
 * board's live region last said. `id` names the board's element, so give each board on a page its own.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ Schema.Struct({
  id: Schema.String,
  pinned: /* @__PURE__ */ Schema.Option(Schema.String),
  hover: /* @__PURE__ */ Schema.Option(Schema.String),
  cursor: /* @__PURE__ */ Schema.Option(Schema.String),
  step: /* @__PURE__ */ Schema.Option(Schema.Int),
  ways: Ways,
  zoom: Zoom,
  width: /* @__PURE__ */ Schema.Option(Schema.Finite),
  sizes: Sizes,
  held: /* @__PURE__ */ Schema.Option(Held),
  play: Play,
  said: Schema.String
})
export type Model = typeof Model.Type

/**
 * Boards by id, for a page that doesn't know its diagrams ahead of time, such as ones written in Markdown. The
 * page keeps one in its Model, starting empty.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Boards = /* @__PURE__ */ Schema.Record(Schema.String, Model)
export type Boards = typeof Boards.Type

/**
 * What a reader's hand, the page and the clock tell a board. A press on a mark (a click, a tap, or Enter on its
 * control), a press on the empty ground, the mark under a mouse, the mark the keyboard's focus is on, a key, with
 * the mark that has the focus; a step picked, a way picked at a fork; a size and each card's size; a zoom by a
 * wheel about a point, and a pan; a frame's time and a wait's end; and a pointer that takes a part, moves, lets go
 * or is taken away. A point is in the picture's own pixels.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Event = /* @__PURE__ */ Schema.TaggedUnion({
  Pressed: { id: Schema.String },
  PressedGround: {},
  Hovered: { id: /* @__PURE__ */ Schema.Option(Schema.String) },
  Focused: { id: Schema.String },
  Blurred: { id: Schema.String },
  Key: { key: Schema.String, id: /* @__PURE__ */ Schema.Option(Schema.String), shift: Schema.Boolean },
  PickedStep: { step: /* @__PURE__ */ Schema.Option(Schema.Int) },
  PickedWay: { fork: Schema.String, to: Schema.String },
  Measured: { width: Schema.Finite, sizes: Sizes },
  Wheeled: { by: Schema.Finite, at: PointSchema },
  Panned: { x: Schema.Finite, y: Schema.Finite },
  Frame: { ticket: Schema.Int, now: Schema.Finite, isReduced: Schema.Boolean },
  HoldEnded: { ticket: Schema.Int },
  Grabbed: { id: Schema.String, at: PointSchema },
  Moved: { at: PointSchema },
  Released: { at: PointSchema },
  Cancelled: {}
})
export type Event = typeof Event.Type
