# ASTRA room

A three.js scene of the ASTRA presentation room. Ignis, a MetaHuman character, enters, walks to the Eames lounge chair, and sits to watch the projection. The prebuilt files in `docs/` run with Python 3 and a recent Chrome or Edge.

## Run it

Windows: double-click `serve.cmd`. It serves `docs/` and opens the room.

Any system, from this folder:

```
python -m http.server 8877 --bind 127.0.0.1 --directory docs
```

Then open http://127.0.0.1:8877/rooms/astra/ . The first load takes about 30 seconds. The bottom-left status changes to "Projection" once Ignis sits down.

Drag to orbit, scroll to zoom, and right-drag to pan. Using any camera control takes over from the automatic framing. **Focus screen** frames the projection, and **Return to room** restores your previous camera view.

The page loads a few libraries from cdn.jsdelivr.net, so it needs internet access.

## Credits

See [CREDITS.md](CREDITS.md). The scanned models are CC BY 4.0: keep their credit lines when you reuse them.
