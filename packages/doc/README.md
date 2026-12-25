# @effect-diagram/doc

Agent-editable Effect Schema documents: parts found by id and pointer, fractional order keys, problems that carry
their fixes, JSON Patches, the line format, and time-sliced runs.

It is the `doc` group of [effect-diagram](https://github.com/mannyc2/effect-diagram) (docs/layout.md, LAY-02), published
on its own. `effect-diagram` re-exports it at the paths it always had, so `effect-diagram/Data` and
`@effect-diagram/doc/Data` are the same module.

## Install

```sh
bun add @effect-diagram/doc@beta effect
```

`effect` (~4.2.2) is a peer dependency.

## Entries

- `@effect-diagram/doc/Data`
- `@effect-diagram/doc/Digest`
- `@effect-diagram/doc/GraphView`
- `@effect-diagram/doc/Kernel`
- `@effect-diagram/doc/Observe`
- `@effect-diagram/doc/Order`
- `@effect-diagram/doc/Part`
- `@effect-diagram/doc/Patch`
- `@effect-diagram/doc/Problem`

Every module is free of side effects (`sideEffects: false`); `internal/` is not exported.

## Depends on

`effect` alone.

## License

MIT.
