/**
 * The docs character's asks of a live board (DESIGN-3 §10, §11), between the two bundles that hold them: events on
 * the board's island. Before a drop, where a part held at a point goes when it drops into another part: the board
 * answers with `Drag.targetOf` (`Carry.ts`), and the character carries the part there (`character/Site.ts`). After
 * it, where the part is now, by the board's model read back once the drop has landed. And the board's model as it
 * is, for the poses a drop on the character's own board saves. Points in client px.
 */

/** The event's name. */
export const DROP = "docs:drop"

export interface DropAsk {
  /** The part held and the part it drops into, by their keys on the board: `cards/docs`, `columns/done`. */
  readonly part: string
  readonly into: string
  /** Where the part is held. */
  readonly at: { readonly x: number; readonly y: number }
  /** Called once: where the held point goes, or undefined where the part can't drop there. */
  readonly reply: (at: { readonly x: number; readonly y: number } | undefined) => void
}

/** The ask, once a held part is let go, of where it is. */
export const LANDED = "docs:landed"

/** Where a drop left a part, by the board's model: in the part its drop named or not, and where (a key, "no part"). */
export interface Landed {
  readonly inside: boolean
  readonly where: string
}

export interface LandedAsk {
  /** The part let go and the part its drop named, by their keys on the board. */
  readonly part: string
  readonly into: string
  /** Called once: where the part is, or undefined where the board's model doesn't say. */
  readonly reply: (landed: Landed | undefined) => void
}

/** The ask of the board's model, as it is. */
export const MODEL = "docs:model"

export interface ModelAsk {
  /** Called once, with the model. */
  readonly reply: (model: unknown) => void
}

// Each ask crosses between two bundles as an event's `detail`: checked here, by shape, before the board answers it.

const isObject = (u: unknown): u is { readonly [k: string]: unknown } => typeof u === "object" && u !== null

const isPoint = (u: unknown): u is { readonly x: number; readonly y: number } =>
  isObject(u) && typeof u["x"] === "number" && typeof u["y"] === "number"

const isParts = (u: unknown): u is { readonly [k: string]: unknown; readonly part: string; readonly into: string } =>
  isObject(u) && typeof u["part"] === "string" && typeof u["into"] === "string"

/** A drop's ask: the parts by key, the point held, and a reply. */
export const isDropAsk = (u: unknown): u is DropAsk =>
  isParts(u) && isPoint(u["at"]) && typeof u["reply"] === "function"

/** A landed ask: the parts by key, and a reply. */
export const isLandedAsk = (u: unknown): u is LandedAsk => isParts(u) && typeof u["reply"] === "function"

/** A model ask: a reply. */
export const isModelAsk = (u: unknown): u is ModelAsk => isObject(u) && typeof u["reply"] === "function"

/** The ask an event carries, when it carries one of this shape: a `CustomEvent`'s detail that `is` accepts. */
export const askOf = <A>(e: Event, is: (u: unknown) => u is A): A | undefined => {
  if (!(e instanceof CustomEvent)) return undefined
  const detail: unknown = e.detail
  return is(detail) ? detail : undefined
}
