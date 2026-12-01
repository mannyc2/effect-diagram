/**
 * How a drawing fits the room it's given, where it fits itself: the quadrant chart's square and the xy chart's plot
 * are sized to their room by their own layouts, and the sankey chart's chart and the wardley map's plot shrink to it
 * through `across`, so each is drawn in one form, which holds in every room.
 */
import type * as Forming from "../draw/Forming.ts"

/** The one form of a drawing that fits itself to its room: it holds in every room and sets nothing. */
export const FORMS: ReadonlyArray<Forming.Form> = [{ name: "fitted", set: {} }]

/** The rounds a shrink takes at most, and the width it gives up no more than, where its natural width is wider. */
const [ROUNDS, FLOOR] = [3, 160]

/** Whether a drawing this wide hangs over a room: never where there's no room, or none to speak of. */
export const over = (room: number | undefined, width: number): boolean => room !== undefined && room > 0 && width > room

/**
 * A drawing given up to its room: drawn at its natural width, and where it hangs over the room, drawn again, each
 * round narrower by what the last hung over, for three rounds at most and no narrower than 160 or its natural width.
 * A room narrower than that gets the narrowest drawing, wider than the room.
 */
export const across = <A extends Readonly<{ width: number }>>(room: number | undefined, natural: number, draw: (width: number) => A): A => {
  const floor = Math.min(FLOOR, natural)
  let [width, drawn] = [natural, draw(natural)]
  for (let round = 0; round < ROUNDS && over(room, drawn.width) && width > floor; round++) {
    width = Math.max(floor, width - (drawn.width - (room ?? 0)))
    drawn = draw(width)
  }
  return drawn
}
