/** The scene's geometry laws (spec 02 §5): a trace on the outline, farthest along, mapped with its mark, total; the index. */
import { describe, it } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"

describe("the scene's geometry laws", () => {
  it.effect("traceOnBoundary: a ray from inside stops on the outline, at its last crossing", () =>
    Testing.SceneLaws.traceOnBoundary({ runs: 200 }))

  it.effect("traceAffine: a mapped mark traces the mapped point", () => Testing.SceneLaws.traceAffine({ runs: 200 }))

  it.effect("traceTotal: a trace is never a point that is not a number", () =>
    Testing.SceneLaws.traceTotal({ runs: 300 }))

  it.effect("indexAgrees: the index's search and kNearest are a brute force's", () =>
    Testing.SceneLaws.indexAgrees({ runs: 60 }))
})
