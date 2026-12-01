/**
 * A diagram's steps as one SVG that walks through them, for a page that can't run a board. The keyframes are read
 * back out of the string and evaluated here, with no browser, at the middle of each step's hold, and each mark's
 * opacity there is the one `Paint.lit` gives it at that step. With no animation the SVG is the last step's
 * still. Scripts outside the gates (the lane's handoff) played it in Chromium and WebKit.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Mark, Paint, Svg } from "effect-diagram"
import { SvgReader } from "effect-diagram/formats"
import { Flowchart } from "effect-diagram/types"
import { drawn, pictureOf } from "./flowchart-drawn.ts"

const diagram = Flowchart.make({
  title: "A walk",
  nodes: { a: { label: "A" }, b: { label: "B" }, c: { label: "C" }, d: { label: "D" } },
  edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "d" }],
  steps: [{ nodes: ["a"], note: "A starts it." }, { nodes: ["b", "c"], note: "B hands it to C." }, { nodes: ["d"], note: "D ends it." }]
})

type Steps = readonly [Mark.Picture, ...ReadonlyArray<Mark.Picture>]

type Keyframes = ReadonlyArray<readonly [at: number, opacity: number]>
type Played = Readonly<{ name: string; duration: number; timing: string }>

const NAMED: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }

/** Text as XML reads it back: its character references and the five named ones read. */
const unescaped = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) =>
    name[0] !== "#" ? (NAMED[name] ?? whole) : String.fromCodePoint(Number.parseInt(name.slice(name[1]?.toLowerCase() === "x" ? 2 : 1), name[1]?.toLowerCase() === "x" ? 16 : 10)))

/**
 * The walk's rules read back: each set of keyframes by name, and each mark's animation by its data-mark. A style
 * holds text alone, so its text is all between its tags, read as XML reads it; SvgReader says the whole is XML.
 */
const read = (svg: string): Readonly<{ keyframes: ReadonlyMap<string, Keyframes>; played: ReadonlyMap<string, Played>; guarded: string; rest: string }> => {
  if (Result.isFailure(SvgReader.read(svg))) throw new Error("the walk is not an SVG file SvgReader reads")
  const styles = [...svg.matchAll(/<style>([^<]*)<\/style>/g)].map(([, text = ""]) => unescaped(text))
  const css = styles.find((text) => text.includes("@keyframes")) ?? ""
  const keyframes = new Map<string, Keyframes>()
  for (const [, name = "", body = ""] of css.matchAll(/@keyframes ([\w-]+)\{((?:[^{}]*\{[^}]*\})*)\}/g)) {
    keyframes.set(name, [...body.matchAll(/([\d.%,]+)\{opacity:([\d.]+)\}/g)].flatMap(([, offsets = "", value = ""]) =>
      offsets.split(",").map((offset) => [Number.parseFloat(offset) / 100, Number(value)] as const)))
  }
  const guard = "@media (prefers-reduced-motion:no-preference){"
  const start = css.indexOf(guard)
  const guarded = start < 0 ? "" : css.slice(start + guard.length, -1)
  const played = new Map<string, Played>()
  for (const [, selectors = "", name = "", duration = "", timing = ""] of guarded.matchAll(/([^{}]+)\{animation:([\w-]+) (\d+)ms (.+?) infinite\}/g)) {
    for (const [, id = ""] of selectors.matchAll(/\[data-mark="((?:[^"\\]|\\.)*)"\]/g)) played.set(id.replace(/\\(.)/g, "$1"), { name, duration: Number(duration), timing })
  }
  return { keyframes, played, guarded, rest: start < 0 ? css : css.slice(0, start) }
}

/** A mark's opacity at a time, in milliseconds, as its keyframes give it where they hold: none where they're easing. */
const opacityAt = (svg: string, id: string, time: number): number | undefined => {
  const { keyframes, played } = read(svg)
  const animation = played.get(id)
  if (animation === undefined) return undefined
  const frames = keyframes.get(animation.name) ?? []
  const share = (time % animation.duration) / animation.duration
  const index = frames.filter(([at]) => at <= share + 1e-9).length - 1
  const [now, next] = [frames[index], frames[index + 1]]
  if (now === undefined) return undefined
  return animation.timing === "step-end" || next === undefined || next[1] === now[1] ? now[1] : undefined
}

/** Each mark's opacity in a picture, to a thousandth, as Paint writes it. */
const opacities = (picture: Mark.Picture): ReadonlyMap<string, number> => new Map(picture.marks.map((mark) => [mark.id, Math.round((mark.opacity ?? 1) * 1000) / 1000]))

/** The pictures with a change made to each mark. */
const each = (pictures: Steps, change: (mark: Mark.Mark) => Mark.Mark): Steps => {
  const changed = (picture: Mark.Picture): Mark.Picture => ({ ...picture, marks: picture.marks.map(change) })
  return [changed(pictures[0]), ...pictures.slice(1).map(changed)]
}

