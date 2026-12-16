This is the cold-start classifier from [Smithers CI](https://github.com/smithersai/smithers/tree/c5a070b1a55d28a9857045036abb8b1030d5c64e/packages/ci/src/predictive).
The published staging CLI (rc.23) predates this API. The experiment keeps
the pure scorer here to work offline without installing the Smithers monorepo.
Replace this bundle with the public import when available.

To regenerate from the Smithers checkout with Bun 1.4.5, run from this folder.

```sh
tmp=$(mktemp -d)
for name in Prior Features Signals; do
  git -C "$SMITHERS" show "c5a070b1a55d28a9857045036abb8b1030d5c64e:packages/ci/src/predictive/$name.ts" > "$tmp/$name.ts"
done
echo 'export {HistoryIndex} from "./Features.ts";export {structuralPrior} from "./Prior.ts";' > "$tmp/entry.ts"
(cd "$tmp" && bun build entry.ts --target=bun --outfile=classifier.js)
cmp classifier.js "$tmp/classifier.js"
```
