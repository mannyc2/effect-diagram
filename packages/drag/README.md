# @effect-diagram/drag

A drag engine for any scene: what a pointer may move, where it lands, and the transitions between states.

It is the `drag` group of [effect-diagram](https://github.com/mannyc2/effect-diagram) (docs/layout.md, LAY-02),
published on its own. `effect-diagram` re-exports it at the paths it always had, so `effect-diagram/Drag` and
`@effect-diagram/drag/Drag` are the same module.

## Install

```sh
bun add @effect-diagram/drag@beta effect
```

`effect` (~4.2.0) is a peer dependency.

## Entries

- `@effect-diagram/drag/Drag`
- `@effect-diagram/drag/DragTesting`

Every module is free of side effects (`sideEffects: false`); `internal/` is not exported.

## Depends on

`@effect-diagram/doc`, `@effect-diagram/text`, `@effect-diagram/scene`, `@effect-diagram/layout`,
`@effect-diagram/motion`, and `effect`.

## License

MIT.
