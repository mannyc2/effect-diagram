/**
 * The resolvers a host passes for icons and math, and pictures by address: how a label lays them out, how both
 * presenters draw them, and that no source's text can put markup in a drawing. Only a host's own resolver can.
 */
import { Html } from "@effect/ui/html"
import { HtmlScene } from "@effect/ui/html/testing"
import { Locator } from "@effect/ui/testing"
import { describe, expect, it } from "@effect/vitest"
import { Effect, Result, Schema } from "effect"
import { Mark, Paint, Picture, Svg, type Type } from "effect-diagram"
import { Marks } from "effect-diagram/ui"
import { Mermaid } from "effect-diagram/mermaid"
import { TestStates } from "effect-diagram/testing"
import { Flowchart, Sequence } from "effect-diagram/types"
import { corpus } from "../harness.ts"
import { grammarOf, NAMES, typeOf } from "../reading.ts"

const PERSON = "M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10zm-9 10a9 9 0 0 1 18 0z"
const ICON_MARKUP = '<circle cx="12" cy="12" r="10" fill="currentColor"/>'
const MATH_MARKUP = '<rect width="10" height="10" fill="currentColor"/>'

/** What a page gives words for the icons they name, as `Picture.words` takes it, and an icon it gives. */
type Icons = NonNullable<Picture.WordsOptions["icons"]>
type Icon = NonNullable<ReturnType<Icons>>

/** What a page gives words to typeset their formulas, as `Picture.words` takes it. */
type Formulas = NonNullable<Picture.WordsOptions["math"]>

/** Icons as paths, by name; nothing for the rest. */
const paths: Icons = (name) => (name === "fa:fa-user" ? { path: PERSON } : undefined)

/** Every icon as the same markup, and every formula as the same markup at a size of its own. */
const fixed: Type.Drawing = {
  icons: () => ({ svg: ICON_MARKUP }),
  math: (tex) => ({ svg: MATH_MARKUP, width: 6 * tex.length, height: tex.includes("frac") ? 34 : 16 })
}

/** Resolvers that echo what the source wrote, into paths only: what a careless host could write safely. */
const echoes: Type.Drawing = {
  icons: (name) => ({ path: name }),
  math: (tex) => ({ path: tex, width: 20, height: 16 })
}

/** Every resolver's markup in an element tree. */
const trusted = (node: Paint.Element | Paint.Trusted | string): ReadonlyArray<string> =>
  typeof node === "string" ? [] : Paint.isTrusted(node) ? [node.markup] : node.children.flatMap(trusted)

const treeOf = (picture: Mark.Picture): Paint.Element => ({ tag: "g", attrs: {}, children: Paint.marks(picture) })

const inlines = (words: Mark.Words): ReadonlyArray<Mark.Inline> =>
  words.lines.flatMap((line) => line.runs.flatMap((run) => (run.inline === undefined ? [] : [run.inline])))

/** A type by its name, as effect-diagram/types gives it, and the grammar effect-diagram/mermaid reads its text with. */
const entryOf = (name: string) => ({ type: typeOf(name).type, grammar: grammarOf(name) })

const flowchart = (text: string): Flowchart.Model => {
  const read = Mermaid.Flowchart.decode(text)
  if (Result.isFailure(read)) throw new Error(read.failure.message)
  return read.success
}

describe("Picture.words with resolvers", () => {
  it("lays out an icon drawn as a path as a run of its own, 1.25 ems wide, where its line starts", () => {
    const words = Picture.words("fa:fa-user Alice", { size: 16, icons: paths })
    const [icon] = inlines(words)
    expect(icon).toMatchObject({ x: 0, width: 20, path: PERSON })
    expect(words.lines[0]?.runs.map((run) => run.text)).toEqual(["fa:fa-user", " Alice"])
    expect(words.width).toBeGreaterThan(20)
  })

  it("places each icon along its line after the words before it", () => {
    const words = Picture.words("fa:fa-user and fa:fa-user", { size: 10, icons: paths })
    const [first, second] = inlines(words)
    expect(first?.x).toBe(0)
    expect(second?.x).toBeCloseTo((words.lines[0]?.width ?? 0) - 12.5, 6)
  })

  it("draws a glyph's text as text, and leaves out an icon the resolver has nothing for", () => {
    const glyph = Picture.words("fa:fa-user Alice", { icons: () => "" })
    expect(glyph.lines[0]?.runs.map((run) => run.text).join("")).toBe(" Alice")
    expect(inlines(glyph)).toEqual([])
    const none = Picture.words("fa:fa-ghost Alice", { icons: () => undefined })
    // As Mermaid leaves it out with the space that set it off.
    expect(none.lines[0]?.runs.map((run) => run.text).join("")).toBe("Alice")
  })

  it("leaves out an icon where there is no resolver, with the space after it, as the flowchart and Mermaid leave out one with no pack", () => {
    const said = (text: string): string => Picture.words(text, { size: 14 }).lines.map((line) => line.runs.map((run) => run.text).join("")).join("/")
    expect(["fa:fa-ghost Alice", "Pay fa:fa-box now", "Pay fa:fa-box", "fa:fa-box", "`fa:fa-box` code"].map(said)).toEqual(["Alice", "Pay now", "Pay", "", "code"])
    // The words take the room of what is left, and so does their widest word.
    expect(Picture.words("Pay fa:fa-box now", { size: 14, maxWidth: 40 })).toEqual(Picture.words("Pay now", { size: 14, maxWidth: 40 }))
    // A flowchart narrowed to its room wraps its words no narrower than their widest word, and an icon left out is no
    // word: the box wraps what is left as it wraps those words alone, though the icon's name is wider than any of them.
    const boxed = (label: string, room: number): ReadonlyArray<Omit<Mark.Mark, "name">> =>
      Flowchart.type.draw(flowchart(`flowchart TD\n  a[${label}]`), { room }).marks.map(({ name: _name, ...mark }) => mark)
    for (const room of [1, 100]) expect(boxed("fa:fa-a-very-long-ghostly-icon-name Alice Bob Carol Dave", room)).toEqual(boxed("Alice Bob Carol Dave", room))
  })

  it("lays a label out as it always has when there is no resolver, or one with nothing to draw", () => {
    for (const text of ["Plain words", "**Bold** and *italic*", "Costs $$x^2$$", "fa:fa-user Alice", "two<br>lines"]) {
      const plain = Picture.words(text, { size: 14, maxWidth: 80 })
      expect(Picture.words(text, { size: 14, maxWidth: 80, icons: undefined, math: undefined })).toEqual(plain)
      if (!text.includes("$$") && !text.includes("fa:")) expect(Picture.words(text, { size: 14, maxWidth: 80, ...fixed })).toEqual(plain)
    }
  })

  it("keeps a formula's text as written without a resolver", () => {
    const words = Picture.words("Costs $$x^2$$", { size: 14 })
    expect(words.lines[0]?.runs.map((run) => run.text).join("")).toBe("Costs $$x^2$$")
    expect(inlines(words)).toEqual([])
  })

  it("sets a formula at the resolver's size, and a tall one makes its line taller and pushes the next down", () => {
    const plain = Picture.words("a half<br>below", { size: 14 })
    const set = Picture.words("a $$\\frac{1}{2}$$<br>below", { size: 14, ...fixed })
    const [formula] = inlines(set)
    expect(formula).toMatchObject({ width: 6 * "\\frac{1}{2}".length, height: 34, svg: MATH_MARKUP })
    expect(set.height).toBeGreaterThan(plain.height)
    const [first, second] = set.lines
    expect((second?.baseline ?? 0) - (first?.baseline ?? 0)).toBeGreaterThan(set.lineHeight)
    // The tall line's middle is the formula's middle, so the formula stays inside the words' box.
    expect((first?.baseline ?? 0) - 14 * 0.35 - 34 / 2).toBeGreaterThanOrEqual(0)
  })

  it("leaves the lines before a tall formula where they always were", () => {
    const plain = Picture.words("above<br>and below", { size: 14 })
    const set = Picture.words("above<br>and $$\\frac{1}{2}$$", { size: 14, ...fixed })
    expect(set.lines[0]?.baseline).toBe(plain.lines[0]?.baseline)
  })

  it("asks a resolver given as it is each time the label is laid out, so one whose answer changes is heard", () => {
    let ready = false
    const math: Formulas = (tex) => (ready ? { svg: MATH_MARKUP, width: tex.length * 5, height: 14 } : undefined)
    expect(inlines(Picture.words("Costs $$x$$", { size: 14, math }))).toEqual([])
    ready = true
    expect(inlines(Picture.words("Costs $$x$$", { size: 14, math })).map((inline) => inline.width)).toEqual([5])
  })

  it("asks a remembered resolver once for each formula at each size, however often the label is laid out", () => {
    let asked = 0
    const math = Picture.remembered((tex) => {
      asked++
      return { svg: MATH_MARKUP, width: tex.length * 5, height: 14 }
    })
    for (let round = 0; round < 3; round++) Picture.words("$$a$$ and $$b$$", { size: 14, math })
    expect(asked).toBe(2)
    Picture.words("$$a$$", { size: 12, math })
    expect(asked).toBe(3)
  })

  it("draws what the resolver it is given gives, whatever another gave the same label before", () => {
    const wide = (width: number): Formulas => () => ({ svg: MATH_MARKUP, width, height: 16 })
    expect(inlines(Picture.words("Costs $$x$$", { math: wide(30) })).map((inline) => inline.width)).toEqual([30])
    expect(inlines(Picture.words("Costs $$x$$", { math: wide(50) })).map((inline) => inline.width)).toEqual([50])
    const drawn = (path: string): Icons => () => ({ path })
    expect(inlines(Picture.words("fa:fa-user Alice", { icons: drawn("M0 0h1") })).map((inline) => inline.path)).toEqual(["M0 0h1"])
    expect(inlines(Picture.words("fa:fa-user Alice", { icons: drawn("M0 0h2") })).map((inline) => inline.path)).toEqual(["M0 0h2"])
  })

  it("leaves out what a resolver gives that isn't a size and a string", () => {
    const broken = Picture.words("Costs $$x$$", { math: () => ({ svg: MATH_MARKUP, width: Number.NaN, height: 10 }) })
    expect(inlines(broken)).toEqual([])
    expect(broken.lines[0]?.runs.map((run) => run.text).join("")).toBe("Costs $$x$$")
    const wrong = Picture.words("fa:fa-user Alice", { icons: () => ({ path: 42 }) as unknown as Icon })
    expect(inlines(wrong)).toEqual([])
    expect(wrong.lines[0]?.runs.map((run) => run.text).join("")).toBe("Alice")
  })
})

