# Run Web SDK tests locally

The optional `bun run smithers` command downloads a pinned version of
[`@smthrs/build-cli`](https://www.npmjs.com/package/@smthrs/build-cli/v/1.0.0-rc.23)
from npm on first use. It runs local commands without a sandbox. Use a trusted
checkout. No account or change to the SDK install is required.

## Prepare the checkout

Use Bun 1.4+, Node 22.19+ and the Web SDK build tools (Rust with the
`wasm32-unknown-unknown` target and wasm-pack 0.13.1). From the repository root,
build the bundles the tests import. Repeat the build after changing sources
or dependencies. A test-only edit needs no rebuild.

```sh
bun install --frozen-lockfile
NODE_OPTIONS=--max-old-space-size=6144 bun run turbo build --filter=@tinycloud/web-sdk...
bun run --cwd packages/web-sdk build:coordinationos-vendor
```

## Check an edit

Preview the selection for one file without editing it.

```sh
bun run smithers affected test '//.smithers:*' --list --files packages/web-sdk/tests/browserGrantVerification.test.ts
```

After making an edit, list and run the tests affected by your working tree.

```sh
bun run smithers affected test '//.smithers:*' --list
bun run smithers affected test '//.smithers:*' --jobs 4
```

Each test file runs in a separate Bun process with a disposable home. Edits
to shared sources or fixtures select the whole suite. A shared file group
also appears in the result counts. To rerun every file without cache reads,
including after changing a paired OpenCredentials checkout, use

```sh
bun run smithers test '//.smithers:*' --jobs 4 --no-cache
```

Results are cached locally under `.flows/`. As in the [Web SDK workflow](../.github/workflows/web-sdk-tests.yml),
the OpenCredentials integration tests skip when the paired checkout is absent.
Browser smoke tests, export checks and required GitHub checks remain separate.
