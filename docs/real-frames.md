# Real frames: "Use this view"

Every car picture the Studio takes from a configurator is the configurator's own frame: the exact
object out of its bucket, at its own pixel size, with nothing drawn over it. There is no screenshot,
no tab capture and no crop any more, in Key visual, Line-up, Swap and Storyboard.

## How it works

1. The live frame loads the configurator with `?studio=1` (`studioFrameUrl`, `lib/configurators.ts`).
   The configurator then posts `studio:ready` (once) and answers every `studio:getState` with
   `studio:state`, to the Studio's origin only.
2. "Use this view" (and Generate in Key visual's live mode) asks the frame for its state, waits up to
   1.5 s, and takes the last state **that frame** sent (`components/editor/iframe-configurator.ts`).
   Messages from another origin or another window are ignored.
3. The page sends that state to `POST /api/frames/current` (`app/api/frames/current/route.ts`):
   - sign-in, company and plan first (`context`; viewers are read-only);
   - the state is checked field by field (`parseFrameState`, `lib/studio-frame.ts`);
   - the company must have that car (the same check as the car's picture: staff any live car,
     a client its own cars), else **404** before anything is asked;
   - with `STUDIO_FRAME_SECRET` and the configurator's address, the server asks
     `POST <configurator>/api/studio/frame` with `Authorization: Bearer <secret>` (30 s timeout,
     no redirects, 50 MB cap). Only the endpoint's fields are forwarded;
   - the frame is kept in the person's storage like an upload: `originals/<id>` (a master PNG byte for
     byte; a web AVIF as a lossless PNG) and `images/<id>` (the working copy, the same pixel size;
     WebP only when the PNG is over 3 MB). Both are checked to be the frame's own size;
   - the answer is `{id, url: /api/assets/<id>, width, height, source, view, finish}`.
4. Each tool uses the stored file: Key visual makes it the chosen view (and a saved angle); Line-up,
   Swap and Storyboard add it as a car view.

When the configurator sends no state, or the Studio has no secret, or the configurator refuses the
secret, the person reads **"This configurator isn't connected to the Studio yet."** and nothing else
is offered.

`STUDIO_FRAME_SECRET` is a server-only variable: never `NEXT_PUBLIC_…`, never in an answer, never
in a log line (the configurator's own refusal sentences are not passed on; only their status is
logged). Tests: `tests/real-frames.test.mjs`, `tests/accounts-access.test.mjs` (V9).

## The interior

The configurator's interior is a 360° panorama in its own viewer, not a frame in a sequence. Today:

- `studio:state` carries **no** yaw, pitch or field of view (its whitelist is brand, model, trim,
  colour, lighting, view, frameIndex, frameCount, interaction, variant);
- the frame endpoint answers `view: "interior"` with **422** (it does not return the panorama).

So the Studio does not guess: on the interior, "Use this view" says
"The interior view can't be taken from the configurator yet. Turn to the outside of the car, then
use this view." The projection from the panorama to the visible view is built
(`panoramaView`, `lib/studio-frame.ts`) behind `INTERIOR_FROM_PANORAMA`, which stays `false`.

### Follow-up for the configurator repository

1. Add these fields to `studio:state` on the interior view (`studio-bridge.js` whitelist and the
   page's `__nmesisStudioState()`), read from the panorama viewer at the moment of the message:

   | Field | Type | From | Meaning |
   | --- | --- | --- | --- |
   | `scene` | string | the viewer's current scene id | which panorama (for example the front or back seat) |
   | `yaw` | number, degrees | `viewer.getYaw()` | 0 is the panorama's centre column; positive turns right |
   | `pitch` | number, degrees | `viewer.getPitch()` | positive looks up |
   | `hfov` | number, degrees | `viewer.getHfov()` | the horizontal field of view |
   | `viewWidth` | integer, CSS px | the viewer container's width | with `viewHeight`, the visible aspect |
   | `viewHeight` | integer, CSS px | the viewer container's height | |

   If a scene's panorama is not a full sphere, also send its `haov`, `vaov` and `vOffset`
   (the Studio assumes 360 × 180 today).
2. Make `POST /api/studio/frame` answer `view: "interior"` with that scene's panorama file
   (the same bucket order, `X-Frame-Size` as for the other views) instead of 422.
3. Then, in the Studio: turn `INTERIOR_FROM_PANORAMA` on in `lib/studio-frame.ts`, compare one
   rendered view against the configurator at a few angles, and adjust the yaw sign if the viewer's
   convention differs from the one above.

### Also for the configurator

- `studio:ready` is sent before the car's frames have loaded, with `frameCount: 0` (seen on the Preview,
  2026-12-01). The Studio treats 0 as "not known yet" and leaves it out (the endpoint refuses 0), and
  "Use this view" always asks for a fresh `studio:state` first, so nothing breaks; but the bridge
  should send `studio:ready` once the frames are known, or leave `frameCount` out until then.

## Proof on the Preview (2026-12-01)

On the branch Preview with both variables set, against the real configurator, in Chromium:

| Tool | View taken | Route answer | Stored `images/` | Stored `originals/` | Bucket object (header · decoded) |
| --- | --- | --- | --- | --- | --- |
| Key visual | exterior, frame 12 of 201 | 200, `source: web` | PNG 1920 × 1080 | PNG 1920 × 1080 | AVIF 1920 × 1080 · 1920 × 1080 |
| Line-up (car 2, turned first) | exterior, frame 58 of 201 | 200, `source: web` | PNG 1920 × 1080 | PNG 1920 × 1080 | AVIF 1920 × 1080 · 1920 × 1080 |

The bucket object is the one the configurator's own manifest names for that trim, colour, lighting and
frame. `getDisplayMedia` was wrapped to count calls during the Line-up run: 0. No share prompt appeared.

## Owner steps

- Vercel, Preview and Production separately: `STUDIO_FRAME_SECRET` (Sensitive, the same value as the
  configurator's `STUDIO_FRAME_SECRET`), and `CONFIGURATOR_ORIGIN` (already set). Redeploy.
- Configurator server: `STUDIO_ORIGIN` set to the Studio's exact origin for that environment.
  One configurator server answers one `STUDIO_ORIGIN`, so a Preview Studio and the Production Studio
  cannot both be answered by the same configurator at once.
