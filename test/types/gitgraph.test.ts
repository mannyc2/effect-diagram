import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Mark, Picture, Problem, Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { GitGraph as Types } from "effect-diagram/types"
import { corpus, encoded, wordsOnWords } from "../harness.ts"

const reader = Mermaid.GitGraph
const read = (text: string): Types.Model => Result.getOrThrow(reader.decode(text))

it("reports in the corpus only the duplicate id that example 14 has", () => {
  const warned = corpus("git").flatMap((text, index) => {
    const parsed = reader.decode(text)
    return Result.isSuccess(parsed) ? Types.type.check(parsed.success).map((problem) => `${index}: ${problem.code}`) : []
  })
  expect(warned).toEqual(["14: gitgraph-duplicate-id"])
})

describe("gitGraph", () => {
  const history = `gitGraph\n  commit id: "A"\n  branch dev\n  commit id: "B" tag: "v1"\n  checkout main\n  commit id: "C" type: HIGHLIGHT\n  merge dev id: "M"\n  branch fix\n  commit id: "D" type: REVERSE\n  checkout main\n  cherry-pick id: "D"\n`

  it("reads the steps, the branches and their parents", () => {
    const model = read(history)
    expect(model.ops.map((op) => op.op)).toEqual(["commit", "branch", "commit", "checkout", "commit", "merge", "branch", "commit", "checkout", "cherryPick"])
    const resolved = Types.resolve(model)
    expect(resolved.lanes.map((lane) => lane.name)).toEqual(["main", "dev", "fix"])
    expect(resolved.commits.find((commit) => commit.id === "M")?.parents).toEqual(["C", "B"])
    expect(resolved.commits.at(-1)?.tags).toEqual(["cherry-pick:D"])
  })

  it("refuses a step Mermaid refuses, at its line", () => {
    for (const [text, line, code] of [
      ["gitGraph\n  commit\n  checkout nope", 3, "gitgraph-checkout"],
      ["gitGraph\n  commit\n  branch a\n  branch a", 4, "gitgraph-branch-exists"],
      ["gitGraph\n  commit\n  merge main", 3, "gitgraph-merge"]
    ] as const) {
      const failed = reader.decode(text)
      expect(Result.isFailure(failed)).toBe(true)
      if (Result.isFailure(failed)) {
        expect(failed.failure.problems[0]?.at?.line).toBe(line)
        expect(failed.failure.problems[0]?.code).toBe(code)
      }
    }
  })

  it("checks a model made by hand, and offers the branch it meant", () => {
    const model = Types.make({ ops: [{ op: "commit" }, { op: "checkout", branch: "mian" }] })
    const problems = Types.type.check(model)
    expect(problems.map((problem) => problem.code)).toEqual(["gitgraph-checkout"])
    expect(problems[0]?.change).toEqual(Problem.set("ops[1].branch", "main"))
    expect(Types.type.check(Types.make({ ops: [] })).map((problem) => problem.code)).toEqual(["gitgraph-empty"])
    expect(Types.type.check(Types.make({ ops: [{ op: "commit", id: "a" }, { op: "commit", id: "a" }] })).map((problem) => problem.code)).toEqual(["gitgraph-duplicate-id"])
  })

  it("changes a cherry-pick's parent that names no commit to the nearest of the picked commit's parents, and leaves one that names a commit", () => {
    // "joined" merges "feature" into "trunk", and is picked onto "fix", which has "patch" and "features".
    const picking = (parent: string) =>
      Types.make({
        ops: [
          { op: "commit", id: "base" },
          { op: "branch", name: "dev" },
          { op: "commit", id: "feature" },
          { op: "checkout", branch: "main" },
          { op: "commit", id: "trunk" },
          { op: "merge", branch: "dev", id: "joined" },
          { op: "branch", name: "fix" },
          { op: "commit", id: "patch" },
          { op: "commit", id: "features" },
          { op: "cherryPick", id: "joined", parent }
        ]
      })
    const changes = (model: Types.Model) => Types.type.check(model).flatMap((problem) => (problem.code === "gitgraph-cherry-pick" ? [problem.change] : []))
    expect(changes(picking("featur"))).toEqual([Problem.set("ops[9].parent", "feature")])
    // A commit, one letter off a parent, that isn't one.
    expect(changes(picking("features"))).toEqual([undefined])
    // Near "patch", which is a commit but not a parent, and near neither parent.
    expect(changes(picking("patc"))).toEqual([undefined])
  })

  it("draws in every direction, whole and turned to fit, with nothing on anything", () => {
    const model = read(history)
    for (const direction of ["LR", "TB", "BT"] as const) {
      for (const room of [undefined, 220]) {
        const picture = Types.type.draw({ ...model, direction }, { room })
        expect(Picture.problems(picture).filter((problem) => problem.severity === "error")).toEqual([])
      }
    }
    const whole = Types.type.draw(model)
    const narrow = Types.type.draw(model, { room: 220 })
    expect(narrow.width).toBeLessThan(whole.width)
    expect(wordsOnWords(Types.type.draw({ ...model, rotateCommitLabel: false }))).toEqual([])
  })

  it("has its turned labels checked for words on words, each as its own commit's", () => {
    // A turned label leans at 45 degrees and commits stand 44 pixels apart, so two neighbours' labels run
    // 44 × sin 45° = 31.1 pixels apart. A label of two lines is 2 × 11 × 1.3 = 28.6 pixels tall, so each of
    // these clears the other by 2.5.
    const model = read('gitGraph\n  commit id: "the first line<br>the second line"\n  commit id: "another first line<br>another second line"\n')
    const turned = Types.type.draw(model)
    const labels = (picture: Picture.Picture): ReadonlyArray<unknown> => picture.marks.flatMap((mark) => (mark.role.startsWith("commit-label") ? [[mark.id, mark.of]] : []))
    expect(labels(turned)).toEqual(labels(Types.type.draw({ ...model, rotateCommitLabel: false })))
    const onEachOther = (picture: Picture.Picture): ReadonlyArray<string> =>
      Picture.problems(picture).flatMap((problem) => (problem.code === "words-overlap" ? [`${problem.path}: ${problem.what}`] : []))
    expect(onEachOther(turned)).toEqual([])
    // The second label moved to where the first one ends is drawn on it, whatever room the layout leaves.
    const ends = turned.marks.flatMap((mark) => (mark.role === "commit-label" && mark.turn !== undefined ? [mark.turn] : []))
    const [first, second] = ends
    expect(ends).toHaveLength(2)
    if (first === undefined || second === undefined) return
    const moved = { ...turned, marks: turned.marks.map((mark) => (mark.id === "commit:another first line<br>another second line:label" ? Mark.move(mark, first.x - second.x, first.y - second.y) : mark)) }
    expect(onEachOther(moved)).toEqual(['ops[1].id: The words of "commit:the first line<br>the second line:label" and "commit:another first line<br>another second line:label" are drawn on each other'])
  })

  it("names a commit by its id, a line by its two commits, a lane by its branch and a tag by its words, which a reorder keeps", () => {
    const ids = (text: string): ReadonlyArray<string> => Types.type.draw(read(text)).marks.map((mark) => mark.id).sort()
    const history = 'gitGraph\n  commit id: "A"\n  branch x\n  commit id: "X" tag: "v1"\n  checkout main\n  branch y\n  commit id: "Y"\n  checkout main\n  merge x id: "M"\n'
    expect(ids(history)).toEqual(expect.arrayContaining(["commit:A", "commit:X:label", "commit:X:tag:v1:label", "edge:A>X", "edge:A>M", "edge:X>M", "lane:main", "lane:x:label", "lane:y"]))
    // The branches made in the other order draw their lanes the other way round, under the same ids.
    const turned = 'gitGraph\n  commit id: "A"\n  branch y\n  commit id: "Y"\n  checkout main\n  branch x\n  commit id: "X" tag: "v1"\n  checkout main\n  merge x id: "M"\n'
    expect(ids(turned)).toEqual(ids(history))
    // A line from the commit before on its branch is the steps' order's, and a merge's other line is the merge's.
    const lines = Types.type.draw(read(history)).marks.filter((mark) => mark.id === "edge:A>M" || mark.id === "edge:X>M").map((mark) => [mark.id, mark.of])
    expect(lines).toEqual([["edge:A>M", ["ops"]], ["edge:X>M", ["ops", 7]]])
    // A commit with no id is named by the id Mermaid makes for it, which its label says, and two tags of one word are numbered.
    expect(ids("gitGraph\n  commit\n")).toEqual(["commit:0-9e3779b", "commit:0-9e3779b:label", "commit:0-9e3779b:label-back", "lane:main", "lane:main:label", "lane:main:name"])
    expect(Types.type.draw(Types.make({ ops: [{ op: "commit", id: "T", tags: ["v1", "v1"] }] })).marks.map((mark) => mark.id)).toEqual(expect.arrayContaining(["commit:T:tag:v1", "commit:T:tag:v1#2"]))
  })

  it("names in a tag's `of` the tag of the model it draws, past a blank one, and in a cherry-pick's own tag the step's `id`", () => {
    const tags = (model: Types.Model) => Types.type.draw(model).marks.filter((mark) => mark.role === "tag" || mark.role === "tag-label").map((mark) => mark.of)
    // A blank tag draws nothing, so the one after it is the commit's second.
    expect(tags(Types.make({ ops: [{ op: "commit", id: "T", tags: ["", "v1"] }] }))).toEqual([["ops", 0, "tags", 1], ["ops", 0, "tags", 1]])
    // A cherry-pick written with no tag is drawn with the one Mermaid makes from the id of the commit it copies, its step's `id`.
    expect(tags(read('gitGraph\n  commit id: "A"\n  branch dev\n  commit id: "D"\n  checkout main\n  cherry-pick id: "D"\n'))).toEqual([["ops", 4, "id"], ["ops", 4, "id"]])
  })

  it("draws a history that fails as far as it got", () => {
    const picture = Types.type.draw(Types.make({ ops: [{ op: "commit", id: "a" }, { op: "checkout", branch: "x" }] }))
    expect(picture.marks.some((mark) => mark.role === "commit")).toBe(true)
  })

  it("says the history in words", () => {
    expect(Types.type.describe(read(history))).toContain("- M: merged branch dev into main on main")
  })

  it("round trips", () => {
    for (const text of [
      history,
      `---\ntitle: T\nconfig:\n  gitGraph:\n    mainBranchName: 'trunk'\n    showBranches: false\n    parallelCommits: true\n---\ngitGraph TB:\n  commit\n  branch "odd name" order: 3\n  commit msg: "a \\"b\\""`
    ]) {
      const model = read(text)
      expect(read(encoded(reader, model))).toEqual(model)
    }
  })

  it("passes the type's own checks", () => {
    expect(Type.problems(Types.type, read(history))).toEqual([])
  })
})

