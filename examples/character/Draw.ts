/**
 * A state of the character and its drawing: what a page keeps, and the one draw every module here goes through.
 *
 * @since 0.1.0
 */
import { Figure, type Look, type Mark } from "../../src/index.ts"
import * as Character from "./Character.ts"
import type * as Rig from "./Rig.ts"
import * as Styles from "./styles/index.ts"

/**
 * What a reader drags and a page changes: the character, the style it is drawn in, and a look of rules over it.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type State = Readonly<{ model: Rig.Model; style: string; look?: Look.Look | undefined }>

/**
 * The state drawn, in any style `Styles.ALL` names.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const draw = (state: State): Mark.Picture => Figure.draw(Character.figure(Styles.styleOf(state.style), state.look), state.model)
