import { describe, expect, it } from "@effect/vitest"
import * as Layout from "effect-diagram/Layout"
import * as Testing from "effect-diagram/testing"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"

const box = (id: string, width: number, height: number) => Visual.rect({ width, height }).pipe(Visual.withId(id))

describe("Layout's visual bridges", () => {
  it.effect("visualGraph lays measured nodes out with an engine, labels at their edges", () =>
    Effect.gen(function*() {
      const graph = Layout.visualGraph({
        key: "two",
        version: 1,
        nodes: [{ id: "a", visual: box("a", 100, 50) }, { id: "b", visual: box("b", 60, 30) }],
        edges: [{ id: "ab", from: "a", to: "b", label: "next" }]
      })
      const scene = yield* Visual.compile(graph)
      expect(scene.height).toBeGreaterThan(80)
      const at = (id: string) => Array.findFirst(scene.marks, (m) => m.id === id)
      expect(at("a")._tag).toBe("Some")
      expect(at("b")._tag).toBe("Some")
      expect(Array.some(scene.marks, (m) => m._tag === "Text" && Array.join(m.lines, " ") === "next")).toBe(true)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("visualTrack puts measured items on named lines", () =>
    Effect.gen(function*() {
      const track = Layout.visualTrack({
        key: "row",
        version: 1,
        tracks: { x: ["one", "two"], y: ["row"], gap: { x: 20, y: 0 } },
        items: [
          { id: "p", visual: box("p", 40, 20), x: { on: "one" }, y: { on: "row" } },
          { id: "q", visual: box("q", 30, 20), x: { on: "two" }, y: { on: "row" } }
        ]
      })
      const scene = yield* Visual.compile(track)
      expect(scene.width).toBeGreaterThanOrEqual(90)
    }).pipe(Effect.provide(Testing.fixedText())))
})
