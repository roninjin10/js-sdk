# Smithers cheat sheet

Run from the repository root with Node 24.22.3 and Bun 1.4.5.

```sh
bun install --frozen-lockfile
bun install --cwd .smithers --frozen-lockfile --ignore-scripts
bun run build
bun run lint
bun run test
bun run dev
bun run check:workspace
bun run build:web
bun run test:web
bun run test:affected
bun run all build //.smithers:build --plan
bun run all build //.smithers:build --no-cache
```
