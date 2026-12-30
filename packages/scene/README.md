# @effect-diagram/scene

A 2D vector scene with looks, visual composition trees, geometry and branded units:
marks, groups and viewports, colours and effects by token, hit testing and a legibility check.

It is the `scene` group of [effect-diagram](https://github.com/mannyc2/effect-diagram) (docs/layout.md, LAY-02),
published on its own. `effect-diagram` re-exports it at the paths it always had, so `effect-diagram/Color` and
`@effect-diagram/scene/Color` are the same module.

## Install

```sh
bun add @effect-diagram/scene effect
```

`effect` (~4.2.2) is a peer dependency.

## Entries

- `@effect-diagram/scene/Camera`
- `@effect-diagram/scene/Color`
- `@effect-diagram/scene/Geometry`
- `@effect-diagram/scene/Look`
- `@effect-diagram/scene/Pen`: marks put down in the order they are painted, each named by the part it draws
- `@effect-diagram/scene/Shape`: things drawn once and used anywhere, and a cast swapped by a service (unstable)
- `@effect-diagram/scene/Scene`
- `@effect-diagram/scene/Units`
- `@effect-diagram/scene/Viewport`
- `@effect-diagram/scene/Visual`

Every module is free of side effects (`sideEffects: false`); `internal/` is not exported.

## Depends on

`@effect-diagram/doc`, `@effect-diagram/text`, and `effect`.

## License

MIT.
