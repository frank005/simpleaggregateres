# Aggregate Resolution Tester

A small page for broadcast and call scenarios. It does three things:

1. **Shows how resolutions look.** Change a host's or the screen share's resolution and watch the stream change, then resize the tiles.
2. **Shows the aggregate-resolution tier.** For every host, the screen-share user and the audience, you see what they subscribe to, the summed pixels and the billing tier (Audio / HD / Full HD / 2K / 2K+). It also shows how many pixels are left before the next tier.
3. **Stays simple.** No automation, cycling or load testing. Pick a call type and join or leave with one click.

## Run

```
python3 -m http.server 8000     # then open http://localhost:8000
```

There is no build step. Tests: `node test/scenario.test.js`.

## Using it

- **Call type:** 1:1, Small group, 1 to many, 2+ to many. Each preset sets the hosts and the audience count, and everything stays editable afterwards.
- **Hosts:** set each host's resolution, or use **All** to change every host at once. While you're live, every row has its own Join/Leave button.
- **Screen share:** on/off and a resolution. Host 1 shares it, and all other hosts and the audience subscribe to it.
- **Audience:** the count is used **only for the calculation**. A single viewer client actually joins, to show you what the audience receives.
- **Stage layouts** (the first tile is the active speaker: the screen share if it's on, otherwise Host 1):
  - **Around** (the default): the speaker, a column of tiles to its right, then the rest below.
  - **Bottom**: the speaker with one row of tiles underneath that scrolls sideways.
  - **Wrap**: the speaker full width, with tiles wrapping below.
  - **Grid**: all tiles the same size.
- **Stage controls:** **15 / 30 fps** (default 30; applies to every host and the screen share, and switches live, so you can compare a lower resolution against a lower frame rate; frame rate doesn't change the aggregate tier), Fit or Fill, a tile-size slider, **Full screen** (Esc to exit; the layout controls stay visible), and a stats overlay. The overlay shows the source/sent/received resolution and the size the tile is drawn at, in CSS and device pixels.
- **Status bar** (under the stage, and pinned to the bottom in full screen): the viewer's video-stream count, aggregate pixels, tier and total receive bitrate. Live, the aggregate uses the resolutions actually received, which is what's billed, and shows the configured figure next to it when they differ.
- **Before joining**, the stage shows a local preview of the test patterns at their exact resolutions. **After joining**, it shows the real encoded streams the viewer receives.
- **Skin:** *Plain* (the default) is neutral, so the UI doesn't affect how the video looks. *Agora* uses the agora.io design tokens (the same ones as Audience-Pricing-Calculator). *Cat* is warm ginger and cream, with paw prints and cat ears on the cards. *Gator* is swamp green with a scale pattern and teeth on the cards, and renames the page to *Resolution Aggre-gator*. The button cycles Plain → Agora → Cat → Gator. Skins never change the video itself.
- **Copy summary** copies a plain-text breakdown you can paste into Slack or a doc.

### Video sources

- **Test pattern** (the default) is a canvas drawn at the exact resolution, with a text ladder and a resolution star, so lower resolutions show the same picture, only blurrier. No camera is needed, and it works up to 4K.
- **Camera** opens the camera per host with the encoder set to the resolution. A camera can't go above its own capture resolution, so check the `sent` stat.
- **Test slide / My screen** is the screen-share source. The slide has small text and a spreadsheet, which is where screen-share resolution shows most.

### Connection

App ID, plus an optional App Certificate. When a certificate is given, tokens are generated in the browser, using the token builder from simplebroadcaster. The App ID and certificate are saved in this browser's localStorage, never in the repo. Clearing the field removes the saved certificate. Use a test project. UIDs: hosts `1001+`, screen share `2001`, viewer `3001`. Hosts publish video only (no audio, so there is no echo) and don't subscribe to each other. The aggregate panel models billing, not this tab's real usage.

## How the tiers are calculated

`js/pricing.js` is copied **unchanged** from Audience-Pricing-Calculator, so the tier math is identical. Adding a cost later only means reading `compute()`'s rates and discounts.

- Each user is billed at the tier of the **sum** of the video streams they subscribe to. No video means the audio rate.
- Hosts subscribe to every other host, plus the screen share (Host 1 doesn't subscribe to its own share). A lone host is billed at audio.
- The screen-share user publishes only, so it's billed at audio.
- The audience subscribes to all hosts plus the screen share.
- Tiers: HD ≤ 921,600 px, Full HD ≤ 2,073,600, 2K ≤ 3,686,400, then 2K+.

## Layout

```
index.html           page
css/style.css        plain, agora, cat and gator skins
js/pricing.js        tier engine (copied from Audience-Pricing-Calculator; keep in sync)
js/scenario.js       presets + aggregate summary (no DOM)
js/live.js           Agora Web SDK: test patterns, hosts, screen share, viewer
js/app.js            UI wiring
js/AccessToken2.js, RtcTokenBuilder2.js, pako.min.js   token builder (from simplebroadcaster)
test/scenario.test.js
```
