/**
 * Bound diagram test assertions modeled on `effect/testing/TestSchema.Asserts`: binds `(diagram, codec)` once,
 * preserves `Text.TextMetrics` in `R` (provided via `@effect/vitest` `layer(Testing.TestTextMetrics.layer())`),
 * and reports assertion mismatches as defects via `@effect/vitest/utils` instead of raw throws or `Effect.runSync`.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing"
import type * as Text from "@effect-diagram/text/Text"
import { assertDefined, fail, strictEqual } from "@effect/vitest/utils"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { isText } from "./tags.ts"

export interface ReadOutcome<M> {
  readonly model: M | undefined
  readonly problems: ReadonlyArray<Problem.Problem>
}

export class Asserts<M, E = M> {
  readonly diagram: Diagram.Diagram<M, E>
  readonly codec: Mermaid.Codec<M>
  readonly isModel: (u: unknown) => u is M

  constructor(diagram: Diagram.Diagram<M, E>, codec: Mermaid.Codec<M>) {
    this.diagram = diagram
    this.codec = codec
    this.isModel = Schema.is(diagram.schema)
  }

  // The helpers are arrow functions, not methods, so a test may take them off the class: `const { box } = Asserts`.
  static readonly lines = (text: string): ReadonlyArray<string> =>
    Array.filter(Array.map(String.split(text, "\n"), (l) => String.trim(l)), (l) => l !== "" && l !== "---")

  static readonly codes = (problems: ReadonlyArray<{ readonly code: string }>): ReadonlyArray<string> =>
    Array.map(problems, (p) => p.code)

  static readonly mark = (scene: Scene.Scene, id: string): Scene.Mark => {
    const mark = Option.getOrUndefined(Array.findFirst(scene.marks, (k) => k.id === id))
    if (mark === undefined) fail(`expected mark ${id} in scene`)
    assertDefined(mark)
    return mark
  }

  static readonly box = (scene: Scene.Scene, id: string): Scene.Box => Scene.bounds([Asserts.mark(scene, id)])

  /**
   * The room a mark's words are set in, each line as high as its font has it, which is what a drawing centres and
   * stacks; `box` is round the letters. `TestTextMetrics` puts the first baseline 0.9 of the size under the top.
   */
  static readonly leaded = (scene: Scene.Scene, id: string): Scene.Box => {
    const mark = Asserts.mark(scene, id)
    if (!isText(mark)) {
      fail(`expected mark ${id} to be words`)
      throw new Error("unreachable")
    }
    const { font, lines, y } = mark
    return {
      ...Scene.bounds([mark]),
      y: y - 0.9 * font.size,
      height: lines.length * font.size * (font.lineHeight ?? 1.2)
    }
  }

  reading() {
    const codecs = [this.codec] as const
    const isModel = this.isModel
    const all = (text: string): ReadOutcome<M> => {
      const r = Mermaid.read(codecs)(text)
      if (Result.isSuccess(r) && isModel(r.success.model)) {
        return { model: r.success.model, problems: r.success.problems }
      }
      if (Result.isSuccess(r)) return { model: undefined, problems: r.success.problems }
      return { model: undefined, problems: "problems" in r.failure.reason ? r.failure.reason.problems : [] }
    }
    const succeed = (text: string): { readonly model: M; readonly problems: ReadonlyArray<Problem.Problem> } => {
      const { model, problems } = all(text)
      if (model === undefined) {
        fail(`expected Mermaid.read to succeed: ${Array.join(Array.map(problems, (p) => p.message), "; ")}`)
        throw new Error("unreachable")
      }
      return { model, problems }
    }
    const failRead = (text: string): ReadonlyArray<Problem.Problem> => {
      const r = Mermaid.read(codecs)(text)
      if (Result.isSuccess(r)) {
        fail(`expected Mermaid.read to fail for:\n${text}`)
        throw new Error("unreachable")
      }
      return "problems" in r.failure.reason ? r.failure.reason.problems : []
    }
    return {
      all,
      succeed,
      succeedEffect: (text: string) => Effect.sync(() => succeed(text)),
      fail: failRead,
      failEffect: (text: string) => Effect.sync(() => failRead(text))
    }
  }

  writing() {
    const write = Mermaid.write(this.codec)
    return {
      succeed: (model: M) => write(model),
      succeedEffect: (model: M) => Effect.sync(() => write(model))
    }
  }

  drawing() {
    return {
      succeedEffect: (
        model: M,
        options?: Diagram.DrawOptions
      ): Effect.Effect<Diagram.Drawn<M>, never, Text.TextMetrics> =>
        Effect.orDie(Diagram.draw(this.diagram, model, options))
    }
  }

  laws() {
    const { codec, diagram } = this
    return {
      /** Over ten random models of each law: `effect-diagram/test/laws/types.test.ts` takes fifty. */
      verifyEffect: (options?: Testing.LawOptions): Effect.Effect<void, Testing.LawError, Text.TextMetrics> =>
        Testing.laws(diagram, { runs: 10, ...options }),
      verifyCorpusEffect: (
        docs: ReadonlyArray<string>,
        prefix: string,
        expected = docs.length
      ): Effect.Effect<void, Testing.LawError> => {
        strictEqual(docs.length, expected)
        return Testing.corpus(codec, Array.map(docs, (text, i) => ({ name: `${prefix} #${i}`, text })))
      }
    }
  }

  mark(scene: Scene.Scene, id: string): Scene.Mark {
    return Asserts.mark(scene, id)
  }

  box(scene: Scene.Scene, id: string): Scene.Box {
    return Asserts.box(scene, id)
  }

  codes(problems: ReadonlyArray<{ readonly code: string }>): ReadonlyArray<string> {
    return Asserts.codes(problems)
  }

  lines(text: string): ReadonlyArray<string> {
    return Asserts.lines(text)
  }
}
