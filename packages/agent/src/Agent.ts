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
 *
 * The contract is the `RpcGroup` (`Verbs`): served in a worker or over HTTP, called with RpcClient, tested with
 * RpcTest. The effect/ai `Toolkit` is derived from it for MCP and for any LanguageModel; the CLI's commands are
 * derived from the same Schemas. MCP serves `guide`, `check`, `draw` and `edit` by default. The types served are
 * `Diagram.Types`, which the host provides.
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
export type { RefsOptions, Requirements, Verb } from "./internal/agent/agentTypes.ts"
export { capabilities, describeCapabilities } from "./internal/agent/capabilities.ts"
export type { Capabilities, Capability } from "./internal/agent/capabilities.ts"
export { mcp, mcpHttp, mcpStdio } from "./internal/agent/mcp.ts"
export type { McpOptions } from "./internal/agent/mcp.ts"
export { refs } from "./internal/agent/refs.ts"
export { skill } from "./internal/agent/skill.ts"
export { descriptions, handlers, toolkit, toolkitLayer, Verbs } from "./internal/agent/toolkit.ts"
export type { Tools, VerbTool } from "./internal/agent/toolkit.ts"
export { check, diff, draw, edit, guide, instructions, moves } from "./internal/agent/verbs.ts"
