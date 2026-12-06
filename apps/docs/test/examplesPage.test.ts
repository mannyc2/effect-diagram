/**
 * The examples' pages (examplesPage.ts): the 33 types and the examples' own in five to ten areas, each type in one;
 * /examples with every area's examples, and a page for each area, all under the same tabs, the page's own pressed,
 * each landing on the tabs; an area's featured example drawn large and left out of its cards; a section for each
 * type, its heading linking to the type's page, whose cards open the playground but a type of its own's; and the
 * twins that list them.
 */
import * as Effect from "effect/Effect"
import { HtmlServer } from "effect/ui/html"
import { describe, expect, it } from "vitest"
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

const area = (slug: string): Area => areas.find((a) => a.slug === slug)!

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

const html = (page: ReturnType<typeof AreaPage>): Promise<string> =>
  Effect.runPromise(HtmlServer.renderToHtml(page, {}, { budget: 0, static: true })).then((p) => p.html)

const render = (content: AreaContent): Promise<string> => html(AreaPage(built, content))

const pressedTabs = (page: string): ReadonlyArray<string | undefined> =>
  [...page.matchAll(/class="tab-nav-link" href="([^"]*)" aria-current="page"/g)].map((m) => m[1])

describe("the areas", () => {
  it("are five to ten, each named once, and hold the 33 types and the examples' own, each in one", () => {
    expect(areas.length).toBeGreaterThanOrEqual(5)
    expect(areas.length).toBeLessThanOrEqual(10)
    expect(new Set(areas.map((a) => a.slug)).size).toBe(areas.length)
    expect(new Set(areas.map((a) => a.title)).size).toBe(areas.length)
    expect(areas.flatMap((a) => a.types).sort()).toEqual([...keys, "custom"].sort())
  })

  it("each have a page under /examples, which has them all, and name each type's", () => {
    expect(allPath).toBe("/examples")
    expect(areas.map(areaPath)).toEqual(areas.map((a) => `/examples/${a.slug}`))
    expect(areaOf("pie").slug).toBe("charts")
    expect(areaOf("custom").slug).toBe("custom")
  })
})

describe("an area's page", () => {
  it("is under tabs to all of them and to every area, each landing on the tabs, its own pressed", async () => {
    const page = await render(charts)
    expect(page).toContain(`<nav class="tab-nav" id="${tabsId}" aria-label="Examples by area">`)
    const tabs = [...page.matchAll(/class="tab-nav-link" href="([^"]*)"/g)].map((m) => m[1])
    expect(tabs).toEqual([`/examples#${tabsId}`, ...areas.map((a) => `${areaPath(a)}#${tabsId}`)])
    expect(page).toMatch(/href="\/examples#examples">All<\/a>/)
    expect(pressedTabs(page)).toEqual([`/examples/charts#${tabsId}`])
  })

  it("draws its featured example large, opening in the playground, and leaves its card out", async () => {
    const page = await render(charts)
    expect(page).toContain(`<figure class="figure" data-frame="plate">`)
    expect(page).toContain(`<span class="figure-title">A line over a year</span>`)
    expect(page).toContain(`href="/play?format=mermaid&amp;example=xychart-line"`)
    expect(page).not.toContain(`id="xychart-line"`)
    expect(page).toContain(`id="xychart-bars"`)
  })

  it("heads each type with its icon and its name, linking to the type's page, and what it is for", async () => {
    const page = await render(charts)
    const heading = /<h2 class="section-title" id="xychart">[^]*?<\/h2>/.exec(page)?.[0] ?? ""
    expect(heading).toMatch(
      /^<h2 [^>]*><a class="section-link" href="\/t\/xychart"><span class="section-icon"><svg class="type-icon"/
    )
    expect(heading).toMatch(/XY chart<span class="section-arrow"><svg class="icon"[^>]*data-icon="arrow-right"/)
    expect(heading).toMatch(/<\/a><\/h2>$/)
    expect(page).toContain("What a Pie is for.")
    expect(page).not.toContain("reference")
    expect(page.indexOf(`id="xychart"`)).toBeLessThan(page.indexOf(`id="pie"`))
  })

  it("leaves out a type with no example but the featured one", async () => {
    expect(await render(charts)).not.toContain(`id="venn"`)
  })

  it("opens each card in the playground, but a type of its own's, which goes nowhere", async () => {
    expect(await render(charts)).toContain(
      `<a class="example-card-link" href="/play?format=mermaid&amp;example=pie-votes">`
    )
    const page = await render(own)
    expect(page).toContain(`id="custom-strip"`)
    expect(page).not.toContain(`class="example-card-link"`)
    expect(page).not.toContain("Open in the playground")
  })

  it("writes no metadata row, and no card says its type under its type's heading", async () => {
    const page = await render(charts)
    expect(page).not.toMatch(/[·•]/)
    expect(page).not.toContain(`class="example-card-type"`)
  })
})

describe("/examples", () => {
  const all = () => html(AllPage(built, [charts, own]))

  it("is under the same tabs, all of them pressed", async () => {
    expect(pressedTabs(await all())).toEqual([`/examples#${tabsId}`])
  })

  it("shows every area's examples by type, in the areas' order, the featured ones on cards like the rest", async () => {
    const page = await all()
    const sections = [...page.matchAll(/<h2 class="section-title" id="([^"]*)">/g)].map((m) => m[1])
    expect(sections).toEqual(["xychart", "pie", "custom"])
    for (const id of ["xychart-line", "xychart-bars", "pie-votes", "custom-table", "custom-strip"]) {
      expect(page).toContain(`id="${id}"`)
    }
    expect(page).not.toContain(`class="figure"`)
    expect(page).toContain(`href="/t/pie"`)
  })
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
