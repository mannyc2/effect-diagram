/** Steps at one time: the turns a target's reveals and hides take, and which of two shows shows. */
import * as Motion from "@effect-diagram/motion/Motion"
import * as Scene from "@effect-diagram/scene/Scene"
import { expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Option from "effect/Option"

const box: Scene.Scene = {
  ...Scene.empty(100, 100),
  marks: [{ _tag: "Ellipse", id: "a", role: "node", cx: 50, cy: 50, rx: 10, ry: 10 }]
}

it("a target turns on the reveals and hides that change it, each from its own start", () => {
  const act = (_tag: "Reveal" | "Hide", time: number): Motion.Step => ({
    _tag,
    targets: ["a"],
    duration: 100,
    preset: "fade",
    start: { _tag: "At", time }
  })
  const m = Motion.timeline([
    { _tag: "Show", scene: box },
    act("Reveal", 100),
    act("Reveal", 150),
    act("Hide", 300),
    act("Hide", 350),
    act("Reveal", 350)
  ])
  const opacity = (time: number) =>
    Option.match(Array.head(m.sample(time).marks), {
      onNone: () => undefined,
      onSome: (mark) => mark.paint?.opacity ?? 1
    })
  expect([opacity(99), opacity(200), opacity(299)]).toEqual([undefined, 1, 1])
  // The reveal at 150 finds it on its way in, and the hide at 350 on its way out: neither starts it again.
  expect(opacity(175)).toBeGreaterThan(0.5)
  expect(opacity(340)).toBeLessThan(1)
  // The reveal at 350 takes over from the hide at its own start.
  expect(opacity(350)).toBe(0)
  expect(opacity(450)).toBe(1)
})

it("shows at one time: the last given shows, from that time on", () => {
  const show = (id: string, time: number): Motion.Step => ({
    _tag: "Show",
    scene: { ...box, marks: Array.map(box.marks, (m) => ({ ...m, id })) },
    transition: { duration: 0 },
    start: { _tag: "At", time }
  })
  const m = Motion.timeline([show("a", 0), show("b", 100), show("c", 100)])
  const shown = (time: number) => Array.map(m.sample(time).marks, (mark) => mark.id)
  expect([shown(-1), shown(99.9), shown(100), shown(5000)]).toEqual([["a"], ["a"], ["c"], ["c"]])
})
