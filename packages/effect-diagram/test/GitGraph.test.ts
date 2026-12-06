import { describe, expect, it } from "@effect/vitest"
import * as Agent from "effect-diagram/Agent"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { GitGraph, Model as GitGraphModel, plan } from "effect-diagram/types/gitgraph"
import type { Model_ as Model } from "effect-diagram/types/gitgraph"
import { drawable } from "effect-diagram/types/gitgraph/draw"
import { mermaid } from "effect-diagram/types/gitgraph/mermaid"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import docs from "./corpus/git-docs.json" with { type: "json" }

const isModel = Schema.is(GitGraphModel)
const readAll = (text: string) => {
  const r = Mermaid.read([mermaid])(text)
  if (Result.isSuccess(r)) return { model: r.success.model, problems: r.success.problems }
  return { model: undefined, problems: "problems" in r.failure.reason ? r.failure.reason.problems : [] }
}
const read = (text: string): Model => {
  const { model, problems } = readAll(text)
  if (!isModel(model)) throw new Error(problems.map((p) => p.message).join("; "))
  return model
}
const draw = (model: Model, width?: number, layout?: Diagram.DrawOptions["layout"]) =>
  Effect.runSync(Diagram.draw(GitGraph)(model, { width, layout }).pipe(Effect.provide(Testing.fixedText())))
const mark = (scene: Scene.Scene, id: string) => scene.marks.find((m) => m.id === id)
const box = (scene: Scene.Scene, id: string) => {
  const m = mark(scene, id)
  if (m === undefined) throw new Error(`no mark ${id}`)
  return Scene.bounds([m])
}
const codes = (problems: ReadonlyArray<{ readonly code: string }>) => problems.map((p) => p.code)
const corpus: ReadonlyArray<string> = docs
const served = Layer.merge(Agent.refs(), Diagram.types([mermaid]))
const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter((l) => l !== "" && l !== "---")

