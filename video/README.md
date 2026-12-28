# Shorts (Remotion + three.js)

- `src/film/`: the kit every film uses: soft light, glossy blocks and type (`kit.js`), the frame layer (`Film.tsx`), word-by-word captions (`Captions.tsx`).
- `src/S001/`: one folder per film: `scenes.js` is the whole picture as a function of time, `words.json` the time of every spoken word.
- `audio/`: sound effects and music made from scratch (`synth.py`), cue lists, and the final mix (`mix.sh`).

```bash
npm install
audio/mix.sh S001 27      # needs python3 with numpy and soundfile, and ffmpeg
./render.sh S001 810      # out/S001.mp4
```

The voice files are not in the repository. The font is Be Vietnam Pro (SIL OFL 1.1).
Remotion has its own licence: free for individuals and small teams, see https://www.remotion.dev/license.
