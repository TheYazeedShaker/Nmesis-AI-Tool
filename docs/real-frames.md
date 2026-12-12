# Real frames: "Use this view"

Every car picture the Studio takes from a configurator is the configurator's own frame: the exact
object out of its bucket, at its own pixel size, with nothing drawn over it. There is no screenshot,
no tab capture and no crop any more, in Key visual, Line-up, Swap and Storyboard.

## How it works

1. The live frame loads the configurator with `?studio=1` (`studioFrameUrl`, `lib/configurators.ts`).
   The configurator then posts `studio:ready` (once) and answers every `studio:getState` with
   `studio:state`, to the Studio's origin only.
2. "Use this view" (Swap, Line-up, Story) and Generate in Key visual (which has no "Use this view": it takes the
   view itself) ask the frame for its state, wait up to
   1.5 s, and take the last state **that frame** sent (`components/editor/iframe-configurator.ts`).
   Messages from another origin or another window are ignored.
3. The page sends that state to `POST /api/frames/current` (`app/api/frames/current/route.ts`):
   - sign-in, company and plan first (`context`; viewers are read-only);
   - the state is checked field by field (`parseFrameState`, `lib/studio-frame.ts`);
   - the company must have that car (the same check as the car's picture: staff any live car,
     a client its own cars), else **404** before anything is asked;
   - the company's limits (below): **429** with a plain sentence, still before anything is asked;
   - with `STUDIO_FRAME_SECRET` and the configurator's address, the server asks
     `POST <configurator>/api/studio/frame` with `Authorization: Bearer <secret>` (30 s timeout,
     no redirects, 50 MB cap). Only the endpoint's fields are forwarded;
   - the frame is kept under its own prefix, `frames/<the person's storage prefix>` (below):
     `originals/<id>` (a master PNG byte for byte; a web AVIF as a lossless PNG) and `images/<id>`
     (the working copy, the same pixel size; WebP only when the PNG is over 3 MB). Both are checked to
     be the frame's own size, and both carry the frame's reference;
   - the answer is `{id, url: /api/assets/<id>, width, height, source, view, finish, reference}`.
4. Each tool uses the stored file: Key visual makes it the chosen view (and a saved angle); Line-up,
   Swap and Storyboard add it as a car view.

When the configurator sends no state, or the Studio has no secret, or the configurator refuses the
secret, the person reads **"This configurator isn't connected to the Studio yet."** and nothing else
is offered.

`STUDIO_FRAME_SECRET` is a server-only variable: never `NEXT_PUBLIC_…`, never in an answer, never
in a log line (the configurator's own refusal sentences are not passed on; only their status is
logged). Tests: `tests/real-frames.test.mjs`, `tests/accounts-access.test.mjs` (V9),
`tests/frame-limits.test.mjs`, `tests/frame-storage.test.mjs`, `tests/postgres.test.mjs` (frame counts).

## Limits per company (owner, 2026-12-03)

"Use this view" is limited per company, not per person or network (`lib/frame-limits.ts`, the one
config file):

- **60 a minute** per company;
- **a daily allowance** by plan: Starter 50, Growth 200, Enterprise 1,000. A plan whose entitlements
  carry `studio.frames_per_day` (or `studio_frames_per_day`; the dotted spelling wins) uses that
  whole number instead. A plan the table doesn't name gets Starter's;
- staff working inside a client's Studio count against that client; staff in Nmesis's own workspace
  are counted but never refused;
- the day is UTC. A view the configurator didn't send (or that couldn't be kept) goes back to the day;
  the minute keeps it;
- **the day counts distinct views, not requests** (owner, 2026-12-06). A view is its reference: car,
  trim, colour, lighting, view, frame and, for the interior, the look angle and size. Taking the same
  view again that day (Use this view again on the same angle, a regenerate that takes an expired
  frame again, another person in the company) is free for the day; it still counts towards the
  minute, and the configurator is still asked. An allowance of 0 refuses the day's first view too.

The count is one row per company per day in `studio.frame_counts` (migration 0014), written by one
atomic upsert in the request itself: it adds a view only while both limits have room, so requests at
once can never take more than the allowance. No timer, no job. Row level security as the other
company records: a company reads and writes only its own row, per environment.

Each view the Studio kept is recorded for the day in `studio.frame_views` (migration 0015: company,
day, environment and a 32-character hash of the reference; the same row level security). A request
for a view already there moves only the minute. A new view is counted first, then recorded once the
frame is kept; two requests for the same new view at once each hold one of the day's views until
one is recorded, and the other gives its back. Until migration 0015 runs, every request counts, as
before it (said once in the log).

**Generate reuses the view.** In Key visual's live mode, Generate first asks the configurator for
its state. If it still shows the view already taken (the same car, trim, colour, lighting, view and
frame, and the same look angle), that frame is used as it is: no new frame is taken and nothing is
counted. Any change takes the view again.

When a limit is reached the route answers **429** with a sentence the panel shows right under "Use
this view" (the button stays): "Your company has used today's 200 views from the configurator. More
tomorrow, or ask Nmesis to raise it." (or the minute's). Generate in Key visual's live mode says it
where Generate says why. If the counter can't be read the answer is 503 in plain words; until
migration 0014 runs, views are not counted (said once in the log). The configurator server's own
60 a minute per network stays as the Studio-wide ceiling.

