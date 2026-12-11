/**
 * character-posed-on-a-board's board, in the board's place: the docs' board (Board.ts) of the docs character, a type
 * of the page's own, which no board of the 33 types draws. Its drags are the type's own (`Posing.ts`), so the page
 * adds none.
 */
import { Character } from "../character/Character.ts"
import * as Board from "./Board.ts"

export const render = (key: string, props: Board.Props) => Board.render(key, Character, props)

export const hydrateAll = (): void => Board.hydrateAll(Character)
