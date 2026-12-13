/** The scene's geometry laws (spec 02 §5): a trace on the outline, farthest along, mapped with its mark, total; the R-tree. */
import { describe, expect, it } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"
import * as Effect from "effect/Effect"

describe("the scene's geometry laws", () => {
  it.effect("traceOnBoundary: a ray from inside stops on the outline, at its last crossing", () =>
    Effect.gen(function*() {
      const r = yield* Testing.SceneLaws.traceOnBoundary({ runs: 200 })
      expect(r, r.message).toEqual({ law: "traceOnBoundary", ok: true })
    }))

  it.effect("traceAffine: a mapped mark traces the mapped point", () =>
    Effect.gen(function*() {
      const r = yield* Testing.SceneLaws.traceAffine({ runs: 200 })
      expect(r, r.message).toEqual({ law: "traceAffine", ok: true })
    }))

  it.effect("traceTotal: a trace is never a point that is not a number", () =>
    Effect.gen(function*() {
      const r = yield* Testing.SceneLaws.traceTotal({ runs: 300 })
      expect(r, r.message).toEqual({ law: "traceTotal", ok: true })
    }))

  it.effect("indexAgrees: the R-tree's search and kNearest are a brute force's", () =>
    Effect.gen(function*() {
      const r = yield* Testing.SceneLaws.indexAgrees({ runs: 60 })
      expect(r, r.message).toEqual({ law: "indexAgrees", ok: true })
    }))
})
