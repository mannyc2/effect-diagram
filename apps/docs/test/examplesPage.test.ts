/**
 * The examples' pages (examplesPage.ts): the 33 types and the examples' own in five to ten areas, each type in one;
 * an area's page under tabs to every area, its own pressed, each landing on the tabs; its featured example drawn
 * large and left out of the cards; a section for each of its types with what the type is for, whose cards open the
 * playground but a type of its own's; and the twins that list them.
 */
import * as Effect from "effect/Effect"
import { HtmlServer } from "effect/ui/html"
import { describe, expect, it } from "vitest"
import { type Area, areaOf, areaPath, areas, tabsId, type TypeKey } from "../src/areas.ts"
import { type AreaContent, areaMd, AreaPage, type Card, examplesMd, playHref } from "../src/examplesPage.ts"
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

const head = (key: TypeKey, name: string) => ({
  key,
  name,
  use: `What a ${name} is for.`,
  more: { href: `/t/${key}`, label: `${name} reference` }
})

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

const render = (content: AreaContent): Promise<string> =>
  Effect.runPromise(
    HtmlServer.renderToHtml(AreaPage({ commit: "00000000", day: "2026-12-06", effect: "4.2.0" }, content), {}, {
      budget: 0,
      static: true
    })
  ).then((page) => page.html)

describe("the areas", () => {
  it("are five to ten, each named once, and hold the 33 types and the examples' own, each in one", () => {
    expect(areas.length).toBeGreaterThanOrEqual(5)
    expect(areas.length).toBeLessThanOrEqual(10)
    expect(new Set(areas.map((a) => a.slug)).size).toBe(areas.length)
    expect(new Set(areas.map((a) => a.title)).size).toBe(areas.length)
    expect(areas.flatMap((a) => a.types).sort()).toEqual([...keys, "custom"].sort())
  })

  it("start at /examples, the rest under it, and name each type's", () => {
    expect(areas.map(areaPath)).toEqual(["/examples", ...areas.slice(1).map((a) => `/examples/${a.slug}`)])
    expect(areaOf("pie").slug).toBe("charts")
    expect(areaOf("custom").slug).toBe("custom")
  })
})

describe("an area's page", () => {
  it("is under tabs to every area, each landing on the tabs, its own pressed", async () => {
    const html = await render(charts)
    expect(html).toContain(`<nav class="tab-nav" id="${tabsId}" aria-label="Examples by area">`)
    for (const a of areas) expect(html).toContain(`href="${areaPath(a)}#${tabsId}"`)
    const pressed = [...html.matchAll(/class="tab-nav-link" href="([^"]*)" aria-current="page"/g)].map((m) => m[1])
    expect(pressed).toEqual([`/examples/charts#${tabsId}`])
  })

  it("draws its featured example large, opening in the playground, and leaves its card out", async () => {
    const html = await render(charts)
    expect(html).toContain(`<figure class="figure" data-frame="plate">`)
    expect(html).toContain(`<span class="figure-title">A line over a year</span>`)
    expect(html).toContain(`href="/play?format=mermaid&amp;example=xychart-line"`)
    expect(html).not.toContain(`id="xychart-line"`)
    expect(html).toContain(`id="xychart-bars"`)
  })

  it("heads each type with its icon, its name and what it is for, and links on to the type's page", async () => {
    const html = await render(charts)
    expect(html).toMatch(/<h2 class="section-title" id="xychart"><span class="section-icon"><svg class="type-icon"/)
    expect(html).toContain("What a Pie is for.")
    expect(html).toContain(`href="/t/pie"`)
    expect(html.indexOf(`id="xychart"`)).toBeLessThan(html.indexOf(`id="pie"`))
  })

  it("leaves out a type with no example but the featured one", async () => {
    expect(await render(charts)).not.toContain(`id="venn"`)
  })

  it("opens each card in the playground, but a type of its own's, which goes nowhere", async () => {
    expect(await render(charts)).toContain(
      `<a class="example-card-link" href="/play?format=mermaid&amp;example=pie-votes">`
    )
    const html = await render(own)
    expect(html).toContain(`id="custom-strip"`)
    expect(html).not.toContain(`class="example-card-link"`)
    expect(html).not.toContain("Open in the playground")
  })

  it("writes no metadata row, and no card says its type under its type's heading", async () => {
    const html = await render(charts)
    expect(html).not.toMatch(/[·•]/)
    expect(html).not.toContain(`class="example-card-type"`)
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
