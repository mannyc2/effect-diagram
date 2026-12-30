import * as Diagram from "@effect-diagram/core/Diagram"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { GitGraph, plan } from "@effect-diagram/types/types/gitgraph"
import { drawable } from "@effect-diagram/types/types/gitgraph/draw"
import { mermaid } from "@effect-diagram/types/types/gitgraph/mermaid"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import docs from "../../effect-diagram/test/corpus/git-docs.json" with { type: "json" }
import { isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(GitGraph, mermaid)
const reading = td.reading()
const readAll = reading.all
const read = (text: string): GitGraph => reading.succeed(text).model
const write = td.writing().succeed
const draw = (model: GitGraph, width?: number, layout?: Diagram.DrawOptions["layout"]) =>
  td.drawing().succeedEffect(model, { width, layout })
const laws = td.laws()
const mark = (scene: Scene.Scene, id: string) => Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.id === id))
const { box, codes, lines } = TestDiagram.Asserts
const corpus: ReadonlyArray<string> = docs

const inputs = Array.map(corpus, read)

layer(Testing.TestTextMetrics.layer())("GitGraph", (it) => {
  it.effect("passes every law", () => laws.verifyEffect())

  it.effect("the corpus law holds on Mermaid's 35 examples", () => laws.verifyCorpusEffect(docs, "git-docs", 35))

  it("replays branches as Mermaid does: from the head checked out, at 0 where the parent starts, `at` kept if not the default", () => {
    const m = read(
      "gitGraph\n  commit id: \"a\"\n  branch dev\n  checkout main\n  commit id: \"b\"\n  checkout dev\n  commit id: \"c\""
    )
    expect(m.branches).toEqual([{ id: "main" }, { id: "dev", from: "main", at: 1 }])
    expect(plan(m).parents).toEqual([[], [0], [0]])
    const nine = read(corpus[9] ?? "")
    expect(nine.branches).toEqual([{ id: "main" }, { id: "develop", from: "main", at: 1 }, {
      id: "release",
      from: "develop"
    }])
    expect(plan(nine).parents[1]).toEqual([0])
    expect(read("gitGraph\n  branch root\n  commit").branches[1]).toEqual({ id: "root" })
  })

  it.effect("draws a graph of nothing as an empty sheet that has a size", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({ branches: [], commits: [] }, 390)
      expect(scene.marks).toEqual([])
      // The narrow margin on each side, 16 px.
      expect([scene.width, scene.height]).toEqual([32, 32])
    }))

  it("renames main for mainBranchName, and sorts lanes by order, mainBranchOrder, then Mermaid's 0.1, 0.2", () => {
    const metro = read(corpus[14] ?? "")
    expect(metro.branches[0]).toEqual({ id: "MetroLine1" })
    expect(Array.filter(metro.commits, (c) => c.branch === "MetroLine1").length).toBe(10)
    expect(plan(read(corpus[16] ?? "")).lanes).toEqual(["test2", "test3", "test4", "main", "test1"])
    expect(plan(read(corpus[15] ?? "")).lanes).toEqual(["main", "test3", "test2", "test1"])
  })

  it("keeps a Mermaid id that is no id as a label, a repeated one as a second commit, a slashed name as a name", () => {
    const eleven = read(corpus[11] ?? "")
    expect(eleven.commits[0]).toEqual({ id: "feat-api-...", label: "feat(api): ...", branch: "main" })
    const bostons = Array.filter(read(corpus[14] ?? "").commits, (c) => (c.label ?? c.id) === "Boston")
    expect(Array.map(bostons, (c) => c.id)).toEqual(["Boston", "Boston-2"])
    const m = read("gitGraph\n  commit\n  branch \"feature/login\"\n  commit msg: \"Add the form\"")
    expect(m.branches[1]).toEqual({ id: "feature-login", name: "feature/login", from: "main" })
    expect(m.commits[1]).toEqual({ branch: "feature-login", message: "Add the form" })
  })

  it("reads a cherry-pick of a merge with its parent, a merge's id, tag and type, and the header's direction", () => {
    const nine = read(corpus[9] ?? "")
    expect(nine.commits[4]).toEqual({ id: "MERGE", branch: "main", merge: "develop" })
    expect(nine.commits[6]).toEqual({ branch: "release", pick: "MERGE", parent: "B" })
    expect(plan(nine).parents[6]).toEqual([1, 4])
    const m = read(
      "gitGraph BT:\n  commit\n  branch b\n  commit\n  checkout main\n  merge b id: \"m\" tag: \"v1\" type: REVERSE"
    )
    expect([m.layout?.direction, m.commits[2]]).toEqual(["BT", {
      id: "m",
      branch: "main",
      merge: "b",
      kind: "reverse",
      tags: ["v1"]
    }])
    expect(read(corpus[18] ?? "").layout?.direction).toBe("TB")
  })

  it("refuses a branch made twice, a word it cannot read, and a statement it does not know, at its line", () => {
    for (
      const text of [
        "gitGraph\n  branch main",
        "gitGraph\n  commit foo",
        "gitGraph\n  commit type: SIDEWAYS",
        "gitGraph\n  rebase"
      ]
    ) {
      const { model, problems } = readAll(text)
      expect(model).toBeUndefined()
      expect(Option.getOrUndefined(Array.findFirst(problems, (p) => p.severity === "error"))?.span?.line).toBe(2)
    }
    const r = readAll(
      "---\nconfig:\n  gitGraph:\n    rotateCommitLabel: true\n    showBranches: false\n---\ngitGraph\n  commit"
    )
    expect([td.isModel(r.model) ? r.model.showBranches : undefined, Array.map(r.problems, (p) => p.message)]).toEqual([
      false,
      ["front matter config.gitGraph.rotateCommitLabel is not kept"]
    ])
  })

  it("writes each branch right after the commit it starts from, quoting what Mermaid cannot hold bare", () => {
    const m: GitGraph = {
      branches: [{ id: "trunk", order: 1 }, { id: "dev", from: "trunk", at: 1 }, {
        id: "feat-x",
        name: "feat x",
        from: "dev"
      }],
      commits: [
        { id: "a", branch: "trunk" },
        { id: "b", branch: "trunk", tags: ["v\"1"] },
        { branch: "feat-x", message: "work" },
        { id: "c", branch: "dev", kind: "highlight" },
        { branch: "trunk", merge: "dev" }
      ]
    }
    const written = write(m)
    expect(lines(written.text)).toEqual([
      "config:",
      "gitGraph:",
      "mainBranchName: trunk",
      "mainBranchOrder: 1",
      "gitGraph",
      "commit id: \"a\"",
      "branch dev",
      "branch \"feat x\"",
      "checkout trunk",
      "commit id: \"b\" tag: \"v'1\"",
      "checkout \"feat x\"",
      "commit msg: \"work\"",
      "checkout dev",
      "commit id: \"c\" type: HIGHLIGHT",
      "checkout trunk",
      "merge dev"
    ])
    expect(codes(written.problems)).toEqual(["lossy"])
    expect({ ...read(written.text), commits: [] }).toEqual({ ...m, commits: [] })
  })

  it("says what Mermaid refuses: nothing to merge, a pick on its own branch, a start after its own first commit", () => {
    const m: GitGraph = {
      branches: [{ id: "main" }, { id: "b", from: "main", at: 2 }],
      commits: [
        { id: "a", branch: "main" },
        { id: "c", branch: "b" },
        { id: "d", branch: "main", merge: "main" },
        { branch: "main", pick: "d" },
        { branch: "b", pick: "a", parent: "c" }
      ]
    }
    const found = Array.flatMap(drawable.lint ?? [], (l) => l(m))
    expect(Array.map(found, (p) => [p.code, p.at])).toEqual([
      ["gitGraph/refused", "/branches/b/at"],
      ["gitGraph/refused", "/commits/d/merge"],
      ["gitGraph/refused", "/commits/#3/pick"],
      ["gitGraph/refused", "/commits/#4/parent"]
    ])
  })

  it("refuses a merge of a branch that has no commit yet and starts from the merge or a later commit", () => {
    const branches = [{ id: "main" }, { id: "dev", from: "main" }]
    const a = { id: "a", branch: "main" }
    const merge = { id: "m", branch: "main", merge: "dev" }
    const found = (m: GitGraph) => [plan(m).parents, Array.map(plan(m).problems, (p) => [p.code, p.at])]
    const refused = [["gitGraph/refused", "/commits/m/merge"]]
    // With no `at`, dev starts after all of main's commits: the last is the merge itself, then the one after it.
    expect(found({ branches, commits: [a, merge] })).toEqual([[[], [0]], refused])
    expect(found({ branches, commits: [a, merge, { id: "b", branch: "main" }] })).toEqual([[[], [0], [1]], refused])
    // On a branch from nothing, main's commit that dev starts from is new, and the merge takes it in.
    const other = [{ id: "x", branch: "other" }, { ...merge, branch: "other" }]
    expect(found({ branches: [...branches, { id: "other" }], commits: [a, ...other] })).toEqual([[[], [], [1, 0]], []])
  })

  it("says a checkout of a branch never made and a commit id used twice", () => {
    const unmade = "gitGraph\n  commit\n  checkout zz\n  checkout main\n  commit"
    const said = readAll(unmade).problems
    expect(Array.map(said, (p) => [p.code, p.severity, p.span?.line])).toEqual([["gitGraph/refused", "warning", 3]])
    const twice = "gitGraph\n  commit id: \"a\"\n  branch b\n  commit id: \"a\""
    expect(Array.map(Diagram.problems(GitGraph, read(twice)), (p) => [p.code, p.severity, p.at, p.fix])).toEqual([
      ["gitGraph/same-id", "warning", "/commits/a-2", [{ op: "remove", path: "/commits/a-2/label" }]]
    ])
    // A checkout of the main branch's own name, and a name a commit is then made on, say nothing more.
    expect(Array.filter(readAll(corpus[14] ?? "").problems, (p) => p.severity !== "info")).toEqual([])
    expect(codes(readAll("gitGraph\n  commit\n  checkout zz\n  commit").problems)).toEqual(["dangling-ref"])
  })

  it("checks out the main branch by its own name, renamed or not, with nothing after, as Mermaid does; refuses others", () => {
    const front = (name: string) => `---\nconfig:\n  gitGraph:\n    mainBranchName: ${name}\n---\n`
    const said = (text: string) =>
      Array.flatMap(readAll(text).problems, (p) => p.severity === "info" ? [] : [[p.code, p.span?.line]])
    const lines = "gitGraph\n  commit\n  branch dev\n  commit\n  checkout "
    expect(said(`${lines}main`)).toEqual([])
    expect(said(`${front("trunk")}${lines}trunk`)).toEqual([])
    expect(said(`%%{init: {"gitGraph": {"mainBranchName": "trunk"}}}%%\n${lines}trunk`)).toEqual([])
    expect(said(`${lines}trunk`)).toEqual([["gitGraph/refused", 5]])
    expect(said(`${front("trunk")}${lines}main`)).toEqual([["gitGraph/refused", 10]])
    expect(read(`${front("trunk")}${lines}trunk\n  commit id: "x"`).commits.at(-1)).toEqual({
      id: "x",
      branch: "trunk"
    })
  })

  it.effect("draws every docs example inside 390, 768 and 1440 px with no text under 12 px and no overlap", () =>
    Effect.gen(function*() {
      for (const m of inputs) {
        for (const width of [390, 768, 1440]) {
          const { scene, problems } = yield* draw(m, width)
          expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(width)
          if (Array.some(scene.marks, isText)) {
            expect(scene.fit.smallestText).toBeGreaterThanOrEqual(12)
          }
          expect(Array.filter(problems, (p) => p.code === "scrolls" || p.code === "overlap")).toEqual([])
          expect(Array.filter(Scene.lint(scene), (p) => p.code !== "small-target")).toEqual([])
        }
      }
    }))
})