## Keep the reference, expire the file (owner, 2026-12-03)

A frame is the configurator's own picture, so its file need not be kept: it can always be taken again.

- **Where:** `frames/orgs/<org>/users/<user>/images/<id>` and `…/originals/<id>`
  (`lib/frame-store.ts`). Frame ids are `frame-<uuid>`, so every route that reads a picture by id
  (`imageKey`, `lib/studio-server.ts`) finds a frame there and nothing else changes. The prefix sits
  at the top of the bucket because a lifecycle rule's prefix filter matches the start of a key only,
  and nothing under `orgs/` may ever expire. A bucket rule expires `frames/` after 7 days
  (docs/s3-setup.md, section 8). Frames kept before this change stay under `images/` and
  `originals/`; nothing is moved or back-filled.
- **The reference:** brand, model, trim, colour, lighting, view, frame index (and the interior's
  scene, yaw, pitch, field of view and visible size), kept as each frame file's S3 metadata. Every
  generation that used a frame (Key visual, Line-up, Swap, Story, with OpenAI, Google or Higgsfield)
  stores `frames: [{id, reference}]` on its record, read on the server from the frame's own file,
  never from the request.
- **Taken again (Key visual and Line-up):** before a generation, a regenerate or a variation, the page sends each frame's
  reference to the same route with `restore: <its id>`
  (`restoreFrames`, `components/editor/iframe-configurator.ts`). If the file is still there nothing
  is asked or counted. If it is gone, the frame is taken again through the same checks and limits and
  kept at its own id, so everything that holds the id works again. A car no longer in the Studio, or
  a colour or trim the configurator no longer has, is said in words (`lib/frame-words.ts`).
  Swap and Story (behind their switches) keep the reference on their records; their pages don't take
  a gone frame again yet.
- **Thumbnails** made from a frame (a swap's or story's first picture in the library) are kept with
  the person's thumbnails, so they outlive the file.

## The interior

The configurator's interior is a 360° panorama in its own viewer, not a frame in a sequence. The Studio
takes **the view the person is looking at** (owner, 2026-12-12):

1. on the interior, `studio:state` carries the scene and the look angle: `scene`, `yaw`, `pitch`,
   `hfov`, `viewWidth`, `viewHeight` (`INTERIOR_FIELDS`, `lib/studio-frame.ts`; checked field by field,
   angles to two decimals, yaw in −180…180; `frameIndex` may be left out there and is then 1);
2. the route forwards only the scene (with the car, trim, colour and lighting) to the frame endpoint,
   which answers with that scene's full equirectangular panorama (2:1; PNG, AVIF or JPEG);
3. the server draws exactly the visible view out of it (`panoramaView`: the viewer's rectilinear
   projection, yaw then pitch, the vertical field from the visible aspect, bilinear, across the ±180°
   seam, with sharp), at the visible aspect and the panorama's own detail: long side at least 1920 px
   where that is at most twice the panorama's detail, never under 1024 or over 3840 (`interiorSize`);
4. that picture is kept and used like any frame: the same limits, the same storage and expiry, the
   reference with the scene and look angle, Generate taking the current view (and reusing it while
   the configurator still shows the same angle), Line-up, Swap and Storyboard adding it as a car view.
   Its label is the scene ("Interior · front seat").

**The fallback.** A configurator that sends the interior without these fields, or whose endpoint still
answers the interior with 422, is not guessed at: the person reads "The interior view isn't connected
to the Studio yet, so take the view from the outside of the car." Nothing is counted for a state
without the fields, and the configurator is not asked.

**The contract for configurators** (the exact `postMessage` fields, a reference snippet for a
Pannellum-like viewer, and what the endpoint returns for `view: "interior"`) is in
`docs/configurator-interior-bridge.md`. Tests: `tests/real-frames.test.mjs` (validation, the size,
the projection at known directions, the seam, the fallback) and `tests/accounts-access.test.mjs` (V9,
the route end to end).

**Nothing works today without the configurator's change** (checked 2026-12-12). The configurator is on
another origin, so the Studio can't read its viewer; its `studio:state` says nothing about the scene or
the angle, and its endpoint refuses the interior. The Studio reads only the car's settings and exterior
manifest from the configurator; even with a panorama's address, it could only draw a guessed angle,
not the person's view, or ask the person to choose the angle again in a second viewer of its own.
Neither is the view the person is on, so the Studio waits for the two small changes above.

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

- Run migration 0014 (`npm run db:migrate`) once: the shared database serves Preview and Production.
- Add the `frames/` lifecycle rule to each environment's bucket (docs/s3-setup.md, section 8).
- To give a plan its own allowance, add `studio.frames_per_day` (a whole number) to that plan's
  features in the admin. Without it the plan's default above applies.

- Vercel, Preview and Production separately: `STUDIO_FRAME_SECRET` (Sensitive, the same value as the
  configurator's `STUDIO_FRAME_SECRET`), and `CONFIGURATOR_ORIGIN` (already set). Redeploy.
- Configurator server: `STUDIO_ORIGIN` set to the Studio's exact origin for that environment.
  One configurator server answers one `STUDIO_ORIGIN`, so a Preview Studio and the Production Studio
  cannot both be answered by the same configurator at once.
