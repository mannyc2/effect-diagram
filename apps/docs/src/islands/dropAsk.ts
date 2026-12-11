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