/** The still a walk is with its rules and its name taken out. */
const stillOf = (svg: string): string => svg.replace(/ [\w-]*walk-[a-z0-9]+(?=")/, "").replace(/<style>[^<]*<\/style><\/svg>$/, "</svg>")

describe("Svg.walk", () => {
  const steps = Paint.walk(pictureOf(drawn(diagram)), Flowchart.steps(diagram))
  const [first, second = first, last = first] = steps
  const options = { hold: 1000, transition: { duration: 250, easing: "cubic-out" as const } }

  it("holds each mark, at the middle of each step, at the opacity the step rule gives it there, one with its own opacity too", () => {
    // node:a has an opacity of its own, which the step rule fades further.
    const own = each(steps, (mark) => (mark.id === "node:a" ? Mark.fade(mark, 0.5) : mark))
    const svg = Svg.walk(own, options)
    expect(steps).toHaveLength(3)
    let animated = 0
    own.forEach((picture, step) => {
      const middle = step * 1250 + 500
      for (const [id, opacity] of opacities(picture)) {
        const at = opacityAt(svg, `ed-${id}`, middle)
        if (at !== undefined) animated++
        expect(at ?? opacities(own[2] ?? first).get(id), `${id} at step ${step + 1}`).toBe(opacity)
      }
    })
    expect(animated).toBeGreaterThan(20)
    expect(opacityAt(svg, "ed-node:a", 500)).toBe(0.5)
    expect(opacityAt(svg, "ed-node:a", 1750)).toBe(0.275)
    expect(read(svg).played.get("ed-node:a")).toMatchObject({ duration: 3750, timing: "cubic-bezier(0.3333, 1, 0.6667, 1)" })
  })

  it("is the last step's still with no animation, which a reader who asks for less motion, a rasterizer and SvgReader see", () => {
    const svg = Svg.walk(steps, options)
    expect(stillOf(svg)).toBe(Svg.render(last))
    // Every animation is under the guard; outside it, only keyframes, which move nothing by themselves.
    expect(read(svg).rest).toMatch(/^(@keyframes [^@]+)+$/)
    expect(read(svg).guarded).toContain("animation:")
    const back = SvgReader.read(svg)
    expect(Result.isSuccess(back)).toBe(true)
    expect(back).toEqual(SvgReader.read(Svg.render(last)))
  })

  it("is the still itself for one picture, or for pictures where no mark changes", () => {
    expect(Svg.walk([first])).toBe(Svg.render(first))
    expect(Svg.walk([second, second], { padding: 8 })).toBe(Svg.render(second, { padding: 8 }))
  })

  it("changes at once with no transition, and holds each step until the next, with no two keyframes at one time", () => {
    const svg = Svg.walk(steps, { hold: 1000, transition: { duration: 0, easing: "cubic-out" } })
    expect(read(svg).played.get("ed-node:a")?.timing).toBe("step-end")
    for (const [step, time] of [[0, 999], [1, 1001], [1, 1999], [2, 2001]] as const) {
      expect(opacityAt(svg, "ed-node:b", time)).toBe(opacities(steps[step] ?? first).get("node:b"))
    }
    for (const hold of [0, 1000]) {
      for (const frames of read(Svg.walk(steps, { hold, transition: { duration: hold === 0 ? 300 : 0, easing: "linear" } })).keyframes.values()) {
        expect(new Set(frames.map(([at]) => at)).size).toBe(frames.length)
      }
    }
  })

  it("eases as CSS writes each easing", () => {
    const timing = (easing: "linear" | "cubic-out" | "elastic-out"): string | undefined =>
      read(Svg.walk(steps, { transition: { duration: 200, easing } })).played.get("ed-node:a")?.timing
    expect(timing("linear")).toBe("linear")
    expect(timing("cubic-out")).toBe("cubic-bezier(0.3333, 1, 0.6667, 1)")
    expect(timing("elastic-out")).toMatch(/^linear\(0, (-?[\d.]+, ){39}1\)$/)
  })

  it("names its rules by what it draws, after its prefix, so two walks on a page keep apart, and quotes any id", () => {
    const svg = Svg.walk(steps, { idPrefix: "x-", theme: "none" })
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" class="x-svg ed-svg x-walk-[a-z0-9]+"/)
    expect(read(svg).played.has("x-node:a")).toBe(true)
    const other = Svg.walk([first, last], { idPrefix: "x-" })
    expect(/x-walk-[a-z0-9]+/.exec(other)?.[0]).not.toBe(/x-walk-[a-z0-9]+/.exec(svg)?.[0])
    const walked = Svg.walk(each(steps, (mark) => (mark.id === "node:a" ? { ...mark, id: 'say "a" \\ <a>' } : mark)))
    expect(Result.isSuccess(SvgReader.read(walked))).toBe(true)
    expect(read(walked).played.has('ed-say "a" \\ <a>')).toBe(true)
  })
})
