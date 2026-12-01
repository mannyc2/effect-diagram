/**
 * The checks the types read a diagram by: what it says (ModelCheck.ts), what its layout names, and what its drawing
 * shows (DrawingCheck.ts). The check that hands back a flowchart a board takes is the flowchart type's own, `check`
 * and `checked` in `types/Flowchart.ts`, so a page has one rule to check a flowchart by.
 */
export { layout } from "./ModelCheck.ts"
export { scene } from "./DrawingCheck.ts"
