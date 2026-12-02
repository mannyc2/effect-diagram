# effect-diagram

Diagrams as [Effect](https://effect.website) Schema data: 33 diagram types with their Mermaid readers, laid out with
real freedom, drawn in a designed look that adapts to its width, and checked with problems an agent can fix.

This branch is the ground-up rewrite. Today's released code (0.1.0-beta.0) is on `main`. The plan and its budgets are
outside the repository; `bench/budgets.json` is the copy this repository enforces, `NOTES.md` records the choices the
plan leaves open and `FRICTION.md` every change to the declared API and every budget raised.

| Folder                       | What                                                                     |
| ---------------------------- | ------------------------------------------------------------------------ |
| `packages/effect-diagram`    | The library (published), on Effect 4.1.7                                 |
| `packages/effect-diagram-ui` | Effect UI views for scenes and boards (published once Effect UI ships)   |
| `bench`                      | `bun run ready`'s gates, the yardstick (`measure.ts`) and the A/B runner |

```sh
bun install
bun run ready
```
