// Mermaid text drawn as a page draws it, through `Format.render` with every kind effect-diagram/mermaid's
// `all` loads: what the bench, the scripts and the spikes read Mermaid by. It is test/reading.ts's
// `renderMermaid`, with the entries' own files by path, since these run under Bun with no source condition, and
// Bun finds the package by its name only with one.
import { Effect, type Result } from "effect"
import { Format, Limits } from "../src/index.ts"
import { all } from "../src/mermaid/index.ts"
import type { InvalidDiagram } from "../src/model/Problem.ts"

/** The formats a page reads Mermaid with: every kind, loaded now, so a read never waits. */
const MERMAID = Format.Formats.layer([all])

/** What `renderMermaid` takes besides the text: how the SVG is written and the drawing drawn, and the limits it's held to. */
export type Options = Format.RenderOptions & Readonly<{ limits?: Limits.Limits | undefined }>

/**
 * Mermaid text drawn through `Format.render`, within the limits given: the SVG, the picture it was written
 * from, the diagram's type and model and its warnings, or the problems that keep it from being drawn.
 */
export const renderMermaid = (text: string, options: Options = {}): Result.Result<Format.Rendered, InvalidDiagram> =>
  Effect.runSync(
    Effect.result(
      Format.render({ text, format: "mermaid" }, options).pipe(
        // Every kind is loaded now, so no grammar can fail to load.
        Effect.catchTag("LoadError", (error) => Effect.die(error)),
        Effect.provideService(Limits.Current, options.limits ?? {}),
        Effect.provide(MERMAID)
      )
    )
  )
