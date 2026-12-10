// Layout and drawing in Effect's devtools. A drawing runs as spans: `effect-diagram/draw` around measuring, each
// layout round (the engine's run inside it) and the paint. Reading and checking are plain functions, so the program
// gives them spans of its own. `DevTools.layer()` sends every span to the devtools (the VS Code extension listens on
// ws://localhost:34437); in a test, a tracer that keeps each span's name and its parent's shows the same tree.
import * as Diagram from "effect-diagram/Diagram"
import * as Text from "effect-diagram/Text"
import { mermaid } from "effect-diagram/types/sequence/mermaid"
import * as DevTools from "effect/devtools/DevTools"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Tracer from "effect/Tracer"
import pkce from "../sequence-oauth-pkce.ts"

const decodeMermaid = Schema.decodeEffect(mermaid.codec)

/** Read, check and draw at 390 px. */
export const program = Effect.gen(function*() {
  const model = yield* decodeMermaid(pkce.text).pipe(Effect.withSpan("read"))
  const problems = yield* Effect.sync(() => Diagram.problems(mermaid.diagram)(model)).pipe(Effect.withSpan("check"))
  const { scene } = yield* Diagram.draw(mermaid.diagram)(model, { width: 390 })
  return { problems: problems.length, marks: scene.marks.length }
}).pipe(Effect.withSpan("program"), Effect.provideService(Text.TextMetrics, Text.metricsBuiltin))

/** As a script runs it, with the devtools open. */
export const toDevTools = program.pipe(Effect.provide(DevTools.layer()))

/** The spans the program opens, in order, each with its parent's name. */
export const spans = Effect.suspend(() => {
  const seen: Array<{ readonly name: string; readonly parent: string | undefined }> = []
  const names = new Map<string, string>()
  const tracer = Tracer.make({
    span(options) {
      const span = Tracer.nativeTracer.span(options)
      names.set(span.spanId, options.name)
      const parent = Option.getOrUndefined(options.parent)
      seen.push({ name: options.name, parent: parent === undefined ? undefined : names.get(parent.spanId) })
      return span
    }
  })
  return program.pipe(Effect.withTracer(tracer), Effect.as(seen))
})
