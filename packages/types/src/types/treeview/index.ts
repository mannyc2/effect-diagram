/**
 * Tree view, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached. Checks,
 * salvage, agents and the board import it; a page that only draws imports `draw.ts` instead.
 *
 * ```ts
 * import { TreeView } from "effect-diagram/types/treeview"
 * const model = { entries: [{ id: "src", kind: "directory" }, { id: "main.ts", parent: "src" }, { id: "README.md" }] }
 * const { scene } = yield* Diagram.draw(TreeView, model) // with Text.layerBuiltin, or your own TextMetrics
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import { drawable } from "./draw.ts"
import { Model } from "./model.ts"

export * from "./model.ts"

/** The model `TreeView` draws. */
export type TreeView = typeof Model.Type

export const TreeView = /*#__PURE__*/ Diagram.define(Model, drawable, {
  guide: {
    use:
      "Files and folders, or anything nested as an explorer shows it: a project's layout, a menu, a table of contents.",
    avoid: "Ideas around a topic (use mindmap); sizes of the parts (use treemap); steps (use flowchart).",
    example: {
      entries: [
        { id: "src", kind: "directory" },
        { id: "App.tsx", parent: "src", class: "highlight", note: "main component" },
        { id: "index.ts", parent: "src" },
        { id: "package.json" }
      ]
    }
  }
})
