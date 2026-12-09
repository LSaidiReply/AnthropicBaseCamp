# ASTRA room

A three.js scene: the ASTRA presentation room with Ignis, a MetaHuman character, who walks in and sits in the Eames lounge chair. Everything is prebuilt static files in `docs/`; nothing needs installing except Python 3 and a recent Chrome or Edge.

## Run it

Windows: double-click `serve.cmd`. It serves `docs/` and opens the room.

Any system, from this folder:

```
python -m http.server 8877 --bind 127.0.0.1 --directory docs
```

Then open http://127.0.0.1:8877/rooms/astra/ . The first load takes about 30 seconds (about 280 MB of models and textures); the status in the bottom-left corner turns to "Ready". "Rejouer" replays the scene.

The page loads a few libraries from cdn.jsdelivr.net, so it needs internet access.

## Comparison views

Append to the address:

- `?gait=previous`: the earlier walk.
- `?cut=straight&top=jersey`: the earlier custom jersey instead of the Unreal shirt.
- `?cloth=off`: the trousers without the baked cloth simulation.

Other pages: `rooms/astra/walking-lab/` (the walk on its own) and `characters/ignis/` (the character alone).

## Credits

See [CREDITS.md](CREDITS.md). The scanned models are CC BY 4.0: keep their credit lines when you reuse them.
