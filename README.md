# Ring-Walk Alarm

A mobile-first PWA and a small Node service for UK fight nights. Major US cards are on around 3–5am here, and the main event moves when the undercard ends in round 1 or goes the distance. Arm a card and the monitor sends one urgent [ntfy](https://ntfy.sh) alert (`Priority: 5`) about 15 minutes before the main-event ring walk.

Real listings come from the [Boxerbook](https://boxerbook.com) schedule API. A clearly labelled **Fight-Night Simulator** lets you advance rounds, stop the co-main early, and prove the alert any day of the week.

## Run it

Node 22 or newer.

```bash
npm install
npm test
npm run typecheck
npm run build
npm run dev
```

Open http://127.0.0.1:5173 on your phone (or the machine’s LAN address). The API listens on port 8787; Vite proxies `/api` to it.

Production, after `npm run build`:

```bash
npm start
```

That serves the PWA and the API together on http://127.0.0.1:8787. Add it to your home screen from Safari or Chrome.

### ntfy

1. Install ntfy and subscribe to a private topic.
2. Put the server (default `https://ntfy.sh`) and topic in the Wake-up panel. You can also set them before the first launch:

```bash
NTFY_BASE_URL=https://ntfy.sh NTFY_TOPIC=your-topic npm run dev
```

Environment values seed `data/store.json` only when that file is created. After that, the panel is the source of truth. Delete the file to re-seed.

3. Tap **Send test wake-up alert**. Priority 5 is ntfy’s urgent level, which is what iOS can treat as a critical alert once the app is allowed to do that.

Alarms, the topic, simulator progress, and fired alerts are stored in `data/store.json`. A restart will not arm a card twice or send the same wake-up again. Resetting the simulator clears its fired alert so you can rehearse.

## How the estimate works

A round is 3 minutes with 1 minute of rest, then 5 minutes before the next walkout. Co-main round 9 of 12 is therefore about 20 minutes to the main-event walk (`4×3 + 3×1 + 5`).

The scheduled window shown on a real card is the same model: the early edge assumes every fight before the main ends in round 1, and the late edge assumes they all go the distance. Times are `Europe/London` (GMT or BST).

The wake-up fires once per armed card when that fight-clock drops to 15 minutes or less, or as soon as the co-main ends — whichever comes first. It does not fire before the card has actually started, and it does not fire again on later ticks or after a restart.

Live rounds for real cards come through a `LiveSignalProvider`. v0 ships the simulator as that provider. A real card with no live feed shows its listed window and does not invent rounds.

Boxerbook is fetched server-side from `https://boxerbook.com/v1/schedule?when=30d` and cached for 15 minutes. The free API is capped per IP, so the monitor does not poll it. If the request fails or the window is empty, the screen says so. It will not invent a real card. The simulator stays available and is labelled as a simulator.

Schedule data is shown with Boxerbook’s attribution. Their terms: https://boxerbook.com/terms#data

## Tests

```bash
npm test
npm run typecheck
npm run build
```

Vitest covers Boxerbook parsing and London windows, the bout state machine and the 15-minute trigger (distance, early KO/TKO, no double-send), ntfy headers against a local HTTP server, and an end-to-end run: arm the simulator, stop the co-main, and see a single `Priority: 5` POST survive another tick and a restarted process.

## Layout

- `packages/shared` — card types, Boxerbook parsing, the fight clock, the trigger, ntfy payloads
- `apps/server` — JSON store, API, and the in-process monitor
- `apps/web` — the installable PWA

Useful environment variables: `PORT`, `STORE_PATH`, `WEB_DIST`, `NTFY_BASE_URL`, `NTFY_TOPIC`, `BOXERBOOK_SCHEDULE_URL`, `MONITOR_MS`.