layer(Testing.TestTextMetrics.layer())("GitGraph", (it) => {
  it.effect(
    "re-forms at 390 px as a rail: a row per commit, words at the right, branch names at their tips, and says so",
    () =>
      Effect.gen(function*() {
        const m = inputs[9] ?? { branches: [], commits: [] }
        const { scene, problems } = yield* draw(m, 390)
        expect([scene.fit.form, codes(problems)]).toEqual(["narrow", ["form-changed"]])
        const dots = Array.map(m.commits, (_, i) => box(scene, `commits/${plan(m).keys[i]}#dot`))
        expect(Array.every(dots, (d, i) => i === 0 || d.y > (dots[i - 1]?.y ?? 0))).toBe(true)
        const lanes = Number.ReducerMax.combineAll(Array.map(dots, (d) => d.x + d.width))
        expect(box(scene, "commits/ZERO#label").x).toBeGreaterThan(lanes)
        expect(box(scene, "commits/TWO#chip0").x).toBeGreaterThan(lanes)
        expect(mark(scene, "commits/TWO#chip0")).toMatchObject({ part: "branches/main", lines: ["main"] })
        const bt = (yield* draw({ ...m, layout: { direction: "BT" } }, 390)).scene
        expect(box(bt, "commits/ZERO#dot").y).toBeGreaterThan(box(bt, "commits/C#dot").y)
      })
  )

  it.effect("wraps a label on the rail to the room its lanes and chips leave: git-gitflow with the post's messages fits", () =>
    Effect.gen(function*() {
      const release = "release-1.2"
      const hotfix = "hotfix-1.2.1"
      const flow: GitGraph = {
        branches: [
          { id: "master", order: 0 },
          { id: hotfix, from: "master", order: 1 },
          {
            id: release,
            from: "develop",
            order: 2
          },
          { id: "develop", from: "master", order: 3 },
          { id: "myfeature", from: "develop", order: 4 }
        ],
        commits: [
          { branch: "master", tags: ["1.1.5"] },
          { id: "ea1b82a", branch: "develop" },
          { id: "05e9557", branch: "myfeature" },
          { branch: "develop", merge: "myfeature" },
          { id: "74d9424", branch: release, message: "Bumped version number to 1.2" },
          { branch: "master", merge: release, tags: ["1.2"] },
          { branch: "develop", merge: release },
          { id: "41e61bb", branch: hotfix, message: "Bumped version number to 1.2.1" },
          { id: "abbe5d6", branch: hotfix, message: "Fixed severe production problem" },
          { branch: "master", merge: hotfix, tags: ["1.2.1"] },
          { branch: "develop", merge: hotfix }
        ]
      }
      for (const width of [320, 390]) {
        const { scene, problems } = yield* draw(flow, width)
        expect([scene.fit.form, Array.filter(problems, (p) => p.code === "scrolls")]).toEqual(["narrow", []])
        expect(scene.width).toBeLessThanOrEqual(width)
        const label = mark(scene, "commits/abbe5d6#label")
        const lines = isText(label) ? label.lines : []
        expect([lines.length > 1, Array.join(lines, " ")]).toEqual([true, "abbe5d6 Fixed severe production problem"])
      }
    }))

  it.effect("shares columns for parallelCommits in the wide form only, and hides names and labels when told", () =>
    Effect.gen(function*() {
      const m = inputs[13] ?? { branches: [], commits: [] }
      const x = (s: Scene.Scene, i: number) => box(s, `commits/${plan(m).keys[i]}#dot`).x
      const together = (yield* draw({ ...m, parallelCommits: true }, 1440)).scene
      expect(x(together, 2)).toBe(x(together, 4))
      const apart = (yield* draw(m, 1440)).scene
      expect(x(apart, 2)).toBeLessThan(x(apart, 4))
      expect(Array.filter(together.marks, isText)).toEqual([])
      const shown = (yield* draw({ ...m, showBranches: true, showCommitLabel: true }, 1440)).scene
      expect(mark(shown, "branches/hotfix#name")).toBeDefined()
      expect(mark(shown, "commits/ash#label")).toBeDefined()
    }))

  it.effect("sorts lanes by an Order rule, sets them apart by a Gap rule, and reports a rule it does not honour", () =>
    Effect.gen(function*() {
      const m = inputs[9] ?? { branches: [], commits: [] }
      const y = (s: Scene.Scene, id: string) => box(s, `branches/${id}#name`).y
      const plain = (yield* draw(m, 1440)).scene
      expect(y(plain, "main")).toBeLessThan(y(plain, "release"))
      const ordered = (yield* draw(m, 1440, { rules: [{ _tag: "Order", targets: ["release", "main"] }] })).scene
      expect(y(ordered, "release")).toBeLessThan(y(ordered, "main"))
      const gapped = yield* draw(m, 1440, {
        rules: [{ _tag: "Gap", from: "main", to: "develop", axis: "y", min: 120 }]
      })
      expect(y(gapped.scene, "develop") - y(gapped.scene, "main")).toBeCloseTo(120, 0)
      const pinned = yield* draw(m, 1440, { rules: [{ _tag: "Pin", part: "A", x: 0 }] })
      expect(Array.map(Array.filter(pinned.problems, (p) => p.code === "unhonored"), (p) => p.at)).toEqual([
        "/layout/rules/0"
      ])
    }))

  it.effect("draws a merge as a ring, a reversal crossed, a highlight square, and a pick's line from what it copies", () =>
    Effect.gen(function*() {
      const metro = (yield* draw(inputs[14] ?? { branches: [], commits: [] }, 1440)).scene
      expect(mark(metro, "commits/Denver#dot")?._tag).toBe("Rect")
      expect(mark(metro, "commits/SanFrancisco#cross")).toBeDefined()
      expect(mark(metro, "commits/#12#dot")).toMatchObject({ _tag: "Rect", radius: 6, paint: { fill: "canvas" } })
      expect(mark(metro, "commits/#12#chip0")).toMatchObject({ lines: ["MY JUNCTION"] })
      const nine = (yield* draw(inputs[9] ?? { branches: [], commits: [] }, 1440)).scene
      expect(mark(nine, "commits/#6#from1")).toBeDefined()
      expect(mark(nine, "commits/#6#chip0")).toMatchObject({ lines: ["cherry-pick:MERGE|parent:B"] })
    }))

  it.effect(
    "paints by the look's rules: a commit's dot and words, a branch's lane, a commit hidden; an icon is unhonored",
    () =>
      Effect.gen(function*() {
        const m = read(
          "gitGraph\n  commit id: \"a\"\n  branch dev\n  commit id: \"b\"\n  checkout main\n  merge dev id: \"c\""
        )
        const { scene, problems } = yield* draw({
          ...m,
          look: {
            rules: [
              { when: { ids: ["b"] }, set: { fill: "danger", color: "danger", icon: "x" } },
              { when: { collection: "branches", ids: ["dev"] }, set: { stroke: "danger", dash: [2, 2] } },
              { when: { ids: ["c"] }, set: { hidden: true } }
            ]
          }
        }, 1440)
        const paint = (id: string) => mark(scene, id)?.paint
        expect([paint("commits/b#dot")?.fill, paint("commits/b#label")?.fill, paint("branches/dev#lane")]).toEqual([
          "danger",
          "danger",
          expect.objectContaining({ stroke: "danger", dash: [2, 2] })
        ])
        expect(Array.filter(scene.marks, (k) => k.part === "commits/c")).toEqual([])
        expect(Array.map(Array.filter(problems, (p) => p.code === "unhonored"), (p) => p.at)).toEqual([
          "/look/rules/0/set/icon"
        ])
      })
  )

  it.effect("draws the same through the Schema-free drawable and the type, problems included", () =>
    Effect.gen(function*() {
      const m = inputs[9] ?? { branches: [], commits: [] }
      const free = yield* Diagram.draw(drawable, m, { width: 390 })
      expect(free).toEqual(yield* draw(m, 390))
    }))

  it("keeps branch declaration order past the 10th branch when order is omitted", () => {
    const names = ["main", ...globalThis.Array.from({ length: 12 }, (_, i) => `b${i + 1}`)]
    const m: GitGraph = {
      branches: Array.map(names, (id, i) => (i === 0 ? { id } : { id, from: "main" })),
      commits: [{ id: "c0", branch: "main" }]
    }
    expect(plan(m).lanes).toEqual(names)
  })
})
