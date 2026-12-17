# @effect-diagram/board

A live board that edits a diagram (undo, redo, drag, keyboard, accessibility, tool state, and EventLog sync), the
headless drag `Stage`, its Effect UI views (`BoardView`, `ui`), and the one-line host presets (`Layers`).

It is the `board` group of [effect-diagram](https://github.com/mannyc2/effect-diagram) (docs/layout.md, LAY-02),
published on its own. `effect-diagram` re-exports it at the paths it always had, so `effect-diagram/Board` and
`@effect-diagram/board/Board` are the same module.

## Install

```sh
bun add @effect-diagram/board@beta effect
```

`effect` (~4.2.0) is a peer dependency.

## Entries

- `@effect-diagram/board/A11y`
- `@effect-diagram/board/Board`
- `@effect-diagram/board/BoardView`
- `@effect-diagram/board/EventLog`
- `@effect-diagram/board/Layers`
- `@effect-diagram/board/Stage`
- `@effect-diagram/board/ToolState`
- `@effect-diagram/board/ui`
- `@effect-diagram/board/ui/testing`

Every module is free of side effects (`sideEffects: false`); `internal/` is not exported.

## Depends on

`@effect-diagram/doc`, `@effect-diagram/text`, `@effect-diagram/scene`, `@effect-diagram/layout`, `@effect-diagram/render`, `@effect-diagram/morph`, `@effect-diagram/motion`, `@effect-diagram/drag`, `@effect-diagram/core`, and `effect`.

## License

MIT.
