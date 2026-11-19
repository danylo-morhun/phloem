# Takt

Local studio for short vertical videos (TikTok, Reels, Shorts) that cut on the beat.

- **Templates are code.** Each video style is one small HTML/JS module. The owner changes texts, images, colours and scene lengths in the app; the motion stays exact.
- **Beat grid from the track.** Import an audio file or a screen recording of a trending sound; Takt finds tempo, beats, bars and drops. Scenes snap to beats.
- **Frame-exact render.** Headless Chromium draws every frame, ffmpeg encodes H.264 1080×1920 at 30 fps. You get a silent file to upload (add the sound in the app), a preview with the track, and a cover.
- **Claude in the loop.** A chat panel runs your local Claude Code in the data folder: it edits projects and templates, checks frames, answers comments pinned to a time.
- **Brand checks.** Safe zone, text length, banned words, minimum number of brands, reused products, length.

Everything runs on your machine. No accounts, no cloud.

## Requirements

- macOS or Linux, Node 24+, pnpm, ffmpeg
- For the chat: [Claude Code](https://claude.com/claude-code), logged in

## Start

```sh
pnpm install
npx playwright install chromium
pnpm build
export TAKT_DATA=~/Takt          # where projects, tracks and images live (default ~/Takt)
bin/takt serve                   # http://localhost:4317
```

Put `bin/takt` on your PATH (`ln -s "$PWD/bin/takt" ~/.local/bin/takt`) to use the CLI anywhere.

Development: `pnpm dev` (server with reload + Vite on http://localhost:5317).

## Data folder

```
takt.config.json        settings (below)
templates/<id>/template.js
projects/<slug>/project.json, renders/, claude.json
tracks/<id>/audio.m4a, track.json
assets/**               images; optional <file>.json with name, brand, tags, source
```

Project, track and image info are plain JSON, so they diff well in git. Keep media out of git.

## takt.config.json

```jsonc
{
  "exportDir": "/path/to/folder",                 // also copy finished files here (optional)
  "exportNames": { "silent": "{SLUG}-silent.mp4", "preview": "{SLUG}-preview-with-track.mp4", "cover": "{SLUG}-cover.png" },
  "lint": {
    "safeZone": { "top": 240, "bottom": 1540, "left": 60, "right": 940 },
    "bannedWords": ["word you never want on screen"],
    "minBrands": 2,
    "duration": [6, 30],
    "reuseWindow": 10
  },
  "cutoutCommand": "python3 cut.py {in} {out}",   // background removal for the image library (optional)
  "calendar": {                                    // "Add to calendar" after render (optional)
    "file": "/path/to/calendar.json",
    "entriesKey": "entries",
    "entry": { "date": "{date}", "time": "{time}", "channels": "{channels}", "file": "{silent}", "caption": "{caption}" },
    "buildCommand": "make calendar"
  },
  "claude": { "model": "", "extraPrompt": "House rules Claude should follow." }
}
```

## CLI

```
takt serve | init | list | show <slug> | templates | tracks
takt new <template> [title] [--track id --start s]
takt set <slug> <path> <json>        e.g. takt set my-video slots.texts.hook '"Hello"'
takt frame <slug> <t> | sheet <slug> | lint <slug> | render <slug>
takt notes <slug> | resolve <slug> <noteId> [reply]
takt track-import <file> [--name]
```

## Writing templates

See [TEMPLATES.md](TEMPLATES.md).

## Layout of the code

- `src/core` — pure rules: beat detection, timeline, brand checks, project edits. No I/O.
- `src/server` — adapters: files, ffmpeg, Chromium renderer, Claude Code, HTTP API.
- `src/runtime` — the browser stage shared by preview and renderer.
- `src/cli` — the `takt` command.
- `ui` — React app.

## License

MIT