describe("Paint and Svg with resolvers", () => {
  const markOf = (words: Mark.Words): Mark.Mark => ({
    id: "label",
    role: "node-label",
    of: ["label"],
    shape: { type: "text", x: 0, y: 0, width: 200, height: words.height },
    fill: "fg",
    words
  })
  const pictureOf = (marks: ReadonlyArray<Mark.Mark>): Mark.Picture => ({ title: "test", width: 200, height: 100, marks })

  it("draws a path icon in the words' tone, fitted to its box", () => {
    const svg = Svg.render(pictureOf([markOf(Picture.words("fa:fa-user Alice", { size: 16, icons: paths }))]), { theme: "light" })
    expect(svg).toContain(`<path d="${PERSON}" transform="translate(`)
    expect(svg).toContain(`fill="${Paint.TONES["fg"]?.[0]}"`)
  })

  it("writes a resolver's markup as given, the only child of a group of its own", () => {
    const words = Picture.words("fa:fa-user $$x$$", { size: 16, ...fixed })
    const tree = Paint.mark(markOf(words))
    expect(trusted(tree)).toEqual([ICON_MARKUP, MATH_MARKUP])
    const groups: Array<Paint.Element> = []
    const walk = (node: Paint.Element | Paint.Trusted | string): void => {
      if (typeof node === "string" || Paint.isTrusted(node)) return
      if (node.children.some((child) => typeof child !== "string" && Paint.isTrusted(child))) groups.push(node)
      node.children.forEach(walk)
    }
    walk(tree)
    expect(groups.map((group) => [group.tag, group.attrs["class"], group.children.length])).toEqual([["g", "ed-trusted", 1], ["g", "ed-trusted", 1]])
    const svg = Svg.render(pictureOf([markOf(words)]))
    expect(svg).toContain(`<g class="ed-trusted">${ICON_MARKUP}</g>`)
    expect(svg).toContain(`<g class="ed-trusted">${MATH_MARKUP}</g>`)
  })

  it("escapes a path the resolver gives, as any attribute", () => {
    const words = Picture.words("fa:fa-user", { icons: () => ({ path: 'M0 0"/><script>alert(1)</script>' }) })
    const svg = Svg.render(pictureOf([markOf(words)]))
    expect(svg).not.toContain("<script>")
    expect(svg).toContain("&quot;/&gt;&lt;script&gt;")
  })

  it("draws a picture over its mark's box, only where the allow-list passes its address", () => {
    const at = (href: string, fit?: "fill"): Mark.Mark => ({
      id: "picture",
      role: "node-image",
      of: ["image"],
      shape: { type: "box", x: 10, y: 20, width: 80, height: 60 },
      fill: "none",
      image: { href, ...(fit === undefined ? {} : { fit }) }
    })
    expect(Svg.render(pictureOf([at("https://example.com/a.png")]))).toContain(
      '<image href="https://example.com/a.png" x="10" y="20" width="80" height="60" preserveAspectRatio="xMidYMid meet"/>'
    )
    expect(Svg.render(pictureOf([at("pictures/a.png", "fill")]))).toContain('preserveAspectRatio="none"')
    for (const refused of ["javascript:alert(1)", "http://example.com/a.png", "file:///etc/passwd", "//example.com/a.png", "data:text/html,<script>"]) {
      expect(Svg.render(pictureOf([at(refused)]))).not.toContain("<image")
    }
  })

  it("reads a picture's address from JSON, and no resolver's markup", () => {
    const decode = Schema.decodeUnknownSync(Picture.Picture)
    const read = decode({
      title: "read",
      width: 100,
      height: 40,
      marks: [
        {
          id: "label",
          role: "node-label",
          of: [],
          shape: { type: "text", x: 0, y: 0, width: 100, height: 20 },
          words: {
            size: 14,
            lineHeight: 18,
            align: "middle",
            width: 20,
            height: 18,
            lines: [{ runs: [{ text: "x", inline: { x: 0, width: 20, height: 16, svg: "<script>alert(1)</script>" } }], width: 20, baseline: 13 }]
          }
        },
        { id: "picture", role: "node-image", of: [], shape: { type: "box", x: 0, y: 0, width: 10, height: 10 }, image: { href: "https://example.com/a.png" } }
      ]
    })
    expect(read.marks[0]?.words?.lines[0]?.runs[0]?.inline).toEqual({ x: 0, width: 20, height: 16 })
    expect(trusted(treeOf(read)).join("")).not.toContain("<script>")
    expect(read.marks[1]?.image).toEqual({ href: "https://example.com/a.png" })
  })
})

