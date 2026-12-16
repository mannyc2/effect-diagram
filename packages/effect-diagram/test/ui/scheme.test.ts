// @vitest-environment happy-dom
/**
 * The `attribute` scheme as a browser resolves it (`Look.Scheme`: the light and the dark palette "switched by
 * `data-theme` on an ancestor"). Each view is rendered on the server and hydrated in happy-dom (`ssr`), and each
 * drawing's `color-scheme` is read from the cascade (`getComputedStyle`), inherited as CSS inherits it, never from the
 * markup's strings: happy-dom computes the property but does not inherit it, so an element that sets none takes its
 * parent's, as `color-scheme` is inherited. A live drawing paints its colours through `light-dark()`, which reads the
 * `color-scheme` it resolves to, so that scheme is the palette it shows.
 *
 * Worked by hand from the scheme's meaning: under `attribute` every drawing a view draws, and a board's box (whose
 * scheme its plugins' drawings take), is light whatever the page's own `color-scheme` (a page dark by its own
 * `:root{color-scheme:dark}`, with no `data-theme`, is still light), and dark once `data-theme="dark"` sits on the
 * page's root or on the view's box. A page that found it in Chrome set `data-theme="dark"` and its board stayed light:
 * the drawing wrote `color-scheme:light` inline, which outranks the views' own rule for a dark `data-theme`. A page that
 * shows one `DiagramView` alone has no other view to bring that rule, and its box is the drawing itself.
 *
 * Each view is drawn afresh for each page, the attribute set before the first read: happy-dom keeps an element's
 * computed style through a change of the root's attributes. The check is also run on three planted mutants of a view's
 * markup, which it must reject: the drawings' and the box's scheme written inline as `color-scheme:light` (as the page
 * found it), a view that ships no rule for a dark `data-theme`, and drawings with no scheme of their own, which take
 * the page's.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Diagram from "effect-diagram/Diagram"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import { DiagramView, Figure, Responsive } from "effect-diagram/ui"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as String from "effect/String"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { ssr, TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"

const kanban = Kanban.guide.example as KanbanModel
type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

const page = (view: (h: Html.H<never>) => View.Content<never>) =>
  Html.component({ name: "Page", model: Schema.Null, message: Schema.Never }).make({
    init: () => null,
    update: ($) => $.model,
    view
  })

/** A view under test: how it is drawn, and its box, where a page may set `data-theme`. */
interface Viewed {
  readonly name: string
  readonly view: Effect.Effect<(h: Html.H<never>) => View.Content<never>, never, Text.TextMetrics | Scope.Scope>
  readonly box: string
}

const views: ReadonlyArray<Viewed> = [
  {
    name: "a live board 640 px wide",
    view: Effect.map(Board.make(Kanban, kanban, { width: 640 }), (b) => BoardView.make(b, { scheme: "attribute" })),
    box: ".ed-board"
  },
  {
    name: "a board given no width, every form",
    view: Effect.map(Board.make(Kanban, kanban), (b) => BoardView.make(b, { scheme: "attribute" })),
    box: ".ed-board"
  },
  {
    name: "Responsive",
    view: Effect.map(
      Diagram.responsive(Kanban, kanban, { min: 320, max: 1440 }),
      (forms) => (h: Html.H<never>) =>
        Responsive(h, Array.map(forms, (f) => ({ from: f.from, scene: f.drawn.scene })), { scheme: "attribute" })
    ),
    box: ".ed-responsive"
  },
  {
    name: "Figure",
    view: Effect.map(
      Diagram.responsive(Kanban, kanban, { min: 320, max: 1440 }),
      (forms) => (h: Html.H<never>) =>
        Figure(h, Array.map(forms, (f) => ({ from: f.from, scene: f.drawn.scene })), { scheme: "attribute" })
    ),
    box: ".ed-figure"
  },
  {
    name: "DiagramView alone, 640 px wide",
    view: Effect.map(
      Effect.orDie(Diagram.draw(Kanban, kanban, { width: 640 })),
      (d) => (h: Html.H<never>) => DiagramView(h, d.scene, { scheme: "attribute" })
    ),
    box: "svg.ed-root"
  }
]

