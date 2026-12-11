# Villa Sardegna — Interactive Scroll Drone Tour

An interactive scroll-driven MP4 website where scrolling scrubs smoothly through an FPV drone architectural house tour (`assets/drone-tour.mp4`), with tracked clickable & reactive hotspots locked to elements inside the video.

## Features

- **Scroll-Scrubbed MP4 Playback:** Smooth inertial `requestAnimationFrame` scrubbing synced to scroll depth, plus an **Auto-Glide** mode that pauses automatically when you scroll.
- **`object-fit: cover` Hotspot Projection:** Tracks normalized `(t, x, y)` keyframes from `assets/hotspots.json` into exact viewport coordinates across window sizes.
- **Reactive Landmark Inspector:** Click any pin on the video to view architectural specs, jump the camera (`Lock Camera Here`), switch live atmosphere filters (`Golden Hour`, `Twilight`, `Blueprint`), or submit a private tour briefing request.
- **Custom MP4 & Pin Studio:** Drop your own `.mp4` right onto the browser, click elements in the video at any scroll timestamp to record tracked keyframes, and export `hotspots.json`.

## Run Locally

Requires Node.js (no external npm dependencies):

```bash
npm start
```

Then open http://127.0.0.1:4173/ in your browser. (`scripts/dev-server.mjs` supports HTTP `206 Partial Content` byte-range requests for instant `<video>` seeking.)

## Static / GitHub Pages Hosting

All asset paths are relative (`./assets/...`), so the site also works on any static host with HTTP Range support (including GitHub Pages).