describe("GitGraph", () => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(GitGraph)
      expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the corpus law holds on Mermaid's 35 examples", () =>
    Effect.gen(function*() {
      const result = yield* Testing.corpus(mermaid, corpus.map((text, i) => ({ name: `git-docs #${i}`, text })))
      expect([result.ok, result.held, result.total]).toEqual([true, 35, 35])
    }))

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

  it("renames main for mainBranchName, and sorts lanes by order, mainBranchOrder, then Mermaid's 0.1, 0.2", () => {
    const metro = read(corpus[14] ?? "")
    expect(metro.branches[0]).toEqual({ id: "MetroLine1" })
    expect(metro.commits.filter((c) => c.branch === "MetroLine1").length).toBe(10)
    expect(plan(read(corpus[16] ?? "")).lanes).toEqual(["test2", "test3", "test4", "main", "test1"])
    expect(plan(read(corpus[15] ?? "")).lanes).toEqual(["main", "test3", "test2", "test1"])
  })

  it("keeps a Mermaid id that is no id as a label, a repeated one as a second commit, a slashed name as a name", () => {
    const eleven = read(corpus[11] ?? "")
    expect(eleven.commits[0]).toEqual({ id: "feat-api-...", label: "feat(api): ...", branch: "main" })
    const bostons = read(corpus[14] ?? "").commits.filter((c) => (c.label ?? c.id) === "Boston")
    expect(bostons.map((c) => c.id)).toEqual(["Boston", "Boston-2"])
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
      expect(problems.find((p) => p.severity === "error")?.span?.line).toBe(2)
    }
    const r = readAll(
      "---\nconfig:\n  gitGraph:\n    rotateCommitLabel: true\n    showBranches: false\n---\ngitGraph\n  commit"
    )
    expect([isModel(r.model) ? r.model.showBranches : undefined, r.problems.map((p) => p.message)]).toEqual([
      false,
      ["front matter config.gitGraph.rotateCommitLabel is not kept"]
    ])
  })

  it("writes each branch right after the commit it starts from, quoting what Mermaid cannot hold bare", () => {
    const m: Model = {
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
    const written = Mermaid.write(mermaid)(m)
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
    const m: Model = {
      branches: [{ id: "main" }, { id: "b", from: "main", at: 2 }],
      commits: [
        { id: "a", branch: "main" },
        { id: "c", branch: "b" },
        { id: "d", branch: "main", merge: "main" },
        { branch: "main", pick: "d" },
        { branch: "b", pick: "a", parent: "c" }
      ]
    }
    const found = drawable.lint?.flatMap((l) => l(m)) ?? []
    expect(found.map((p) => [p.code, p.at])).toEqual([
      ["gitGraph/refused", "/branches/b/at"],
      ["gitGraph/refused", "/commits/d/merge"],
      ["gitGraph/refused", "/commits/#3/pick"],
      ["gitGraph/refused", "/commits/#4/parent"]
    ])
  })

  it.effect("says a checkout of a branch never made and a commit id used twice, in check and in problems", () =>
    Effect.gen(function*() {
      const unmade = "gitGraph\n  commit\n  checkout zz\n  checkout main\n  commit"
      const said = readAll(unmade).problems
      expect(said.map((p) => [p.code, p.severity, p.span?.line])).toEqual([["gitGraph/refused", "warning", 3]])
      const twice = "gitGraph\n  commit id: \"a\"\n  branch b\n  commit id: \"a\""
      expect(Diagram.problems(GitGraph)(read(twice)).map((p) => [p.code, p.severity, p.at, p.fix])).toEqual([
        ["gitGraph/same-id", "warning", "/commits/a-2", [{ op: "remove", path: "/commits/a-2/label" }]]
      ])
      for (const [text, code] of [[unmade, "gitGraph/refused"], [twice, "gitGraph/same-id"]] as const) {
        const checked = yield* Agent.check({ diagram: text }).pipe(Effect.provide(served))
        expect([checked.ok, codes(checked.problems)]).toEqual([true, [code]])
      }
      // A checkout of the main branch's own name, and a name a commit is then made on, say nothing more.
      expect(readAll(corpus[14] ?? "").problems.filter((p) => p.severity !== "info")).toEqual([])
      expect(codes(readAll("gitGraph\n  commit\n  checkout zz\n  commit").problems)).toEqual(["dangling-ref"])
    }))

  it("checks out the main branch by its own name, renamed or not, with nothing after, as Mermaid does; refuses others", () => {
    const front = (name: string) => `---\nconfig:\n  gitGraph:\n    mainBranchName: ${name}\n---\n`
    const said = (text: string) =>
      readAll(text).problems.flatMap((p) => p.severity === "info" ? [] : [[p.code, p.span?.line]])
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

  const inputs = corpus.map(read)

  it("draws every docs example inside 390, 768 and 1440 px with no text under 12 px and no overlap", () => {
    for (const m of inputs) {
      for (const width of [390, 768, 1440]) {
        const { scene, problems } = draw(m, width)
        expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(width)
        if (scene.marks.some((k) => k._tag === "Text")) expect(scene.fit.smallestText).toBeGreaterThanOrEqual(12)
        expect(problems.filter((p) => p.code === "scrolls" || p.code === "overlap")).toEqual([])
        expect(Scene.lint(scene).filter((p) => p.code !== "small-target")).toEqual([])
      }
    }
  })

  it("re-forms at 390 px as a rail: a row per commit, words at the right, branch names at their tips, and says so", () => {
    const m = inputs[9] ?? { branches: [], commits: [] }
    const { scene, problems } = draw(m, 390)
    expect([scene.fit.form, codes(problems)]).toEqual(["narrow", ["form-changed"]])
    const dots = m.commits.map((_, i) => box(scene, `commits/${plan(m).keys[i]}/dot`))
    expect(dots.every((d, i) => i === 0 || d.y > (dots[i - 1]?.y ?? 0))).toBe(true)
    const lanes = Math.max(...dots.map((d) => d.x + d.width))
    expect(box(scene, "commits/ZERO/label").x).toBeGreaterThan(lanes)
    expect(box(scene, "commits/TWO/chip/0").x).toBeGreaterThan(lanes)
    expect(mark(scene, "commits/TWO/chip/0")).toMatchObject({ part: "branches/main", lines: ["main"] })
    const bt = draw({ ...m, layout: { direction: "BT" } }, 390).scene
    expect(box(bt, "commits/ZERO/dot").y).toBeGreaterThan(box(bt, "commits/C/dot").y)
  })

  it("wraps a label on the rail to the room its lanes and chips leave: git-gitflow with the post's messages fits", () => {
    const [release, hotfix] = ["release-1.2", "hotfix-1.2.1"]
    const flow: Model = {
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
      const { scene, problems } = draw(flow, width)
      expect([scene.fit.form, problems.filter((p) => p.code === "scrolls")]).toEqual(["narrow", []])
      expect(scene.width).toBeLessThanOrEqual(width)
      const label = mark(scene, "commits/abbe5d6/label")
      const lines = label?._tag === "Text" ? label.lines : []
      expect([lines.length > 1, lines.join(" ")]).toEqual([true, "abbe5d6 Fixed severe production problem"])
    }
  })

  it("shares columns for parallelCommits in the wide form only, and hides names and labels when told", () => {
    const m = inputs[13] ?? { branches: [], commits: [] }
    const x = (s: Scene.Scene, i: number) => box(s, `commits/${plan(m).keys[i]}/dot`).x
    const together = draw({ ...m, parallelCommits: true }, 1440).scene
    expect(x(together, 2)).toBe(x(together, 4))
    expect(x(draw(m, 1440).scene, 2)).toBeLessThan(x(draw(m, 1440).scene, 4))
    expect(together.marks.filter((k) => k._tag === "Text")).toEqual([])
    const shown = draw({ ...m, showBranches: true, showCommitLabel: true }, 1440).scene
    expect(mark(shown, "branches/hotfix/name")).toBeDefined()
    expect(mark(shown, "commits/ash/label")).toBeDefined()
  })

  it("sorts lanes by an Order rule, sets them apart by a Gap rule, and reports a rule it does not honour", () => {
    const m = inputs[9] ?? { branches: [], commits: [] }
    const y = (s: Scene.Scene, id: string) => box(s, `branches/${id}/name`).y
    const plain = draw(m, 1440).scene
    expect(y(plain, "main")).toBeLessThan(y(plain, "release"))
    const ordered = draw(m, 1440, { rules: [{ _tag: "Order", targets: ["release", "main"] }] }).scene
    expect(y(ordered, "release")).toBeLessThan(y(ordered, "main"))
    const gapped = draw(m, 1440, { rules: [{ _tag: "Gap", from: "main", to: "develop", axis: "y", min: 120 }] })
    expect(y(gapped.scene, "develop") - y(gapped.scene, "main")).toBeCloseTo(120, 0)
    const pinned = draw(m, 1440, { rules: [{ _tag: "Pin", part: "A", x: 0 }] })
    expect(pinned.problems.filter((p) => p.code === "unhonored").map((p) => p.at)).toEqual(["/layout/rules/0"])
  })

  it("draws a merge as a ring, a reversal crossed, a highlight square, and a pick's line from what it copies", () => {
    const metro = draw(inputs[14] ?? { branches: [], commits: [] }, 1440).scene
    expect(mark(metro, "commits/Denver/dot")?._tag).toBe("Rect")
    expect(mark(metro, "commits/SanFrancisco/cross/1")).toBeDefined()
    expect(mark(metro, "commits/#12/dot")).toMatchObject({ _tag: "Rect", radius: 6, paint: { fill: "canvas" } })
    expect(mark(metro, "commits/#12/chip/0")).toMatchObject({ lines: ["MY JUNCTION"] })
    const nine = draw(inputs[9] ?? { branches: [], commits: [] }, 1440).scene
    expect(mark(nine, "commits/#6/from/1")).toBeDefined()
    expect(mark(nine, "commits/#6/chip/0")).toMatchObject({ lines: ["cherry-pick:MERGE|parent:B"] })
  })

  it("paints by the look's rules: a commit's dot and words, a branch's lane, a commit hidden; an icon is unhonored", () => {
    const m = read(
      "gitGraph\n  commit id: \"a\"\n  branch dev\n  commit id: \"b\"\n  checkout main\n  merge dev id: \"c\""
    )
    const { scene, problems } = draw({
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
    expect([paint("commits/b/dot")?.fill, paint("commits/b/label")?.fill, paint("branches/dev/lane")]).toEqual([
      "danger",
      "danger",
      expect.objectContaining({ stroke: "danger", dash: [2, 2] })
    ])
    expect(scene.marks.filter((k) => k.part === "commits/c")).toEqual([])
    expect(problems.filter((p) => p.code === "unhonored").map((p) => p.at)).toEqual(["/look/rules/0/set/icon"])
  })

  it("draws the same through the Schema-free drawable and the type, problems included", () => {
    const m = inputs[9] ?? { branches: [], commits: [] }
    const free = Effect.runSync(Diagram.draw(drawable)(m, { width: 390 }).pipe(Effect.provide(Testing.fixedText())))
    expect(free).toEqual(draw(m, 390))
  })

  it("keeps branch declaration order past the 10th branch when order is omitted", () => {
    const names = ["main", ...Array.from({ length: 12 }, (_, i) => `b${i + 1}`)]
    const m: Model = {
      branches: names.map((id, i) => (i === 0 ? { id } : { id, from: "main" })),
      commits: [{ id: "c0", branch: "main" }]
    }
    expect(plan(m).lanes).toEqual(names)
  })
})
