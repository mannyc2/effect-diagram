import * as Example from "../src/Example.ts"

export default Example.make({
  id: "class-git-objects",
  title: "Git's four kinds of object",
  types: ["class"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "docs",
    cite: "Pro Git, 2nd edition, §10.2 Git Objects and §10.3 Git References",
    url: "https://git-scm.com/book/en/v2/Git-Internals-Git-Objects",
    licence: "CC BY-NC-SA 3.0"
  },
  story: "Blob, tree, commit and annotated tag, the fields each holds, and which points at which.",
  format: "mermaid",
  text: `classDiagram
  class Blob {
    +content
  }
  class Tree {
    +entries
  }
  class Commit {
    +tree
    +parents
    +author
    +committer
    +message
  }
  class Tag {
    +object
    +type
    +tagger
    +message
  }
  Tree --> "*" Blob : entry
  Tree --> "*" Tree : entry
  Commit --> "1" Tree : tree
  Commit --> "*" Commit : parent
  Tag --> "1" Commit : object`
})
