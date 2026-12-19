/**
 * Which part of the library a span is of: what a log line, a breadcrumb and a trace viewer's process name it by. A
 * span of the library's is `effect-diagram/<where>/…`, its `where` a module (`Visual`) or a kind of work (`drag`);
 * modules that do one part's work are named for that part (`Png` and `Video` render).
 */
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"
import type { Attrs } from "./types.ts"

const PREFIX = "effect-diagram/"

/** The places whose part is not their own name: a place not here is its own part, its first letter made small. */
const PARTS: Readonly<Record<string, string>> = {
  Diagram: "draw",
  Fit: "draw",
  Elk: "layout",
  Solver: "layout",
  Visual: "scene",
  Assets: "render",
  Frames: "render",
  Png: "render",
  Svg: "render",
  Video: "render",
  Film: "motion",
  Host: "motion",
  Page: "motion",
  Player: "motion",
  Script: "motion",
  View: "motion",
  BoardView: "board",
  eventlog: "board",
  AgUi: "agent",
  FontFiles: "text",
  law: "testing",
  soak: "testing"
}

/**
 * The part of the library a span's name says it is of: `effect-diagram/drag/render` is `drag`, `effect-diagram/draw`
 * is `draw`, `effect-diagram/Png/write` is `render`. None for a name that is not the library's.
 */
export const subsystemOf = (name: string): string | undefined => {
  if (!String.startsWith(name, PREFIX)) return undefined
  const [where] = String.split(String.slice(name, PREFIX.length), "/")
  if (where === "") return undefined
  return Record.has(PARTS, where) ? PARTS[where] : String.uncapitalize(where)
}

/** A span's part: what its `subsystem` attribute says, when it has one, else what its name does (`subsystemOf`). */
export const partOf = (name: string, attrs: Attrs): string | undefined => {
  const said = attrs["subsystem"]
  return Predicate.isString(said) && said !== "" ? said : subsystemOf(name)
}
