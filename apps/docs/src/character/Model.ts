/**
 * The character component's model and messages, and what lives beside the model: the page's cast, the page as last
 * read and the reading the character's line plays on, the touches of what plays and the reader's copy of the page.
 * The view (`View.ts`), its commands (`Commands.ts`) and its mounts (`Mounts.ts`) read and write them. And the
 * character's modes (r10 §4), which the reader and the moments of what plays move it through.
 */
import type * as Stage from "effect-diagram/Stage"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import type * as SubscriptionRef from "effect/SubscriptionRef"
import { UiSchema } from "effect/ui"
import type * as PageDoc from "../Page.ts"
import type * as Offers from "./Offers.ts"
import type { Cast } from "./pages.ts"
import type { Page } from "./Stage.ts"
import type { Touch } from "./Tour.ts"

export type Setting = "auto" | "full" | "reduced" | "off"

/** What the reader asked for, else what the system asks for. */
export const effective = (setting: Setting, os: boolean): "full" | "reduced" | "off" =>
  setting === "auto" ? (os ? "reduced" : "full") : setting

/** What lives beside the Model. */
export interface Runtime {
  readonly cast: Cast
  readonly doc: Document
  readonly win: Window
  /** The page as last read: on load, resize, scroll end and change, never in a frame. */
  page: Page | undefined
  /** The reading the character's line plays on: a run's page when it starts, and the page an edit leaves. */
  readonly stage: SubscriptionRef.SubscriptionRef<Stage.Snapshot>
  /** Whether what plays is in reduced motion. */
  reduced: boolean
  /** The touches of what plays, in order, and the classes they put on the page, by `anchor␀class`. */
  touched: ReadonlyArray<Touch>
  applied: ReadonlyMap<string, Touch>
  /** Actions fired this run. */
  fired: Set<string>
  /** The reader's copy of the page document, and the blocks as published, for undo. */
  copy: PageDoc.Page | undefined
  original: Map<string, Element> | undefined
  last: { readonly edit: string; readonly before: PageDoc.Page } | undefined
  readonly storage: { readonly local: Storage | undefined; readonly session: Storage | undefined }
}

/** What the page and its edits name: the anchors a read measures, each part's marks and each drawing's order. */
export interface Names {
  readonly anchors: ReadonlyArray<string>
  readonly marks: Readonly<Record<string, ReadonlyArray<string>>>
  readonly order: Readonly<Record<string, ReadonlyArray<string>>>
}

/** The page's names, then each edit's: what an edit adds is read and touched as the page's own once it lands. */
export const namesOf = (cast: Cast): Names => {
  const edits = Record.values(cast.edits)
  return {
    marks: Array.reduce(edits, cast.marks, (all, e) => ({ ...all, ...e.marks })),
    order: Array.reduce(edits, cast.order, (all, e) => ({ ...all, ...e.order })),
    anchors: [...cast.anchors, ...Array.flatMap(edits, (e) => e.anchors)]
  }
}

// THE MODES ----------------------------------------------------------------------------------------------------------

export const Mode = Schema.Literals([
  "off",
  "resting",
  "offering",
  "listening",
  "thinking",
  "performing",
  "speaking",
  "reacting"
])
export type Mode = typeof Mode.Type

export type Signal =
  | { readonly _tag: "TurnedOff" | "TurnedOn" | "Offered" | "Dismissed" | "Typed" | "Sent" | "RunStarted" }
  | { readonly _tag: "StepStarted"; readonly kind: string }
  | { readonly _tag: "Failed" | "Finished" }

/**
 * The state machine of r10 §4's table. `listening` and `thinking` are for live mode (a question sent to a model),
 * which this step does not build: in tour mode the ask box offers the tours that answer it.
 */
export const next = (mode: Mode, s: Signal): Mode => {
  if (s._tag === "TurnedOff") return "off"
  if (mode === "off") return s._tag === "TurnedOn" ? "resting" : "off"
  switch (s._tag) {
    case "TurnedOn":
      return mode
    case "Offered":
      return mode === "resting" ? "offering" : mode
    case "Dismissed":
      return mode === "offering" ? "resting" : mode
    case "Typed":
      return mode === "resting" || mode === "offering" ? "listening" : mode
    case "Sent":
      return mode === "listening" ? "resting" : mode
    case "RunStarted":
      return "thinking"
    case "StepStarted":
      return s.kind === "say" ? "speaking" : s.kind === "react" ? "reacting" : "performing"
    case "Failed":
      return "reacting"
    case "Finished":
      return "resting"
  }
}

// THE MODEL AND MESSAGES ---------------------------------------------------------------------------------------------

const Signal = Schema.Struct({
  _tag: Schema.Literals(["InView", "OutOfView", "Selected", "EmptySearch", "Tick"]),
  block: Schema.optionalKey(Schema.String),
  at: Schema.Finite
})
type PageSignal = typeof Signal.Type

/** A page signal as the offer rules read it. */
export const toSignal = (s: PageSignal): Offers.Signal =>
  s._tag === "InView" || s._tag === "OutOfView" || s._tag === "Selected"
    ? { _tag: s._tag, block: s.block ?? "", at: s.at }
    : { _tag: s._tag, at: s.at }

export const Model = Schema.Struct({
  setting: Schema.Literals(["auto", "full", "reduced", "off"]),
  os: Schema.Boolean,
  open: Schema.Boolean,
  measured: Schema.Finite,
  width: Schema.Finite,
  height: Schema.Finite,
  /** Each run the reader starts, and what it plays: a tour's id, or `draw:` and a block. */
  run: Schema.Finite,
  start: Schema.NullOr(Schema.String),
  playing: Schema.Boolean,
  scroll: Schema.Boolean,
  mode: Mode,
  saying: Schema.NullOr(Schema.String),
  said: Schema.String,
  offer: Schema.NullOr(
    Schema.Struct({
      label: Schema.String,
      rule: Schema.String,
      tour: Schema.NullOr(Schema.String),
      block: Schema.NullOr(Schema.String)
    })
  ),
  offered: Schema.Boolean,
  dismissed: Schema.Array(Schema.String),
  stopped: Schema.Boolean,
  signals: Schema.Array(Signal),
  ask: Schema.String,
  matches: Schema.Array(Schema.String),
  edited: Schema.Boolean,
  lastScroll: Schema.Finite,
  top: Schema.Finite,
  waiting: Schema.NullOr(Schema.String)
})
export type Model = typeof Model.Type

export const Msg = UiSchema.TaggedEnum({
  Measured: { width: Schema.Finite, height: Schema.Finite, start: Schema.NullOr(Schema.String) },
  Pressed: { tour: Schema.String },
  PressedOffer: {},
  Dismissed: {},
  StoppedOffering: {},
  Stopped: {},
  Toggled: {},
  Set: { setting: Schema.Literals(["auto", "full", "reduced", "off"]) },
  OsReduced: { on: Schema.Boolean },
  Signalled: { signal: Signal },
  Changed: {},
  Scrolled: { top: Schema.Finite, at: Schema.Finite },
  Settled: { at: Schema.Finite },
  Asked: { text: Schema.String },
  Sent: { text: Schema.String },
  /** A fact's move began: the kind of step it plays, and the words it says. */
  Stepped: { kind: Schema.String, said: Schema.NullOr(Schema.String) },
  /** The words the character says now, in its bubble. */
  Saying: { words: Schema.NullOr(Schema.String) },
  Landed: { ok: Schema.Boolean, words: Schema.String, width: Schema.Finite, height: Schema.Finite },
  Finished: {},
  Undo: {},
  Undone: { words: Schema.String }
})
export type Msg = typeof Msg.Type