/** Two branches with a commit each since they parted: main has a and c, dev has a and b. */
const PARTED = `gitGraph\n  commit id: "a"\n  branch dev\n  commit id: "b"\n  checkout main\n  commit id: "c"\n`

describe("an id or a parent written as an empty string", () => {
  it.each([
    ["a commit's id", `gitGraph\n  commit id: ""\n  commit id: "x"\n`, `gitGraph\n  commit\n  commit id: "x"\n`],
    ["a merge's id", `${PARTED}  merge dev id: ""\n`, `${PARTED}  merge dev\n`],
    ["a cherry-pick's parent", `${PARTED}  cherry-pick id: "b" parent: ""\n`, `${PARTED}  cherry-pick id: "b"\n`]
  ])("%s is one left out", (_, empty, none) => {
    expect(Types.resolve(read(empty))).toEqual(Types.resolve(read(none)))
  })
})

describe("a step Mermaid refuses", () => {
  /** A merge commit m on main, picked from a branch made after it. */
  const merged = `${PARTED}  merge dev id: "m"\n  branch fix\n  commit\n`

  it.each([
    ["a merge commit picked with no parent", `${merged}  cherry-pick id: "m"\n`, "without saying which parent"],
    ["a merge commit picked with an empty parent", `${merged}  cherry-pick id: "m" parent: ""\n`, "without saying which parent"],
    ["a cherry-pick with no id", `${PARTED}  cherry-pick\n`, "isn't a commit made so far"],
    ["a cherry-pick with an empty id", `${PARTED}  cherry-pick id: ""\n`, "isn't a commit made so far"],
    ["a cherry-pick onto a branch with no commits", `gitGraph\n  branch dev\n  commit id: "b"\n  checkout main\n  cherry-pick id: "b"\n`, `onto "main", which has no commits`],
    ["a merge into a branch with no commits", `gitGraph\n  branch dev\n  commit\n  checkout main\n  merge dev\n`, `"main" has no commits`],
    ["a merge of a branch with no commits", `gitGraph\n  branch dev\n  commit\n  merge main\n`, `merges "main", which has no commits`],
    ["a merge into a branch whose last commit is on the merged one", `gitGraph\n  commit\n  branch dev\n  checkout main\n  commit\n  checkout dev\n  merge main\n`, `the last commit on "dev" is on "main"`],
    ["a merge with an id another commit has", `${PARTED}  merge dev id: "a"\n`, `the id "a", which another commit has`]
  ])("is refused with its reason: %s", (_, text, reason) => {
    const ours = reader.decode(text)
    expect(Result.isFailure(ours) ? ours.failure.problems.map((problem) => problem.what) : "read").toEqual([expect.stringContaining(reason)])
  })
})
