# phloem

local app for short vertical videos (TikTok, Reels, Shorts) that cut on the beat. it makes the social videos
for the [wellbotany](https://github.com/danylo-morhun/wellbotany) shop and is named after phloem,
the plant tissue that carries what a plant makes to where it is needed.

each video style is a template: a small HTML and JS module that draws a 1080×1920 frame for any moment in time.
in the app you change texts, product photos, colours, the track and how many beats each scene lasts;
the motion stays exact. headless Chromium draws every frame and ffmpeg encodes it, so the file matches
the preview frame for frame. everything runs on one machine, with no accounts and no cloud.

## how it works

1. import a track: an audio file or a screen recording of a trending sound. phloem finds the tempo, beats,
   bars and drops.
2. start a video from a template and pick the part of the track it uses. scene cuts sit on beats.
   dragging the edge of a scene changes its length by whole beats.
3. fill the slots and watch the preview with the sound. the brand checks update as you type.
4. render. you get a silent file to upload (the sound is added in the TikTok or Instagram app,
   so it stays licensed), a preview with the track, and a cover.

## screens

| screen  | what it does                                                                                  |
| :------ | :-------------------------------------------------------------------------------------------- |
| gallery | every video and variant with its status: draft, review, approved, rejected, scheduled, published |
| editor  | slots, live 9:16 preview with the safe zone, beat timeline, checks, comments, Claude, render  |
| library | every finished video in the folders from `library.roots`: hover to play, open for the player, files, sound check and calendar posts with captions |
| tracks  | waveform with beats and bars. shift the grid, halve or double the tempo, tap it, mark drops     |
| assets  | the image library with name, brand, tags and source, and background removal                   |

## brand checks

| check       | warns when                                                                     |
| :---------- | :----------------------------------------------------------------------------- |
| safe zone   | text leaves the area that TikTok and Reels keep free of their buttons          |
| text length | a slot is longer than the template allows                                      |
| banned words | the text has a word from the config, for example a street address            |
| brands      | the video shows fewer brands than the config asks for                          |
| reuse       | a product photo was used in one of the last videos                             |
| length      | the video is shorter or longer than the target                                 |

## Claude Code

the Claude tab runs the local Claude Code in the data folder with the owner's login, so no API key is needed.
it can change a video, write or fix a template, look at frames it renders itself and answer comments
pinned to a time in the video. it uses the `phloem` command for everything and reads
[TEMPLATES.md](TEMPLATES.md) before touching a template. house rules go into `claude.extraPrompt` in the config.

## commands

| command                                      | what it does                                         |
| :------------------------------------------- | :--------------------------------------------------- |
| `phloem serve`                               | starts the app at `http://localhost:4317`            |
| `phloem init`                                | creates the data folder with the example template    |
| `phloem list`, `phloem show <slug>`          | videos                                               |
| `phloem templates`, `phloem tracks`          | what is available                                    |
| `phloem new <template> [title] [--track id]` | starts a video                                       |
| `phloem set <slug> <path> <json>`            | changes one value, e.g. `slots.texts.hook '"Hi"'`    |
| `phloem frame <slug> <t>`, `phloem sheet <slug>` | one frame, or every scene on one sheet, as PNG   |
| `phloem lint <slug>`                         | the brand checks                                     |
| `phloem render <slug>`                       | the final files                                      |
| `phloem notes <slug>`, `phloem resolve <slug> <id> [reply]` | comments                              |
| `phloem track-import <file> [--name]`        | adds a track and finds its beats                     |
| `phloem breakdown <video> [--name]`          | splits a reference video into stages: motion.md, timing, palette, frames |

## data folder

the folder comes from `PHLOEM_DATA`, then `dataDir` in `~/.config/phloem.json`, then `~/Phloem`.
projects, tracks and image info are plain JSON, so they diff well in git. media should stay out of it.

```
phloem.config.json
.cache/                    library probes and thumbnails, safe to delete
templates/<id>/template.js
projects/<slug>/project.json, renders/
tracks/<id>/audio.m4a, track.json
refs/<id>/motion.md, timeline.json, style.json, frames/, sheet.png
assets/**                  images, with an optional <file>.json: name, brand, tags, source
```

## config

```jsonc
{
  "exportDir": "/path/to/folder",                  // also copy finished files here
  "exportNames": { "silent": "{SLUG}-silent.mp4", "preview": "{SLUG}-preview.mp4", "cover": "{SLUG}-cover.png" },
  "lint": {
    "safeZone": { "top": 240, "bottom": 1540, "left": 60, "right": 940 },
    "bannedWords": [],
    "minBrands": 2,
    "duration": [6, 30],
    "reuseWindow": 10
  },
  "cutoutCommand": "python3 cut.py {in} {out}",    // background removal for the asset library
  "calendar": {                                     // "add to calendar" after a render
    "file": "/path/to/calendar.json",
    "entriesKey": "entries",
    "entry": { "date": "{date}", "time": "{time}", "channels": "{channels}", "file": "{silent}", "caption": "{caption}" },
    "buildCommand": "make calendar"
  },
  "claude": { "model": "", "extraPrompt": "" },
  "library": {                                      // the library screen; default root: exportDir
    "roots": [{ "label": "Ready", "path": "/path/to/videos" }],
    "calendarBase": "/path/to"                      // where relative file paths in the calendar start
  }
}
```

## run

requires Node 24, pnpm and ffmpeg. the Claude tab needs [Claude Code](https://claude.com/claude-code), logged in.

```bash
pnpm install
npx playwright install chromium
pnpm build
ln -s "$PWD/bin/phloem" ~/.local/bin/phloem
phloem init
phloem serve
```

the server listens on `127.0.0.1` only, because the app has no login. for access from another computer,
put it behind a tunnel or proxy with its own auth, or set `PHLOEM_HOST`.

`pnpm dev` runs the server with reload and Vite at `http://localhost:5317`. `pnpm test` runs the tests
of the core, `pnpm typecheck` checks types.

## code

| folder        | what is in it                                                                  |
| :------------ | :----------------------------------------------------------------------------- |
| `src/core`    | rules without I/O: beat detection, timeline, brand checks, project edits       |
| `src/server`  | files, ffmpeg, the Chromium renderer, the Claude Code bridge, the HTTP API      |
| `src/runtime` | the browser stage shared by the preview and the renderer                       |
| `src/cli`     | the `phloem` command                                                           |
| `ui`          | the React app                                                                  |
| `examples`    | the example template                                                           |

## license

MIT