describe("no source's text can put markup in a drawing", () => {
  /** The name of a type's corpus file, where it isn't the type's own. */
  const CORPUS: Readonly<Record<string, string>> = { gitGraph: "git", quadrantChart: "quadrant", treeView: "treeview" }

  it("holds for every documented example of every type, through resolvers that give markup or echo the source", () => {
    let drawn = 0
    for (const name of NAMES) {
      const entry = entryOf(name)
      for (const text of corpus(CORPUS[name] ?? name)) {
        const read = entry.grammar.decode(text)
        if (Result.isFailure(read)) continue
        const given = trusted(treeOf(entry.type.draw(read.success, fixed)))
        expect(given.every((markup) => markup === ICON_MARKUP || markup === MATH_MARKUP), `${name}: ${given.join(" ")}`).toBe(true)
        const echoed = entry.type.draw(read.success, echoes)
        expect(trusted(treeOf(echoed)), name).toEqual([])
        expect(Svg.render(echoed)).not.toMatch(/<script|<foreignObject/i)
        drawn++
      }
    }
    expect(drawn).toBeGreaterThan(200)
  })

  /** Pieces of text a hostile author would try, each in a label of a flowchart and a sequence. */
  const HOSTILE = [
    "<svg onload=alert(1)>",
    "</text><script>alert(1)</script>",
    "$$</svg><script>alert(1)</script>$$",
    "$$x$$",
    "fa:fa-user",
    'fa:fa-x"><script>',
    "<img src=x onerror=alert(1)>",
    "]]><script>",
    "&lt;script&gt;",
    "`<b>code</b>`",
    "**bold**",
    "\\$$escaped$$",
    "<foreignObject>",
    "\"",
    " ",
    "word"
  ]

  it("holds for random labels made of what a hostile author would write", () => {
    const next = TestStates.random(7)
    const pick = (): string => HOSTILE[Math.floor(next() * HOSTILE.length)] ?? ""
    const label = (): string => Array.from({ length: 1 + Math.floor(next() * 4) }, pick).join(" ").replace(/[\][|"{}]/g, "")
    for (let round = 0; round < 60; round++) {
      const nodes: Array<Flowchart.Model["nodes"][number]> = Array.from({ length: 4 }, (_, index) => ({ id: `n${index}`, label: label(), ...(next() < 0.3 ? { note: label() } : {}) }))
      const diagram: Flowchart.Model = {
        title: label(),
        nodes,
        edges: [{ from: "n0", to: "n1", label: label() }, { from: "n1", to: "n2" }, { from: "n2", to: "n3", label: label() }],
        groups: [{ id: "g", label: label() }]
      }
      for (const options of [fixed, echoes]) {
        const picture = Flowchart.type.draw(diagram, options)
        const given = trusted(treeOf(picture))
        expect(given.every((markup) => markup === ICON_MARKUP || markup === MATH_MARKUP)).toBe(true)
        if (options === echoes) expect(given).toEqual([])
        expect(Svg.render(picture)).not.toMatch(/<script|<svg onload|<img|<foreignObject/i)
      }
      const read = Mermaid.Sequence.decode(`sequenceDiagram\n  A->>B: ${label().replace(/\n/g, " ")}\n  Note over A: ${label().replace(/\n/g, " ")}`)
      if (Result.isSuccess(read)) {
        for (const options of [fixed, echoes]) {
          const picture = Sequence.type.draw(read.success, options)
          expect(trusted(treeOf(picture)).every((markup) => markup === ICON_MARKUP || markup === MATH_MARKUP)).toBe(true)
          expect(Svg.render(picture)).not.toMatch(/<script|<svg onload|<img|<foreignObject/i)
        }
      }
    }
  })
})

describe("flowchart and sequence with resolvers", () => {
  const plain = flowchart(`flowchart LR
  A[Start] --> B{Is it?}
  B -- Yes --> C[OK]
  B -- No --> D[Not OK]
  subgraph G [Group]
    C
  end`)

  it("draws a flowchart with nothing to resolve the same with resolvers as without", () => {
    expect(Flowchart.type.draw(plain, fixed)).toEqual(Flowchart.type.draw(plain))
  })

  it("draws a sequence with nothing to resolve the same with resolvers as without", () => {
    const read = Mermaid.Sequence.decode("sequenceDiagram\n  Alice->>Bob: Hello\n  Note over Bob: Thinks\n  Bob-->>Alice: Hi")
    if (Result.isFailure(read)) throw new Error(read.failure.message)
    expect(Sequence.type.draw(read.success, fixed)).toEqual(Sequence.type.draw(read.success))
  })

  it("sizes a node to an icon and a formula, and keeps its words inside its box", () => {
    const diagram = flowchart(`flowchart LR\n  A["fa:fa-user Costs $$\\frac{a}{b}$$ a mile"] --> B[End]`)
    const picture = Flowchart.type.draw(diagram, fixed)
    const node = picture.marks.find((mark) => mark.id === "node:A")
    const label = picture.marks.find((mark) => mark.id === "node:A:label")
    expect(label?.words === undefined ? [] : inlines(label.words).map((inline) => Math.round(inline.height * 10) / 10)).toEqual([15.4, 34])
    const words = label?.shape
    if (words?.type !== "text" || node === undefined || label?.words === undefined) throw new Error("no label")
    const outer = Mark.bounds(node)
    expect(words.y).toBeGreaterThanOrEqual(outer.y)
    expect(words.y + words.height).toBeLessThanOrEqual(outer.y + outer.height)
    expect(label.words.width).toBeLessThanOrEqual(outer.width)
    expect(Picture.problems(picture)).toEqual([])
    const plainNode = Flowchart.type.draw(diagram).marks.find((mark) => mark.id === "node:A:label")
    expect(words.height).toBeGreaterThan(plainNode?.shape.type === "text" ? plainNode.shape.height : Infinity)
  })

  it("draws a sequence message's formula and icon", () => {
    const read = Mermaid.Sequence.decode("sequenceDiagram\n  Alice->>Bob: Pay fa:fa-user $$\\frac{a}{b}$$")
    if (Result.isFailure(read)) throw new Error(read.failure.message)
    const picture = Sequence.type.draw(read.success, fixed)
    const found = picture.marks.flatMap((mark) => (mark.words === undefined ? [] : inlines(mark.words)))
    expect(found.map((inline) => inline.svg)).toEqual([ICON_MARKUP, MATH_MARKUP])
    expect(Picture.problems(picture)).toEqual([])
  })

  it("draws a node's picture over its label, and the node grows to hold it", () => {
    const diagram = flowchart(`flowchart LR\n  A@{ img: "https://example.com/a.png", label: "A picture" } --> B[End]`)
    const picture = Flowchart.type.draw(diagram)
    const image = picture.marks.find((mark) => mark.id === "node:A:image")
    const label = picture.marks.find((mark) => mark.id === "node:A:label")
    expect(image?.image).toEqual({ href: "https://example.com/a.png" })
    expect(image?.shape).toMatchObject({ type: "box", width: 80, height: 80 })
    const below = label?.shape.type === "text" ? label.shape.y : 0
    expect(image?.shape.type === "box" ? image.shape.y + 80 : Infinity).toBeLessThanOrEqual(below)
    expect(Svg.render(picture)).toContain('<image href="https://example.com/a.png"')
    expect(Picture.problems(picture)).toEqual([])
    const without = Flowchart.type.draw(diagram, { images: false })
    expect(without.marks.some((mark) => mark.image !== undefined)).toBe(false)
    expect(without.height).toBeLessThan(picture.height)
  })

  it("leaves out a picture whose address the allow-list refuses, and says so", () => {
    const diagram: Flowchart.Model = { title: "", nodes: [{ id: "A", label: "A", image: "javascript:alert(1)" }], edges: [] }
    expect(Flowchart.type.draw(diagram).marks.some((mark) => mark.image !== undefined)).toBe(false)
    expect(Flowchart.type.check(diagram).map((problem) => [problem.code, problem.severity, problem.path])).toContainEqual(["image-not-allowed", "warning", "nodes[0].image"])
  })
})

describe("every type Mermaid draws icons or formulas in takes the resolvers", () => {
  /** A text of each type with an icon and, where Mermaid sets formulas there, a formula, and what its drawing should hold. */
  const CASES: ReadonlyArray<readonly [name: string, text: string, holds: ReadonlyArray<string>]> = [
    ["agentflow", `agentflow-beta TB\n  a["fa:fa-user A"] --> b["B"]`, [ICON_MARKUP]],
    ["architecture", `architecture-beta\n  service db(database)[fa:fa-user Database]`, [ICON_MARKUP, ICON_MARKUP]],
    ["block", `block\n  a["fa:fa-user A"] b c`, [ICON_MARKUP]],
    // A relation's words, then an element's label and its description, as the drawing paints lines under cards.
    ["c4", `C4Context\n  Person(a, "fa:fa-user Ann $$x$$", "fa:fa-user pays $$y$$")\n  System(s, "Shop")\n  Rel(a, s, "fa:fa-user Uses $$z$$")`, [ICON_MARKUP, MATH_MARKUP, ICON_MARKUP, MATH_MARKUP, ICON_MARKUP, MATH_MARKUP]],
    ["class", `classDiagram\n  class Animal["fa:fa-user Animal $$x$$"]`, [ICON_MARKUP, MATH_MARKUP]],
    ["cynefin", `cynefin-beta\n  complex\n    "fa:fa-user Probe"\n  complicated\n  clear\n  chaotic`, [ICON_MARKUP]],
    ["er", `erDiagram\n  CUSTOMER ||--o{ ORDER : "fa:fa-user places $$x$$"`, [ICON_MARKUP, MATH_MARKUP]],
    ["gantt", `gantt\n  dateFormat YYYY-MM-DD\n  section fa:fa-user Build\n  Task :a1, 2024-01-01, 3d`, [ICON_MARKUP]],
    // A column's and a card's ::icon are drawn too: the column's in its header, the card's at its top right.
    ["kanban", `kanban\n  Todo\n    ::icon(fa fa-list)\n    a[fa:fa-user Write $$x$$]\n    ::icon(fa fa-pen)`, [ICON_MARKUP, ICON_MARKUP, MATH_MARKUP, ICON_MARKUP]],
    // A node's ::icon is drawn left of its words.
    ["mindmap", `mindmap\n  root[fa:fa-user Root $$x$$]\n    A\n    ::icon(fa fa-book)`, [ICON_MARKUP, ICON_MARKUP, MATH_MARKUP]],
    ["requirement", `requirementDiagram\n\nrequirement "$$x$$ req" {\n    id: 1\n    text: "the text"\n    risk: high\n    verifymethod: test\n}`, [MATH_MARKUP]],
    ["state", `stateDiagram-v2\n  A --> B: fa:fa-user go $$x$$`, [ICON_MARKUP, MATH_MARKUP]],
    ["swimlane", `swimlane-beta LR\n  subgraph Customer\n    a[fa:fa-user Browse $$x$$]\n  end`, [ICON_MARKUP, MATH_MARKUP]],
    ["treeView", `treeView-beta\n  "src" icon(logos:aws-s3)`, [ICON_MARKUP]],
    ["usecase", `usecase-beta\nactor User\nLogin\nUser -- "fa:fa-user include $$x$$" --> Login`, [ICON_MARKUP, MATH_MARKUP]],
    ["wardley", `wardley-beta\ntitle Map\ncomponent Customer [0.9, 0.5]\nnote "fa:fa-user A note" [0.3, 0.5]`, [ICON_MARKUP]]
  ]

  for (const [name, text, holds] of CASES) {
    it(`draws ${name}'s with them, and without them leaves each icon out of its words, wide and in a narrow room`, () => {
      const entry = entryOf(name)
      const read = entry.grammar.decode(text)
      if (Result.isFailure(read)) throw new Error(read.failure.message)
      const picture = entry.type.draw(read.success, fixed)
      expect(picture.marks.flatMap((mark) => (mark.words === undefined ? [] : inlines(mark.words).map((inline) => inline.svg)))).toEqual(holds)
      expect(trusted(treeOf(picture))).toEqual(holds)
      for (const room of [undefined, 200]) {
        const bare = entry.type.draw(read.success, { room })
        expect(bare.marks.some((mark) => mark.words !== undefined && inlines(mark.words).length > 0)).toBe(false)
        const named = bare.marks.flatMap((mark) => (mark.words === undefined ? [] : mark.words.lines.flatMap((line) => line.runs.map((run) => run.text)))).filter((words) => words.includes("fa:"))
        expect(named, `${name} in ${room ?? "its own room"}`).toEqual([])
      }
    })
  }
})

describe("a stack, for a room too narrow for a type's wide drawing", () => {
  /** A text of each type that stacks, with an icon in each kind of text it draws and a formula where its wide drawing sets one. */
  const STACKED: ReadonlyArray<readonly [name: string, text: string, math: boolean]> = [
    ["state", `stateDiagram-v2\n  state "fa:fa-user Paid $$a$$" as Paid\n  Paid : fa:fa-user owes $$b$$\n  Paid --> Points: fa:fa-user go $$x$$\n  Points --> Kept: fa:fa-user keep\n  note right of Points\n    fa:fa-user due $$n$$\n  end note\n  state Outer {\n    Kept\n  }`, true],
    ["swimlane", `swimlane-beta LR\n  subgraph Customer\n    a[fa:fa-user Browse $$x$$]\n  end\n  subgraph Shop\n    b[fa:fa-user Sell $$y$$]\n  end\n  a -->|fa:fa-user pays $$z$$| b`, true],
    ["architecture", `architecture-beta\n  group g(cloud)[fa:fa-user Cloud]\n  service db(database)[fa:fa-user Database] in g\n  service api(server)[fa:fa-user Api] in g\n  db:R -[fa:fa-user reads]- L:api`, false],
    ["c4", `C4Context\n  Person(a, "fa:fa-user Ann $$x$$", "fa:fa-user pays $$y$$")\n  System_Boundary(b, "fa:fa-user Bank $$w$$") {\n    System(s, "fa:fa-user Shop", "fa:fa-user sells $$v$$")\n  }\n  Rel(a, s, "fa:fa-user Uses $$z$$", "fa:fa-user HTTPS")`, true]
  ]
  // The labels' icon and every formula as the fixed markup, and no other icon, so a service's or a group's own icon
  // is drawn as the type's own and no markup comes but from a label.
  const labelled: Type.Drawing = { icons: (name) => (name === "fa:fa-user" ? { svg: ICON_MARKUP } : undefined), math: fixed.math }
  const runs = (picture: Mark.Picture): ReadonlyArray<Mark.Run> => picture.marks.flatMap((mark) => (mark.words === undefined ? [] : mark.words.lines.flatMap((line) => line.runs)))
  /** The kinds of markup a page's resolvers drew in the picture. */
  const kinds = (picture: Mark.Picture): ReadonlyArray<string> => [...new Set(picture.marks.flatMap((mark) => (mark.words === undefined ? [] : inlines(mark.words).map((inline) => inline.svg ?? ""))))].sort()

  for (const [name, text, math] of STACKED) {
    it(`draws ${name}'s icons${math ? " and formulas" : ""} with the page's resolvers, as its wide drawing does, and leaves each icon out without them`, () => {
      const entry = entryOf(name)
      const model = Result.getOrThrow(entry.grammar.decode(text))
      const wide = entry.type.draw(model, labelled)
      const stacked = entry.type.draw(model, { ...labelled, room: 120 })
      expect(stacked.width).toBeLessThan(wide.width)
      expect(kinds(wide)).toEqual(math ? [ICON_MARKUP, MATH_MARKUP].sort() : [ICON_MARKUP])
      expect(kinds(stacked)).toEqual(kinds(wide))
      // Each card's, frame's and line's words the stack draws with the wide drawing's own, by the mark's id, set
      // with the same icons and formulas in the same order.
      const setIn = (picture: Mark.Picture) => new Map(picture.marks.flatMap((mark) => (mark.words === undefined ? [] : [[mark.id, inlines(mark.words).map((inline) => inline.svg)] as const])))
      const [wideSet, stackedSet] = [setIn(wide), setIn(stacked)]
      const shared = [...wideSet.keys()].filter((id) => stackedSet.has(id))
      expect(shared.length).toBeGreaterThanOrEqual(3)
      expect(shared.map((id) => [id, stackedSet.get(id)])).toEqual(shared.map((id) => [id, wideSet.get(id)]))
      // No icon's name or formula is left as the text it was written as.
      expect(runs(stacked).filter((run) => run.inline === undefined && /fa:|\$\$/.test(run.text)).map((run) => run.text)).toEqual([])
      const bare = entry.type.draw(model, { room: 120 })
      expect(runs(bare).filter((run) => run.inline !== undefined || run.text.includes("fa:")).map((run) => run.text)).toEqual([])
    })
  }

  it("draws a swimlane's note with the page's resolvers in a narrow room, as its wide drawing does", () => {
    const entry = entryOf("swimlane")
    const read = Result.getOrThrow(entry.grammar.decode(`swimlane-beta LR\n  subgraph Customer\n    a[Browse]\n  end\n  subgraph Shop\n    b[Sell]\n  end\n  a --> b`)) as Flowchart.Model
    // Mermaid's text writes no note, so the model is given one.
    const model = { ...read, nodes: read.nodes.map((node) => (node.id === "a" ? { ...node, note: "fa:fa-user due $$n$$" } : node)) }
    const [wide, stacked] = [entry.type.draw(model, labelled), entry.type.draw(model, { ...labelled, room: 120 })]
    expect(stacked.width).toBeLessThan(wide.width)
    const note = (picture: Mark.Picture) => inlines(picture.marks.find((mark) => mark.id === "node:a:note")!.words!).map((inline) => inline.svg)
    expect(note(stacked)).toEqual([ICON_MARKUP, MATH_MARKUP])
    expect(note(stacked)).toEqual(note(wide))
  })

  /** A text of each type that stacks, with the label given as a frame's name and a line's words, under a card or beside an arrow down. */
  const PLACED: ReadonlyArray<readonly [name: string, written: (label: string) => string]> = [
    // The line from Paid passes through the choice, its words the two lines' joined.
    ["state", (label) => `stateDiagram-v2\n  state pick <<choice>>\n  Paid --> pick: ${label}\n  pick --> Points: late\n  state "${label}" as Outer {\n    Points --> Kept: ${label}\n  }`],
    ["swimlane", (label) => `swimlane-beta LR\n  subgraph c[${label}]\n    a[Browse]\n  end\n  subgraph Shop\n    b[Sell]\n    d[Ship]\n  end\n  a -->|${label}| b\n  b -->|${label}| d`],
    ["architecture", (label) => `architecture-beta\n  group g(cloud)[${label}]\n  service db(database)[Database] in g\n  service api(server)[Api] in g\n  db:R -[${label}]- L:api`],
    // Ann's lines into each card of the bank, alike, are said once, to its frame by its name; Cy's, one with the
    // label and one with none, are two.
    ["c4", (label) => `C4Context\n  Person(a, "Ann")\n  Person(c, "Cy")\n  System_Boundary(b, "${label}") {\n    System(s, "Shop")\n    System(t, "Till")\n  }\n  Rel(a, s, "pays")\n  Rel(a, t, "pays")\n  Rel(c, s, "${label}")\n  Rel(c, t, "")`]
  ]
  const parts = (picture: Mark.Picture): ReadonlyArray<string> => picture.marks.map((mark) => `${mark.role} ${mark.id}`).sort()
  /** Each mark that draws a run `found` finds, once for each such run. */
  const placed = (picture: Mark.Picture, found: (run: Mark.Run) => boolean): ReadonlyArray<string> =>
    picture.marks.flatMap((mark) => (mark.words === undefined ? [] : mark.words.lines.flatMap((line) => line.runs.filter(found).map(() => `${mark.role} ${mark.id}`)))).sort()

  for (const [name, written] of PLACED) {
    it(`draws a label of ${name}'s that is an icon alone the page draws as it draws a label of words, in a narrow room`, () => {
      const entry = entryOf(name)
      const stacked = (label: string): Mark.Picture => entry.type.draw(Result.getOrThrow(entry.grammar.decode(written(label))), { ...labelled, room: 120 })
      const icon = stacked("fa:fa-user")
      const word = stacked("Pays")
      // The same marks, so a frame is named and a line said, joined or kept apart, as if the icon were a word.
      expect(parts(icon)).toEqual(parts(word))
      // And the icon drawn in each mark the word is drawn in, as often.
      const words = placed(word, (run) => run.text.includes("Pays"))
      expect(words).not.toEqual([])
      expect(placed(icon, (run) => run.inline?.svg === ICON_MARKUP)).toEqual(words)
    })
  }

  it("says a state diagram's line through a choice by its words alone, where the page draws an icon alone on one of its ways", () => {
    const entry = entryOf("state")
    const model = Result.getOrThrow(entry.grammar.decode(`stateDiagram-v2\n  state pick <<choice>>\n  Paid --> pick: fa:fa-user\n  pick --> Points: late`))
    const line = (options: Type.Drawing) => entry.type.draw(model, { ...options, room: 120 }).marks.filter((mark) => mark.of[0] === "transitions")
    const [drawn, bare] = [line(labelled), line({})]
    // Drawn with the icon before the second way's words, and said by those words, as with no page's icons.
    expect(drawn.flatMap((mark) => (mark.words === undefined ? [] : inlines(mark.words).map((inline) => inline.svg)))).toEqual([ICON_MARKUP])
    expect(drawn.map((mark) => mark.name)).toEqual(bare.map((mark) => mark.name))
    expect(drawn.find((mark) => mark.role === "line")?.name).toBe("late")
  })
})

describe("a C4 element's card", () => {
  const TEXT = `C4Context\n  System(s, "fa:fa-user Shop $$\\frac{a}{b}$$", "Sells $$\\frac{c}{d}$$")`
  const wordsOf = (picture: Picture.Picture) => picture.marks.filter((mark) => mark.role === "node-label" && mark.id.startsWith("node:s:"))

  it("sets the page's icons and formulas in its words, and grows to hold a tall formula, its words inside it", () => {
    const entry = entryOf("c4")
    const model = Result.getOrThrow(entry.grammar.decode(TEXT))
    const drawn = entry.type.draw(model, fixed)
    const bare = entry.type.draw(model)
    expect(wordsOf(drawn).flatMap((mark) => inlines(mark.words!).map((inline) => inline.svg))).toEqual([ICON_MARKUP, MATH_MARKUP, MATH_MARKUP])
    const card = (picture: Picture.Picture) => Mark.bounds(picture.marks.find((mark) => mark.id === "node:s")!)
    expect(card(drawn).height).toBeGreaterThan(card(bare).height)
    for (const mark of wordsOf(drawn)) {
      const words = Mark.bounds(mark)
      expect(words.y, mark.id).toBeGreaterThanOrEqual(card(drawn).y)
      expect(words.y + words.height, mark.id).toBeLessThanOrEqual(card(drawn).y + card(drawn).height)
    }
    expect(Picture.problems(drawn).filter((problem) => problem.severity === "error")).toEqual([])
  })
})

/** Each type's text of a line from one part to another, with the label given, or none. */
const LINES: ReadonlyArray<readonly [name: string, written: (label: string | undefined) => string]> = [
  ["block", (label) => `block-beta\n  a b\n  a ${label === undefined ? "-->" : `-- "${label}" -->`} b`],
  ["agentflow", (label) => `agentflow-beta LR\n  a["Paid"]\n  b["Points"]\n  a ${label === undefined ? "-->" : `-- ${label} -->`} b`],
  ["c4", (label) => `C4Context\n  Person(a, "Ann")\n  System(s, "Shop")\n  Rel(a, s, "${label ?? ""}")`],
  ["architecture", (label) => `architecture-beta\n  service a(disk)[Paid]\n  service b(disk)[Points]\n  a:R ${label === undefined ? "--" : `-[${label}]-`} L:b`],
  ["state", (label) => `stateDiagram-v2\n  Paid --> Points${label === undefined ? "" : `: ${label}`}`],
  ["flowchart", (label) => `flowchart LR\n  a[Paid] ${label === undefined ? "-->" : `-->|${label}|`} b[Points]`],
  ["usecase", (label) => `usecase-beta\nactor Paid\nPoints\nPaid ${label === undefined ? "-->" : `-- "${label}" -->`} Points`],
  ["swimlane", (label) => `swimlane-beta LR\n  subgraph One\n    a[Paid]\n  end\n  subgraph Two\n    b[Points]\n  end\n  a ${label === undefined ? "-->" : `-->|${label}|`} b`]
]

describe("a line's label of an icon the page gives no drawing for", () => {
  /** What a type says for the text written, everywhere it says it: its title, the picture's, its words, and each mark's name and title. */
  const saidOf = (entry: ReturnType<typeof entryOf>, text: string): ReadonlyArray<string> => {
    const model = Result.getOrThrow(entry.grammar.decode(text))
    const picture = entry.type.draw(model)
    return [entry.type.title(model), entry.type.describe(model), picture.title ?? "", picture.description ?? "", ...picture.marks.flatMap((mark) => [mark.name ?? "", mark.title ?? ""])]
  }

  for (const [name, written] of LINES) {
    it(`is no label on ${name}'s line, with no room kept for it, and words beside one are those words alone`, () => {
      const entry = entryOf(name)
      // The marks as drawn, without what a screen reader calls each.
      const marksOf = (label?: string): ReadonlyArray<Omit<Mark.Mark, "name">> =>
        entry.type.draw(Result.getOrThrow(entry.grammar.decode(written(label)))).marks.map(({ name: _name, ...mark }) => mark)
      expect(marksOf("fa:fa-box")).toEqual(marksOf(undefined))
      expect(marksOf("fa:fa-box ships")).toEqual(marksOf("ships"))
    })

    it(`is said on ${name}'s line as no label, and words beside one as those words alone`, () => {
      const entry = entryOf(name)
      expect(saidOf(entry, written("fa:fa-box"))).toEqual(saidOf(entry, written(undefined)))
      expect(saidOf(entry, written("fa:fa-box ships"))).toEqual(saidOf(entry, written("ships")))
    })
  }
})

describe("a line's label of an icon the page draws", () => {
  for (const [name, written] of LINES) {
    // A type that lays its lines out with Arrange gives it the page's icons, or the layout keeps no room for one alone.
    it(`is drawn on ${name}'s line in a pill of its own, alone or beside words`, () => {
      const entry = entryOf(name)
      for (const [label, words] of [["fa:fa-box", ""], ["fa:fa-box ships", " ships"]] as const) {
        const pills = entry.type.draw(Result.getOrThrow(entry.grammar.decode(written(label))), fixed).marks.filter((mark) => mark.role === "label")
        const runs = pills.map((pill) => pill.words === undefined ? [] : [inlines(pill.words).map((inline) => inline.svg), pill.words.lines.flatMap((line) => line.runs.flatMap((run) => (run.inline === undefined ? [run.text] : []))).join("")])
        expect(runs, `${name}: ${label}`).toEqual([[[ICON_MARKUP], words]])
      }
    })
  }
})

describe("a requirement's fields and a gantt chart's sections, which Pele draws an icon's name in as words", () => {
  /** An icon in each field of a requirement and an element, and in a gantt chart's section. */
  const TEXTS = {
    requirement: `requirementDiagram\n\nrequirement "fa:fa-box Pay" {\n    id: "fa:fa-box 1"\n    text: "fa:fa-box the text"\n    risk: high\n    verifymethod: test\n}\nelement "fa:fa-box Till" {\n    type: "fa:fa-box sim"\n    docref: "fa:fa-box ref"\n}\n"fa:fa-box Till" - satisfies -> "fa:fa-box Pay"`,
    gantt: `gantt\n  dateFormat YYYY-MM-DD\n  section fa:fa-box Build\n  Task :a1, 2024-01-01, 3d`
  }

  it("leave out an icon the page gives no drawing for, in what they draw and in all they say, as a label does", () => {
    for (const [name, text] of Object.entries(TEXTS)) {
      const entry = entryOf(name)
      const model = Result.getOrThrow(entry.grammar.decode(text))
      const picture = entry.type.draw(model)
      const drawn = picture.marks.flatMap((mark) => (mark.words === undefined ? [] : mark.words.lines.flatMap((line) => line.runs.map((run) => run.text))))
      expect(drawn.join(" "), name).toMatch(/\bBuild\b|\bthe text\b/)
      expect(drawn.filter((words) => words.includes("fa:")), name).toEqual([])
      const said = [entry.type.title(model), entry.type.describe(model), picture.title ?? "", picture.description ?? "", ...picture.marks.flatMap((mark) => [mark.name ?? "", mark.title ?? ""])]
      expect(said.filter((words) => words.includes("fa:")), name).toEqual([])
    }
  })

  it("draw a requirement's field of an icon alone as no field, as an empty one, and wrap its text by the words left", () => {
    const entry = entryOf("requirement")
    const drawn = (requirement: string, element: string) => {
      const picture = entry.type.draw(Result.getOrThrow(entry.grammar.decode(`requirementDiagram\n\nrequirement Pay {\n${requirement}    risk: high\n}\nelement Till {\n${element}}`)))
      return { ...picture, words: picture.marks.flatMap((mark) => (mark.role === "node-row" && mark.words !== undefined ? [mark.words.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" / ")] : [])) }
    }
    const alone = drawn(`    id: "fa:fa-box"\n    text: "fa:fa-box"\n`, `    type: "fa:fa-box"\n    docref: "fa:fa-box"\n`)
    expect(alone.words).toEqual(["Risk", "High"])
    expect(alone).toEqual(drawn("", ""))
    // 39 characters, which fit on one line of 44 and don't with the icon's name before them.
    const words = "Every till pays by card or cash in hand"
    expect(drawn(`    text: "fa:fa-box ${words}"\n`, "")).toEqual(drawn(`    text: "${words}"\n`, ""))
    expect(drawn(`    text: "${words}"\n`, "").words).toEqual(["Text", words, "Risk", "High"])
  })
})

describe("a sequence note of an icon the page gives no drawing for", () => {
  /** Two messages, with a note over the first's sender between them of the text given, or none. */
  const written = (note?: string) =>
    Result.getOrThrow(Mermaid.Sequence.decode(`sequenceDiagram\n  Alice->>Bob: Pay${note === undefined ? "" : `\n  Note over Alice: ${note}`}\n  Bob-->>Alice: Paid`))
  /** A picture with no mark's place in the model, which a note moves for the marks after it. */
  const placed = (picture: Mark.Picture) => ({ ...picture, marks: picture.marks.map(({ of: _of, ...mark }) => mark) })
  const notes = (picture: Mark.Picture) => picture.marks.filter((mark) => mark.role === "note")

  it("is no note, drawn or said, and takes no room, as a line's label of one draws no pill, wide and in a narrow room", () => {
    for (const room of [undefined, 160]) expect(placed(Sequence.type.draw(written("fa:fa-box"), { room }))).toEqual(placed(Sequence.type.draw(written(), { room })))
    expect(Sequence.type.describe(written("fa:fa-box"))).toBe(Sequence.type.describe(written()))
  })

  it("is drawn where the page has the icon, and beside words is a note of those words alone", () => {
    expect(notes(Sequence.type.draw(written("fa:fa-box"), fixed)).length).toBe(1)
    const [beside, alone] = [written("fa:fa-box ships"), written("ships")].map((model) => notes(Sequence.type.draw(model)).map(({ id: _id, ...mark }) => mark))
    expect(beside).toEqual(alone)
    expect(beside?.length).toBe(1)
  })
})

describe("a kanban's and a mind map's own icons", () => {
  const boxOf = (mark: Mark.Mark) => {
    if (mark.shape.type !== "text" && mark.shape.type !== "box") throw new Error(mark.id)
    return mark.shape
  }
  const apart = (a: Mark.Mark, b: Mark.Mark): boolean => {
    const [p, q] = [boxOf(a), boxOf(b)]
    return p.x + p.width <= q.x + 0.01 || q.x + q.width <= p.x + 0.01 || p.y + p.height <= q.y + 0.01 || q.y + q.height <= p.y + 0.01
  }
  const TEXTS = {
    mindmap: `mindmap\n  Root\n    Origins\n    ::icon(fa fa-book)\n      Long history\n    Research`,
    kanban: `kanban\n  Todo\n    ::icon(fa fa-list)\n    a[Write the docs for a label that wraps]\n    ::icon(fa fa-pen)`
  }

  it("take room only where the page has the icon, and sit beside the words, never on them", () => {
    for (const [name, text] of Object.entries(TEXTS)) {
      const entry = entryOf(name)
      const model = Result.getOrThrow(entry.grammar.decode(text))
      // `paths` has only fa:fa-user, so neither type's icons: drawn as if the model named none.
      expect(Svg.render(entry.type.draw(model, { icons: paths })), name).toBe(Svg.render(entry.type.draw(model)))
    }
    // The fixed test icons resolve any name.
    for (const [name, text] of Object.entries(TEXTS)) {
      const entry = entryOf(name)
      const drawn = entry.type.draw(Result.getOrThrow(entry.grammar.decode(text)), fixed)
      const icons = drawn.marks.filter((mark) => mark.role.endsWith("icon"))
      expect(icons.length, name).toBe(name === "kanban" ? 2 : 1)
      const words = drawn.marks.filter((mark) => mark.words !== undefined && !mark.role.endsWith("icon"))
      for (const icon of icons) for (const other of words) expect(apart(icon, other), `${name}: ${icon.id} on ${other.id}`).toBe(true)
      expect(Picture.problems(drawn).filter((problem) => problem.severity === "error"), name).toEqual([])
    }
  })

  it("grow a mind map's node by the icon and its gap", () => {
    const entry = entryOf("mindmap")
    const model = Result.getOrThrow(entry.grammar.decode(TEXTS.mindmap))
    const width = (options: Type.Drawing) => boxOf(entry.type.draw(model, options).marks.find((mark) => mark.id === "node:Origins")!).width
    expect(width(fixed) - width({})).toBe(Math.round(14 * 1.25) + 6)
  })
})

describe("a class's member rows", () => {
  const TEXT = `classDiagram\n  class Shape {\n    +fa:fa-user owner\n    +area $$\\frac12$$ of it\n    +name String\n  }`
  const rowsOf = (picture: Picture.Picture) => picture.marks.filter((mark) => mark.role === "node-row")
  const boxOf = (mark: Mark.Mark) => (mark.shape.type === "text" ? mark.shape : { x: 0, y: 0, width: 0, height: 0 })

  it("set the page's icons and formulas, and a row grows to a tall formula and the box with it", () => {
    const entry = entryOf("class")
    const model = Result.getOrThrow(entry.grammar.decode(TEXT))
    const drawn = entry.type.draw(model, fixed)
    const bare = entry.type.draw(model)
    expect(rowsOf(drawn).flatMap((mark) => inlines(mark.words!).map((inline) => inline.svg))).toEqual([ICON_MARKUP, MATH_MARKUP])
    const [owner, area, name] = rowsOf(drawn).map(boxOf)
    const [, plainArea] = rowsOf(bare).map(boxOf)
    // A member's row is 20 tall, and a row with an icon no taller than its words is as tall as one with none.
    expect([owner!.height, name!.height]).toEqual([20, 20])
    expect(area!.height).toBeGreaterThan(plainArea!.height)
    expect(area!.height).toBeGreaterThanOrEqual(34)
    expect(name!.y).toBe(area!.y + area!.height)
    const node = (picture: Picture.Picture) => Mark.bounds(picture.marks.find((mark) => mark.id === "node:Shape")!)
    expect(node(drawn).height - node(bare).height).toBeCloseTo(area!.height - plainArea!.height, 6)
    expect(node(drawn).y + node(drawn).height).toBeGreaterThanOrEqual(name!.y + name!.height)
    expect(Picture.problems(drawn).filter((problem) => problem.severity === "error")).toEqual([])
  })
})

describe("a line's label with a page's icons and formulas", () => {
  /** A formula as wide as a long sentence, so a line sized by the label's text would be far too short. */
  const wide: Type.Drawing = { ...fixed, math: () => ({ svg: MATH_MARKUP, width: 220, height: 16 }) }
  const TEXTS = {
    flowchart: `flowchart LR\n  A -->|"fa:fa-user go $$x$$"| B\n  B --> C`,
    state: `stateDiagram-v2\n  A --> B: fa:fa-user go $$x$$\n  B --> C`
  }

  it("takes the room its words do in the layout, not its text's, so it sits between the boxes it joins", () => {
    for (const [name, text] of Object.entries(TEXTS)) {
      const entry = entryOf(name)
      const drawn = entry.type.draw(Result.getOrThrow(entry.grammar.decode(text)), wide)
      const box = (id: string) => Mark.bounds(drawn.marks.find((mark) => mark.id === id)!)
      const pill = drawn.marks.find((mark) => mark.role === "label")!
      const [a, b, p] = [box("node:A"), box("node:B"), Mark.bounds(pill)]
      // The formula alone runs past the flow's 200, so it takes a line of its own, under the icon and "go".
      expect(p.width, name).toBeGreaterThan(220)
      // Across for the flowchart, down for the state diagram: the pill fits in the gap the layout left.
      const gap = name === "flowchart" ? b.x - (a.x + a.width) : b.y - (a.y + a.height)
      expect(gap, name).toBeGreaterThanOrEqual(name === "flowchart" ? p.width : p.height)
      for (const node of [a, b]) {
        const apart = p.x + p.width <= node.x || node.x + node.width <= p.x || p.y + p.height <= node.y || node.y + node.height <= p.y
        expect(apart, `${name}: the label on a node`).toBe(true)
      }
      expect(Picture.problems(drawn).filter((problem) => problem.severity === "error"), name).toEqual([])
    }
  })

  it("leaves every label the page's icons and formulas don't touch where its text puts it", () => {
    const entry = entryOf("flowchart")
    const model = Result.getOrThrow(entry.grammar.decode(`flowchart LR\n  A -->|"plain words"| B\n  B -->|"more words"| C`))
    expect(Svg.render(entry.type.draw(model, fixed))).toBe(Svg.render(entry.type.draw(model)))
  })
})

const innerHtmlOf = (mark: Mark.Mark) =>
  Effect.gen(function*() {
    const Page = Html.component({ name: "ResolveMark", model: Schema.Null, message: Schema.Never }).make({
      init: () => null,
      update: ($) => $.model,
      view: (h) => h.el("svg").children(Marks.toView(Paint.mark(mark), h))
    })
    const s = yield* HtmlScene.make(Page, {})
    return Locator.elements(s.root)
      .filter((node) => node.props?.["innerHTML"] !== undefined)
      .map((node) => [node.tag, node.attrs?.["class"], node.props?.["innerHTML"], node.children?.length ?? 0] as const)
  })

describe("the board with resolvers", () => {
  it.effect("sets a resolver's markup as the inner HTML of its group, and of nothing else", () =>
    Effect.gen(function*() {
      const words = Picture.words("fa:fa-user Alice $$x$$", { size: 16, ...fixed })
      const label: Mark.Mark = { id: "label", role: "node-label", of: [], shape: { type: "text", x: 0, y: 0, width: 200, height: words.height }, fill: "fg", words }
      expect(yield* innerHtmlOf(label)).toEqual([
        ["g", "ed-trusted", ICON_MARKUP, 0],
        ["g", "ed-trusted", MATH_MARKUP, 0]
      ])
    }))
})

describe("the board with resolvers, from what a source writes", () => {
  const markOf = (words: Mark.Words): Mark.Mark => ({
    id: "label",
    role: "node-label",
    of: ["label"],
    shape: { type: "text", x: 0, y: 0, width: 200, height: words.height },
    fill: "fg",
    words
  })

  it.effect("puts a resolver's markup in through innerHTML on its group, as the SVG string writes it", () =>
    Effect.gen(function*() {
      const words = Picture.words("fa:fa-user $$x$$", { size: 16, ...fixed })
      expect((yield* innerHtmlOf(markOf(words))).map((row) => row[2])).toEqual([ICON_MARKUP, MATH_MARKUP])
    }))

  it.effect("sets no markup for a source's own text, a path icon or an icon nobody resolved", () =>
    Effect.gen(function*() {
      for (const words of [
        Picture.words("<script>alert(1)</script> $$x$$", { size: 16, ...echoes }),
        Picture.words("fa:fa-user Alice", { size: 16, icons: paths }),
        Picture.words("fa:fa-ghost <b>bold</b>", { size: 16 })
      ]) {
        expect(yield* innerHtmlOf(markOf(words))).toEqual([])
      }
    }))
})
