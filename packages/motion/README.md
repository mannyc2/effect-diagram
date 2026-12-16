# @effect-diagram/motion

Seekable animation of a scene: tweens, morphs, springs, presets, a camera, timelines and a reduced form of each
transition.

It is the `motion` group of [effect-diagram](https://github.com/mannyc2/effect-diagram) (docs/layout.md, LAY-02),
published on its own. `effect-diagram` re-exports it at the paths it always had, so `effect-diagram/Motion` and
`@effect-diagram/motion/Motion` are the same module.

## Install

```sh
bun add @effect-diagram/motion@beta effect
```

`effect` (~4.2.0) is a peer dependency.

## Entries

- `@effect-diagram/motion/Motion`

Every module is free of side effects (`sideEffects: false`); `internal/` is not exported.

## Depends on

`@effect-diagram/doc`, `@effect-diagram/text`, `@effect-diagram/scene`, `@effect-diagram/morph`, and `effect`.

## License

MIT.
