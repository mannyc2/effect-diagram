/**
 * The styles beyond the six, one file each, as a skin is a file in David Hill's engine that registers itself in a
 * table (docs/character-engine). A style is one renderer more: write a file that gives a `Style`, add it to `EXTRAS`,
 * and every state can name it, the whole cast draws in it, and it blends with every other style, since `piecesOf`
 * draws it over the same marks with the same segments.
 *
 * @since 0.1.0
 */
import * as Style from "../Style.ts"
import { Airmail } from "./Airmail.ts"

export { Airmail } from "./Airmail.ts"

/**
 * The styles added after the six, in the order a studio shows them.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const EXTRAS: ReadonlyArray<Style.Style> = [Airmail]

/**
 * Every style a state can name: the six, then the extras.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const ALL: ReadonlyArray<Style.Style> = Style.including(EXTRAS)

/**
 * A style by its name, from every style there is, or the house style.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const styleOf = (name: string): Style.Style => Style.styleOf(name, ALL)
