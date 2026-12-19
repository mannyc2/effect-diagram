import { describe, expect, it } from "@effect/vitest"
import * as Patch from "effect-diagram/Patch"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Result from "effect/Result"

describe("Patch.apply empty-patch memo", () => {
  it("returns identical checked results across repeated empty patches without breaking non-empty patches", () => {
    const apply = Patch.apply(Flowchart)
    const model = {
      nodes: [{ id: "a", label: "Alpha" }, { id: "b", label: "Beta" }],
      edges: [{ from: "a", to: "b" }]
    }
    const first = apply(model, [])
    const second = apply(model, [])
    expect(Result.isSuccess(first)).toBe(true)
    expect(second).toBe(first)

    const moved = apply(model, [{ op: "replace", path: "/nodes/a/label", value: "Updated" }])
    expect(Result.isSuccess(moved)).toBe(true)
    if (Result.isSuccess(moved)) {
      expect(moved.success.nodes[0]?.label).toBe("Updated")
    }
  })

  it("still rejects invalid models on empty patch", () => {
    const apply = Patch.apply(Flowchart)
    const broken = {
      nodes: [{ id: "a", label: "Alpha" }],
      edges: [{ from: "a", to: "missing" }]
    } as unknown as Parameters<typeof apply>[0]
    const first = apply(broken, [])
    const second = apply(broken, [])
    expect(Result.isFailure(first)).toBe(true)
    expect(second).toBe(first)
  })
})