/** Where the page says dark: nowhere, on its root, on the view's box, or by its own `color-scheme` alone. */
type Page = "none" | "root" | "box" | "page's own"
const pages: ReadonlyArray<Page> = ["none", "root", "box", "page's own"]
/** By hand: dark only where `data-theme="dark"` sits on the root or the box. */
const expected = (p: Page) => (p === "root" || p === "box" ? "dark" : "light")

/** The elements whose scheme a view sets: each drawing, and a board's box, whose scheme its plugins' drawings take. */
const schemedOf = (container: Element, box: string) => [
  ...container.querySelectorAll<HTMLElement | SVGElement>(
    box === ".ed-board" ? ".ed-board, svg.ed-root" : "svg.ed-root"
  )
]

/** A planted change to a view's markup, made before the first read. */
type Mutant = (container: Element, box: string) => void
const mutants: ReadonlyArray<readonly [string, Mutant]> = [
  ["the scheme inline as light", (c, box) => {
    for (const e of schemedOf(c, box)) e.style.setProperty("color-scheme", "light")
  }],
  ["no rule for a dark data-theme", (c) => {
    for (const s of c.querySelectorAll("style")) {
      if (String.includes("data-theme")(s.textContent ?? "")) s.remove()
    }
  }],
  ["no scheme of its own", (c, box) => {
    for (const e of schemedOf(c, box)) e.style.removeProperty("color-scheme")
  }]
]

/** The `color-scheme` an element resolves to: its own, else its parent's, as CSS inherits it. */
const schemeOf = (win: Window, e: Element): string => {
  for (let at: Element | null = e; at !== null; at = at.parentElement) {
    const own = String.trim(win.getComputedStyle(at).getPropertyValue("color-scheme"))
    if (own !== "" && own !== "normal") return own
  }
  return "normal"
}

/** The scheme each element the view sets one on resolves to, the view drawn afresh (its own document) on `page`. */
const resolved = (v: Viewed, p: Page, mutant?: Mutant) =>
  Effect.gen(function*() {
    const { container, document } = yield* ssr(page(yield* v.view), {})
    const win = document.defaultView
    if (win === null) return yield* Effect.die(new Error("the hydrated page has no window"))
    if (container.querySelector("svg.ed-root") === null) return yield* Effect.die(new Error(`${v.name} drew nothing`))
    mutant?.(container, v.box)
    if (p === "root") document.documentElement.setAttribute("data-theme", "dark")
    if (p === "box") container.querySelector(v.box)?.setAttribute("data-theme", "dark")
    if (p === "page's own") {
      const own = document.createElement("style")
      own.textContent = ":root{color-scheme:dark}"
      document.head.append(own)
    }
    return Array.map(schemedOf(container, v.box), (e) => schemeOf(win, e))
  })

describe("the attribute scheme, as the cascade resolves it", () => {
  for (const v of views) {
    it.effect(`${v.name}: light, and dark under data-theme="dark" on the root or the box`, () =>
      run(Effect.gen(function*() {
        for (const p of pages) {
          const got = yield* resolved(v, p)
          expect({ page: p, schemes: got }).toEqual({ page: p, schemes: Array.makeBy(got.length, () => expected(p)) })
        }
        // Each planted mutant resolves some element on some page otherwise.
        for (const [name, plant] of mutants) {
          let rejected = false
          for (const p of pages) {
            const got = yield* resolved(v, p, plant)
            rejected ||= !Array.every(got, (s) => s === expected(p))
          }
          expect({ mutant: name, rejected }).toEqual({ mutant: name, rejected: true })
        }
      })))
  }
})
