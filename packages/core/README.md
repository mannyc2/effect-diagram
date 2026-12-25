# @effect-diagram/core

The diagram kit: Diagram, Fit, Mermaid, Story and the type kit (kit/*) a diagram type of your own is written with.

It is the `core` group of [effect-diagram](https://github.com/mannyc2/effect-diagram) (docs/layout.md, LAY-02),
published on its own. `effect-diagram` re-exports it at the paths it always had, so `effect-diagram/Diagram` and
`@effect-diagram/core/Diagram` are the same module.

## Install

```sh
bun add @effect-diagram/core@beta effect
```

`effect` (~4.2.2) is a peer dependency.

## Entries

- `@effect-diagram/core/Actor`: any type as the actor of a script
- `@effect-diagram/core/Diagram`
- `@effect-diagram/core/DragTarget`: any type as the target of a drag or a board
- `@effect-diagram/core/Fit`
- `@effect-diagram/core/Mermaid`
- `@effect-diagram/core/Story`
- `@effect-diagram/core/kit/*` (11: `kit/Chart`, `kit/Draw`, `kit/Graph`, `kit/Grid`, `kit/Mermaid`, `kit/Model`, `kit/Sectioned`, `kit/Sheet`, `kit/Table`, `kit/Tracks`, `kit/Tree`)

Every module is free of side effects (`sideEffects: false`); `internal/` is not exported.

## Depends on

`@effect-diagram/doc`, `@effect-diagram/text`, `@effect-diagram/scene`, `@effect-diagram/grammar`, `@effect-diagram/layout`, `@effect-diagram/morph`, `@effect-diagram/motion`, `@effect-diagram/drag`, and `effect`.

## License

MIT.
