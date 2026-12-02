# AGENTS.md

Auto Recolor recolors PNG sprites into every color of a set of palettes. People use the web app
(https://rainbowcockroach.github.io/auto-recolor/). Agents and scripts use the CLI, which runs the
same engine in Node and writes the same files.

## Recoloring images

```
npm install                                   # once, in this repo
node scripts/recolor-cli.mjs help             # all commands and options
node scripts/recolor-cli.mjs analyze sprites/ # hues each image could be recolored by
node scripts/recolor-cli.mjs recolor sprites/ --color warm/red=#d64541 --preset pooklet --out recolored
```

- Output is one JSON object on stdout; errors are `{"error": "..."}` on stderr, exit 1 (bad input
  file) or 2 (bad command or option).
- Files land in `<out>/<image>/<image>_<palette>_<color>.png`, like the app's "Save to folder".
- `--settings <file>` reads a file saved by the app's "Save settings" (palettes and dials).
- Full workflow, flags and the settings file format: `.claude/skills/recolor-sprites/SKILL.md`.

## Working on the code

See `CLAUDE.md`: commands, architecture and conventions. A push to `main` deploys the site.
