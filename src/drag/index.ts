/**
 * `effect-diagram/drag`: a drag as data, as dragology has it, on any picture of marks: `Drag`, the language a drag
 * is written in, the drag a type's module gives (`Drag.of`), the states an agent picks from (`Drag.choices`) and the
 * kind a board allows; `Explore`, which walks a page's drags and finds the states they reach, with no browser; and
 * `Goal`, what a drawing must show, read off its marks: a drag's own goal, the grab on the pointer, and a moment's.
 */
export * as Drag from "./Entry.ts"
export * as Explore from "./Explore.ts"
export * as Goal from "./Goal.ts"
