# Release the RECC extension

The RECC ZIP is a GitHub Release asset. It is not in git and it is not served
from the site.

## One command

```bash
node tools/release/recc_zip.mjs --check
```

It reads the version from `recc/manifest.json`, writes
`dist-release/recc-v<version>.zip` with the `recc/` folder at the root, and
reads the ZIP back to check every CRC. The bytes are the same on every run:
files are sorted and every entry has a fixed date.

`dist-release/` is ignored by git.

## Publish

1. Bump `version` in `recc/manifest.json` and `RECC_VERSION` in
   `src/lib/companions.ts` together.
2. Build the ZIP with the command above.
3. Tag the commit with the same version and push the tag:

   ```bash
   git tag -a v1.0.0 -m "RECC 1.0.0"
   git push origin v1.0.0
   ```

4. Attach the ZIP to the release:

   ```bash
   gh release create v1.0.0 dist-release/recc-v1.0.0.zip \
     --title "RECC 1.0.0" --notes "ReEdit Companion for the browser."
   ```

   Without `gh`, open `https://github.com/RyftLabs/ReEdit/releases/new`, choose
   the tag, and upload the ZIP.

The site links to
`https://github.com/RyftLabs/ReEdit/releases/download/v1.0.0/recc-v1.0.0.zip`,
so the asset name must be `recc-v<version>.zip`.

## REC

REC is Python source in `companion/`, so it has no release asset. The one path
for REC is the repository: the `companion/` folder on GitHub, or the whole
repository ZIP from `main`. The Companions page says so.
