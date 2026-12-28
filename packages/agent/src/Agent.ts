/**
 * The agent surface: verbs, each a pair of Schemas, defined once and served everywhere.
 *
 * | verb    | what it does                                                                 |
 * |---------|------------------------------------------------------------------------------|
 * | `guide` | which type fits a need ("no diagram" is an answer); one type's schema, example and codes |
 * | `check` | problems with fixes, the salvaged model, a one-line summary                   |
 * | `draw`  | a PNG to look at, SVG, the scene, the parts with their boxes, or words; `widths` for a contact sheet |
 * | `edit`  | JSON Patch (id-pointers welcome) or line-form lines in; the new diagram, problems, the undo |
 * | `diff`  | two diagrams compared by key, in words, as a patch or as a picture            |
 * | `moves` | the states a drag of one part can reach, each with its key, label and patch          |
 * | `cast` | the characters: every type served is one, with its state's and script's JSON Schemas, facts and poses |
 * | `film_plan` | a film written as JSON in; each line's moments, contacts and spans on their frames, and its problems |
 * | `film_sheet` | a line's key states as stills on a contact sheet: a PNG to look at, or SVG |
 * | `animate` | a story of a diagram's states or a motion spec over it: its length, labels, audit findings, keyframes |
 *
 * The contract is the `RpcGroup` (`Verbs`): served in a worker or over HTTP, called with RpcClient, tested with
 * RpcTest. The effect/ai `Toolkit` is derived from it for MCP and for any LanguageModel; the CLI's commands are
 * derived from the same Schemas. MCP serves `guide`, `check`, `draw` and `edit` by default. The types served are
 * `Diagram.Types`, which the host provides.
 *
 * The motion tools film what the verbs draw (DESIGN-3 §16). Every type served is an actor (`Diagram.actor`): `cast`
 * lists them, a film is written as JSON (`FilmInput`: a cast of lines, each a type, its first state and its script,
 * over a page a host read, with its scroll and a camera), `film_plan` plans it (`film`, the planner the CLI's
 * `film` command records from) and `film_sheet` draws a line's key states. `motionSkill` tells an agent how to write a
 * script; `skill` how to write a diagram.
 *
 * Diagram mistakes are never tool errors: every verb succeeds with `problems`, so the model reads them as data and
 * fixes them in its next call. Answers carry diagrams in the line form by default, the cheapest to read back, and a
 * branded `RefId` (`ref`), so the next call can send `{ "ref": "..." }` instead of the whole diagram. Over HTTP each
 * MCP session keeps its own refs.
 *
 * PNG is an optional capability: a host without a `Png.Rasterizer` draws SVG where a PNG is asked, with a note, and
 * `capabilities` says what the host can do (the MCP instructions and `guide`'s advice say it in words). A picture
 * nothing resolves is a `missing-image` problem in the answer.
 *
 * Its types expose Effect modules that Effect 4 marks unstable (`rpc`, `ai`, `http`, `Stdio`), so the module is
 * tagged unstable and the root barrel does not re-export it: import `effect-diagram/Agent`.
 *
 * @stability unstable
 * @since 1.0.0
 */
export {
  CheckParams,
  CheckResult,
  DiffParams,
  DiffResult,
  DrawParams,
  DrawResult,
  EditParams,
  EditResult,
  GuideParams,
  GuideResult,
  Input,
  MovesParams,
  MovesResult,
  RefId,
  Refs,
  Reply
} from "./internal/agent/agentTypes.ts"
export type { RefsOptions, Requirements } from "./internal/agent/agentTypes.ts"
export { animate, AnimateParams, AnimateResult } from "./internal/agent/animate.ts"
export { capabilities, describeCapabilities } from "./internal/agent/capabilities.ts"
export type { Capabilities, Capability } from "./internal/agent/capabilities.ts"
export { film } from "./internal/agent/film.ts"
export type { FilmKey, FilmLine, PlannedFilm } from "./internal/agent/film.ts"
export {
  CastParams,
  CastResult,
  FilmInput,
  FilmPlanParams,
  FilmPlanResult,
  FilmSheetParams,
  FilmSheetResult
} from "./internal/agent/filmTypes.ts"
export { cast, filmPlan, filmSheet, motionInstructions } from "./internal/agent/filmVerbs.ts"
export { mcp, mcpHttp, mcpStdio, mcpVerbs, VERSION } from "./internal/agent/mcp.ts"
export type { McpOptions } from "./internal/agent/mcp.ts"
export { motionSkill } from "./internal/agent/motionSkill.ts"
export { classify, read } from "./internal/agent/read.ts"
export type { Classified, Read } from "./internal/agent/read.ts"
export { refs } from "./internal/agent/refs.ts"
export { skill } from "./internal/agent/skill.ts"
export { descriptions, handlers, toolkit, toolkitLayer, Verbs } from "./internal/agent/toolkit.ts"
export type { Tools, Verb, VerbTool } from "./internal/agent/toolkit.ts"
export type { Request, Verb as VerbOf } from "./internal/agent/verb.ts"
export { check, diff, draw, edit, guide, instructions, moves } from "./internal/agent/verbs.ts"
