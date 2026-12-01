/**
 * `effect-diagram/testing`: what the package's own tests check a diagram with, for a page or an agent that tests its
 * own diagrams, as `effect/testing` gives TestClock and TestConsole: `TestFont`, a font of fixed widths, so a test's
 * sizes are exact; `TestPicture`, checks on a picture's boxes and curves, with no image; `TestStates`, real states
 * for a law between any two, from a seed; `TestDrag`, what a press or drag session costs, counted in drawings and
 * placements, the same on every machine; and `TestBench`, interleaved timing, phase breakdowns, scaling exponents,
 * and deterministic stress graphs for hillclimbing performance. Its names may change in any release.
 */
export * as TestBench from "./TestBench.ts"
export * as TestDrag from "./TestDrag.ts"
export * as TestFont from "./TestFont.ts"
export * as TestPicture from "./TestPicture.ts"
export * as TestStates from "./TestStates.ts"
