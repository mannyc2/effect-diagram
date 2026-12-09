// Every example is a test (apps/docs/test/examples.test.ts runs this for each file under examples/): it reads, and
// reading, checking and drawing raise exactly the problems it declares; its drawing at each width matches its
// snapshot, `Testing.snapshot`'s text of the scene, which holds every colour token in light and in dark; and each
// scheme's SVG paints with that scheme's canvas and carries no script.
import * as Svg from "effect-diagram/Svg"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { at, prepareExample, widths } from "../../src/draw.ts"
import type { Example } from "../../src/Example.ts"

/** One example, as the test sees it: the problems it raised, each width's snapshot, and whether each SVG is safe. */
export const asTest = (e: Example) => {
  const prepared = prepareExample(e)
  const drawn = Array.map(widths, (width) => ({ width, drawn: at(prepared, width) }))
  const raised = Array.filter(
    [...prepared.found, ...Array.flatMap(drawn, (d) => d.drawn.problems)],
    (p) => p.severity !== "info"
  )
  return {
    raised: [...new Set(Array.map(raised, (p) => p.code))].sort(),
    declared: [...new Set(e.problems ?? [])].sort(),
    snapshots: Array.map(drawn, ({ drawn: d, width }) => ({ width, text: Testing.snapshot(d.scene) })),
    svgs: Array.flatMap(drawn, ({ drawn: d }) =>
      Array.map(["light", "dark"] as const, (scheme) => {
        const svg = Svg.write(d.scene, { scheme })
        const canvas = d.scene.palette["canvas"]
        const ground = scheme === "light" ? canvas?.light : canvas?.dark ?? canvas?.light
        return !/<script/i.test(svg) && (ground === undefined || String.includes(svg, ground))
      }))
  }
}
