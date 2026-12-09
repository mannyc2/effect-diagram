/**
 * The examples' pages (examplesPage.ts): the 33 types and the examples' own in five to ten areas, each type in one;
 * /examples with every area's examples, and a page for each area, all under the same tabs, the page's own pressed,
 * each landing on the tabs; an area's featured example drawn large and left out of its cards; a section for each
 * type, its heading linking to the type's page, whose cards open the playground but a type of its own's; and the
 * twins that list them.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { HtmlServer } from "effect/ui/html"
import { allPath, type Area, areaOf, areaPath, areas, tabsId, type TypeKey } from "../src/areas.ts"
import { AllPage, type AreaContent, areaMd, AreaPage, type Card, examplesMd, playHref } from "../src/examplesPage.ts"
import { keys } from "../src/keys.ts"
import { samples } from "../src/ui/samples.ts"

const card = (id: string, title: string, type: TypeKey, alt = ""): Card => ({
  id,
  title,
  story: `${title}.`,
  type,
  href: playHref(id, "mermaid", type),
  src: `/e/${id}.svg`,
  width: 390,
  height: 300,
  alt
})

const head = (key: TypeKey, name: string) => ({ key, name, use: `What a ${name} is for.`, href: `/t/${key}` })

const area = (slug: string): Area => Option.getOrThrow(Array.findFirst(areas, (a) => a.slug === slug))

const charts: AreaContent = {
  area: area("charts"),
  featured: { card: card("xychart-line", "A line over a year", "xychart"), forms: samples.pie.forms() },
  types: [
    {
      head: head("xychart", "XY chart"),
      cards: [card("xychart-line", "A line over a year", "xychart"), card("xychart-bars", "Bars", "xychart")]
    },
    { head: head("pie", "Pie"), cards: [card("pie-votes", "Votes by party", "pie", "A pie chart of 3 slices.")] },
    { head: head("venn", "Venn"), cards: [] }
  ]
}

const own: AreaContent = {
  area: area("custom"),
  featured: { card: card("custom-table", "A table as a type", "custom"), forms: samples.pie.forms() },
  types: [{
    head: head("custom", "Custom types"),
    cards: [card("custom-table", "A table as a type", "custom"), card("custom-strip", "A strip of stops", "custom")]
  }]
}

const built = { commit: "00000000", day: "2026-12-06", effect: "4.2.0" }

const html = (page: ReturnType<typeof AreaPage>): Effect.Effect<string> =>
  Effect.map(HtmlServer.renderToHtml(page, {}, { budget: 0, static: true }), (p) => p.html)

const render = (content: AreaContent): Effect.Effect<string> => html(AreaPage(built, content))

const pressedTabs = (page: string): ReadonlyArray<string | undefined> =>
  Array.map([...String.matchAll(page, /class="tab-nav-link" href="([^"]*)" aria-current="page"/g)], (m) => m[1])

describe("the areas", () => {
  it("are five to ten, each named once, and hold the 33 types and the examples' own, each in one", () => {
    expect(areas.length).toBeGreaterThanOrEqual(5)
    expect(areas.length).toBeLessThanOrEqual(10)
    expect(new Set(Array.map(areas, (a) => a.slug)).size).toBe(areas.length)
    expect(new Set(Array.map(areas, (a) => a.title)).size).toBe(areas.length)
    expect(Array.sort(Array.flatMap(areas, (a) => a.types), String.Order))
      .toEqual(Array.sort([...keys, "custom"], String.Order))
  })

  it("each have a page under /examples, which has them all, and name each type's", () => {
    expect(allPath).toBe("/examples")
    expect(Array.map(areas, areaPath)).toEqual(Array.map(areas, (a) => `/examples/${a.slug}`))
    expect(areaOf("pie").slug).toBe("charts")
    expect(areaOf("custom").slug).toBe("custom")
  })
})

describe("an area's page", () => {
  it.effect("is under tabs to all of them and to every area, each landing on the tabs, its own pressed", () =>
    Effect.gen(function*() {
      const page = yield* render(charts)
      expect(page).toContain(`<nav class="tab-nav" id="${tabsId}" aria-label="Examples by area">`)
      const tabs = Array.map([...String.matchAll(page, /class="tab-nav-link" href="([^"]*)"/g)], (m) => m[1])
      expect(tabs).toEqual([`/examples#${tabsId}`, ...Array.map(areas, (a) => `${areaPath(a)}#${tabsId}`)])
      expect(page).toMatch(/href="\/examples#examples">All<\/a>/)
      expect(pressedTabs(page)).toEqual([`/examples/charts#${tabsId}`])
    }))

  it.effect("draws its featured example large, opening in the playground, and leaves its card out", () =>
    Effect.gen(function*() {
      const page = yield* render(charts)
      expect(page).toContain(`<figure class="figure" data-frame="plate">`)
      expect(page).toContain(`<span class="figure-title">A line over a year</span>`)
      expect(page).toContain(`href="/play?format=mermaid&amp;example=xychart-line"`)
      expect(page).not.toContain(`id="xychart-line"`)
      expect(page).toContain(`id="xychart-bars"`)
    }))

  it.effect("heads each type with its icon and its name, linking to the type's page, and what it is for", () =>
    Effect.gen(function*() {
      const page = yield* render(charts)
      const heading = /<h2 class="section-title" id="xychart">[^]*?<\/h2>/.exec(page)?.[0] ?? ""
      expect(heading).toMatch(
        /^<h2 [^>]*><a class="section-link" href="\/t\/xychart"><span class="section-icon"><svg class="type-icon"/
      )
      expect(heading).toMatch(/XY chart<span class="section-arrow"><svg class="icon"[^>]*data-icon="arrow-right"/)
      expect(heading).toMatch(/<\/a><\/h2>$/)
      expect(page).toContain("What a Pie is for.")
      expect(page).not.toContain("reference")
      const offset = (text: string) => Option.getOrThrow(String.indexOf(page, text))
      expect(offset(`id="xychart"`)).toBeLessThan(offset(`id="pie"`))
    }))

  it.effect("leaves out a type with no example but the featured one", () =>
    Effect.gen(function*() {
      expect(yield* render(charts)).not.toContain(`id="venn"`)
    }))

  it.effect("opens each card in the playground, but a type of its own's, which goes nowhere", () =>
    Effect.gen(function*() {
      expect(yield* render(charts)).toContain(
        `<a class="example-card-link" href="/play?format=mermaid&amp;example=pie-votes">`
      )
      const page = yield* render(own)
      expect(page).toContain(`id="custom-strip"`)
      expect(page).not.toContain(`class="example-card-link"`)
      expect(page).not.toContain("Open in the playground")
    }))

  it.effect("writes no metadata row, and no card says its type under its type's heading", () =>
    Effect.gen(function*() {
      const page = yield* render(charts)
      expect(page).not.toMatch(/[·•]/)
      expect(page).not.toContain(`class="example-card-type"`)
    }))
})

describe("/examples", () => {
  const all = () => html(AllPage(built, [charts, own]))

  it.effect("is under the same tabs, all of them pressed", () =>
    Effect.gen(function*() {
      expect(pressedTabs(yield* all())).toEqual([`/examples#${tabsId}`])
    }))

  it.effect("shows every area's examples by type, in the areas' order, the featured ones on cards like the rest", () =>
    Effect.gen(function*() {
      const page = yield* all()
      const sections = Array.map([...String.matchAll(page, /<h2 class="section-title" id="([^"]*)">/g)], (m) => m[1])
      expect(sections).toEqual(["xychart", "pie", "custom"])
      for (const id of ["xychart-line", "xychart-bars", "pie-votes", "custom-table", "custom-strip"]) {
        expect(page).toContain(`id="${id}"`)
      }
      expect(page).not.toContain(`class="figure"`)
      expect(page).toContain(`href="/t/pie"`)
    }))
})

describe("the twins", () => {
  it("list an area's examples by type, each linking to its own twin", () => {
    const md = areaMd(charts)
    expect(md).toMatch(/^# Examples: Charts\n/)
    expect(md).toContain("## Pie\n\nWhat a Pie is for.\n\n- [Votes by party](/e/pie-votes.md): Votes by party.")
    expect(md).toContain("[A line over a year](/e/xychart-line.md)")
  })

  it("list every area's in the first page's, the index of them all", () => {
    const md = examplesMd([charts, own])
    expect(md).toContain("## Charts\n\n### XY chart")
    expect(md).toContain("## Custom types\n\n### Custom types")
    expect(md).toContain("5 examples in 2 areas.")
  })
})
