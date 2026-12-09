/**
 * The character component's model and messages, and what lives beside the model: the page's cast, its stage, the
 * performances and what has been applied to the page. The view (`View.ts`), its commands (`Commands.ts`) and its
 * mounts (`Mounts.ts`) read and write them.
 */
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import { UiSchema } from "effect/ui"
import type * as PageDoc from "../Page.ts"
import type * as Offers from "./Offers.ts"
import type { Cast } from "./pages.ts"
import type * as Performer from "./Performer.ts"
import type { Stage } from "./Stage.ts"

export type Setting = "auto" | "full" | "reduced" | "off"

/** What the reader asked for, else what the system asks for. */
export const effective = (setting: Setting, os: boolean): "full" | "reduced" | "off" =>
  setting === "auto" ? (os ? "reduced" : "full") : setting

/** What lives beside the Model: the page's cast, its stage, the performances and what has been applied to the page. */
export interface Runtime {
  readonly cast: Cast
  readonly doc: Document
  readonly win: Window
  stage: Stage | undefined
  readonly perfs: Map<number, Performer.Performance>
  /** Classes the page has from the current performance, keyed `anchor␀class`. */
  applied: Set<string>
  /** Actions fired this performance. */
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

const Signal = Schema.Struct({
  _tag: Schema.Literals(["InView", "OutOfView", "Selected", "EmptySearch", "Tick"]),
  block: Schema.optionalKey(Schema.String),
  at: Schema.Finite
})
type Signal = typeof Signal.Type

/** A page signal as the offer rules read it. */
export const toSignal = (s: Signal): Offers.Signal =>
  s._tag === "InView" || s._tag === "OutOfView" || s._tag === "Selected"
    ? { _tag: s._tag, block: s.block ?? "", at: s.at }
    : { _tag: s._tag, at: s.at }

export const Model = Schema.Struct({
  setting: Schema.Literals(["auto", "full", "reduced", "off"]),
  os: Schema.Boolean,
  visible: Schema.Boolean,
  open: Schema.Boolean,
  measured: Schema.Finite,
  width: Schema.Finite,
  height: Schema.Finite,
  run: Schema.Finite,
  playing: Schema.Boolean,
  scroll: Schema.Boolean,
  t: Schema.Finite,
  mode: Schema.Literals(["off", "resting", "offering", "listening", "thinking", "performing", "speaking", "reacting"]),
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
  Framed: { delta: Schema.Finite },
  Pressed: { tour: Schema.String },
  PressedOffer: {},
  Dismissed: {},
  StoppedOffering: {},
  Stopped: {},
  Toggled: {},
  Set: { setting: Schema.Literals(["auto", "full", "reduced", "off"]) },
  OsReduced: { on: Schema.Boolean },
  Visible: { on: Schema.Boolean },
  Signalled: { signal: Signal },
  Changed: {},
  Scrolled: { top: Schema.Finite, at: Schema.Finite },
  Settled: { at: Schema.Finite },
  Asked: { text: Schema.String },
  Sent: { text: Schema.String },
  Landed: { ok: Schema.Boolean, words: Schema.String },
  Undo: {},
  Undone: { words: Schema.String }
})
export type Msg = typeof Msg.Type
