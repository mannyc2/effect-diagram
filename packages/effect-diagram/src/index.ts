/**
 * effect-diagram: diagrams as Effect Schemas. Checked, laid out with real freedom, drawn in a designed look that
 * adapts to its width, animated, dragged, read from Mermaid and served to agents.
 *
 * Import modules by path (`effect-diagram/Diagram`, `effect-diagram/types/flowchart`): every module is side-effect free
 * and the package sets `sideEffects: false`. This barrel exists for documentation and quick scripts; library code and
 * pages use deep imports. The barrel leaves out everything under `Board/`, `fonts/`, `kit/`, `testing/`, `types/` and
 * `ui/`, and these modules, reached by their paths only: `A11y`, `Actor`, `Agent`, `AgUi`, `Assets`, `BoardView`,
 * `Cli`, `DragTarget`, `DragTesting`, `Elk`, `Film`, `FontFiles`, `FrameClock`, `Frames`, `Geometry`, `GraphView`,
 * `Host`, `HostTesting`, `Layers`, `Manner`, `Mix`, `Move`, `Order`, `Page`, `Pen`, `Player`, `Png`, `Pose`,
 * `Position`, `Preferences`, `Script`, `ScriptTesting`, `Shape`, `Signal`, `Stage`, `ToolState`, `Types`, `Units`,
 * `Video` and `View` (layers.test.ts holds this list to the folder). Of those, modules whose types expose a module Effect 4 marks
 * unstable are tagged unstable: `Agent`, `Assets`, `Cli`, `FontFiles`, `GraphView`, `Layers`, `Png`, `Video` and
 * `testing`; so is `AgUi`, built on Effect's experimental AG-UI modules. Each step of the rewrite adds its modules
 * here.
 *
 * @since 1.0.0
 */
export * as Board from "./Board.ts"
export * as Camera from "./Camera.ts"
export * as Color from "./Color.ts"
export * as Curve from "./Curve.ts"
export * as Data from "./Data.ts"
export * as Diagram from "./Diagram.ts"
export * as Digest from "./Digest.ts"
export * as Drag from "./Drag.ts"
export * as Fit from "./Fit.ts"
export * as Grammar from "./Grammar.ts"
export * as Kernel from "./Kernel.ts"
export * as Layout from "./Layout.ts"
export * as Look from "./Look.ts"
export * as Mermaid from "./Mermaid.ts"
export * as Morph from "./Morph.ts"
export * as Motion from "./Motion.ts"
export * as Observe from "./Observe.ts"
export * as Part from "./Part.ts"
export * as Patch from "./Patch.ts"
export * as Problem from "./Problem.ts"
export * as Scale from "./Scale.ts"
export * as Scene from "./Scene.ts"
export * as Solver from "./Solver.ts"
export * as Spring from "./Spring.ts"
export * as Story from "./Story.ts"
export * as Svg from "./Svg.ts"
export * as Text from "./Text.ts"
export * as Time from "./Time.ts"
export * as Track from "./Track.ts"
export * as Transition from "./Transition.ts"
export * as Viewport from "./Viewport.ts"
export * as Visual from "./Visual.ts"
