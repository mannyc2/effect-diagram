/** A quote or a brace in a text that has no quotes round it is a mark of that text, and the lines after it are read; and a `\` before the quote that ends a label. */
import { expect, it } from "@effect/vitest"
import * as Mermaid from "effect-diagram/Mermaid"
import { mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import { mermaid as gantt } from "effect-diagram/types/gantt/mermaid"
import { mermaid as pie } from "effect-diagram/types/pie/mermaid"
import { mermaid as timeline } from "effect-diagram/types/timeline/mermaid"
import * as Result from "effect/Result"

const read = Mermaid.read([flowchart, gantt, pie, timeline])
const modelOf = (text: string): unknown => Result.getOrThrow(read(text)).model

it.each([
  ["a title's inches", "pie\ntitle a 5\" disc\n\"A\" : 3\n", {
    title: "a 5\" disc",
    slices: [{ label: "A", value: 3 }]
  }],
  ["a title's one quote", "pie\ntitle he said \"no\n\"A\" : 3\n", { title: "he said \"no", slices: [{ label: "A" }] }],
  ["a title's one brace", "pie\ntitle a { b\n\"A\" : 3\n", { title: "a { b", slices: [{ label: "A" }] }],
  ["a title's one quote, on the first line", "pie title he said \"no\n\"A\" : 3\n", {
    title: "he said \"no",
    slices: [{ label: "A" }]
  }],
  ["a description's", "flowchart\naccDescr: a 5\" disc\nA --> B\n", {
    description: "a 5\" disc",
    nodes: [{ id: "A" }, { id: "B" }]
  }],
  ["an event's", "timeline\n2002 : a 5\" disc\n2004 : b\n", {
    periods: [{ name: "2002", events: ["a 5\" disc"] }, { name: "2004", events: ["b"] }]
  }],
  ["a task's", "gantt\ndateFormat YYYY-MM-DD\na 5\" disc :a, 2024-01-01, 1d\nb :b, 2024-01-02, 1d\n", {}],
  ["a label in quotes over two lines, still one", "flowchart\ntitle --> B[\"two\nlines\"]\n", {
    nodes: [{ id: "title" }, { id: "B", label: "two\nlines" }]
  }]
])("%s: %j", (_, text, model) => {
  expect(modelOf(text)).toMatchObject(model)
})

it("a flowchart's label that ends in a `\\` is read, alone and with another after it, and written so that it reads back", () => {
  const nodes = [{ id: "a", label: "C:\\" }, { id: "b", label: "two\nlines \\ here" }]
  const text = "flowchart\na[\"C:\\\"]\nb[\"two\nlines \\ here\"]\n"
  expect(modelOf(text)).toMatchObject({ nodes })
  expect(modelOf("flowchart\na[\"C:\\\"] --> b[\"x\"]\n"))
    .toMatchObject({ nodes: [{ id: "a", label: "C:\\" }, { id: "b", label: "x" }] })
  const back = Mermaid.write(flowchart)({ nodes, edges: [] })
  expect(back.problems).toEqual([])
  expect(modelOf(back.text)).toMatchObject({ nodes })
})
