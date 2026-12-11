/**
 * The docs character's ask of a live board (DESIGN-3 §11), between the two bundles that hold them: an event on the
 * board's island asking where a part, held at a point, goes when it drops into another part. The board answers with
 * `Drag.targetOf` (`Carry.ts`); the character carries the part there (`character/Site.ts`). Points in client px.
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
