/**
 * The concerns the checks of the examples' code are split by: each is a file, `test/code/<concern>.test.ts`, that
 * checks every example with code whose id starts with one of its prefixes. test/code.test.ts checks that every
 * example with code falls under one.
 */
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as String from "effect/String"

export const concerns = {
  /** The bin and the MCP server, run as a reader runs them. */
  bin: ["cli-", "png-", "mcp-"],
  /** The checker's answers, and the tests a project writes on the library. */
  check: ["check-", "testing-"],
  /** Dragging, and the keys that do what a drag does. */
  drag: ["drag-", "a11y-"],
  /** Effect programs: services, streams, components, and answers streamed from a model. */
  effect: ["effect-", "genui-", "xychart-"],
  /** Reading and writing the languages. */
  format: ["format-"],
  /** The room a drawing is given, zooming in it, and what laying out costs. */
  layout: ["layout-", "perf-", "room-", "railroad-"],
  /** Looks, and types of a project's own. */
  look: ["look-", "custom-"],
  /** Transitions, timelines and morphs. */
  motion: ["motion-", "morph-"]
} as const

export type Concern = keyof typeof concerns

/** Whether an example id falls under a concern. */
export const isUnder = (concern: Concern, id: string): boolean =>
  Array.some(concerns[concern], (prefix) => String.startsWith(id, prefix))

/** The concern an example id falls under, if any. */
export const concernOf = (id: string): Option.Option<Concern> =>
  Array.findFirst(Record.keys(concerns), (concern) => isUnder(concern, id))
