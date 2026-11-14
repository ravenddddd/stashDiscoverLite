# Live probes

Not tests, and not part of `pnpm test`: each one opens a running Stash, makes
the page do something and prints measurements. They exist because several of
the list's bugs were only visible in a browser — a column fixed to the viewport
instead of the page, a picker asking every source at once, a module sliced to
zero rows by a missing key.

| Probe | What it prints |
|---|---|
| `layout.mjs [mode]` | the filter column, the content beside it, the grid and the toggle, as boxes |
| `picker.mjs [mode] [section]` | one sidebar section's candidates, clouds and selected entries |

They read `.env` (`STASH_URL`, `STASH_API_KEY`) and use the system Chrome, since
the Playwright browser cache may be empty:

```sh
node tools/probes/layout.mjs newest
node tools/probes/picker.mjs trending 1
```

**Point them at :9997.** They ask the plugin only reads, but a read is not
always read-only on this plugin's own side: `catalog.stream` stores the pages
it fetches in the plugin's SQLite file. The live library on :9998 is not the
place to experiment.
