# Configurator ↔ Studio: the interior (360°) view

What a configurator must do so the Studio can take **the interior view the person is looking at** and
generate from it (Key visual, Line-up, Swap, Storyboard). The exterior contract is in
`docs/real-frames.md`; this adds the interior. It is generic: any configurator whose interior is an
equirectangular panorama in a viewer with a Pannellum-like API (`getYaw`, `getPitch`, `getHfov`,
`getScene`, `getContainer`) can paste the snippet below.

Two small changes on the configurator, nothing else:

1. on the interior, `studio:state` also says **which scene** and **where the person looks** (below);
2. its frame endpoint answers `view: "interior"` with **that scene's panorama file**.

The Studio does the rest on its own server: it draws exactly the visible view out of the panorama
(`panoramaView`, `lib/studio-frame.ts`), keeps that picture like any other frame and uses it as the
generation source. Until a configurator sends these fields, the Studio says, in one sentence, that the
interior view isn't connected yet, and asks the configurator for nothing.

## 1. The `studio:state` message on the interior

The Studio frames the configurator with `?studio=1` and posts `{type: "studio:getState"}` to it. The
configurator answers, **to the Studio's exact origin only**, with:

```js
{ type: 'studio:state', state: { /* the fields below */ } }
```

| Field | Type | Required on the interior | Meaning |
| --- | --- | --- | --- |
| `brand`, `model` | string, `[A-Za-z0-9_-]{1,64}` | yes | the car's ids, as for the exterior |
| `view` | `"interior"` | yes | |
| `scene` | string, letters, digits, space, `_ . ( ) & + -`, up to 80 | yes | the viewer's current scene id (for example `front_seat`, `rear_seat`); the endpoint receives it back |
| `yaw` | number, degrees, −360…360 | yes | the viewer's `getYaw()`: **0 is the panorama image's centre column, positive turns right** |
| `pitch` | number, degrees, −90…90 | yes | the viewer's `getPitch()`: **positive looks up** |
| `hfov` | number, degrees, 1…179 | yes | the viewer's `getHfov()`: the **horizontal** field of view |
| `viewWidth`, `viewHeight` | whole numbers, CSS px, 1…16384, aspect between 1:4 and 4:1 | yes | the viewer container's visible size; only its aspect is used (the vertical field of view follows from it) |
| `frameIndex` | whole number ≥ 1 | no | the interior has no frame sequence; left out, it is 1 |
| `trim`, `colour`, `lighting` | string | no | sent back to the endpoint, so it can answer the panorama of that trim and colour if they differ |

Anything else is dropped. A field out of range is refused in plain words ("The configurator sent a
view the Studio can't read."). If any of `scene`, `yaw`, `pitch`, `hfov`, `viewWidth`, `viewHeight` is
missing, the interior is "not connected yet".

The Studio rounds the angles to two decimals and brings yaw into −180…180, so the same view is the same
view (taking it again the same day is free under the company's daily allowance).

**Conventions to check in your viewer.** The numbers above are Pannellum's own: `getYaw()` is measured
from the centre column of the equirectangular image, increasing to the right, and `northOffset` only
moves the compass. If your viewer shifts the image horizontally (a yaw offset that is not just a
compass), send the yaw relative to the image's centre column. Send the field of view that is actually
on screen (after zoom), and the container's size at the moment of the answer.

## 2. Reference snippet (paste into the page that hosts the viewer)

It answers `studio:getState` on every view. `carState()` is whatever the configurator already sends for
the exterior (brand, model, trim, colour, lighting, view, frameIndex, frameCount); `panoramaViewer()`
returns the interior viewer while the interior is on screen, else `null`. Set `STUDIO_ORIGIN` per
environment (the same value as the configurator server's `STUDIO_ORIGIN`).

```js
(function studioBridge() {
  var STUDIO_ORIGIN = 'https://studio.example.com'; // the Studio's exact origin for this environment
  if (new URLSearchParams(location.search).get('studio') !== '1' || window.parent === window) return;

  function round2(n) { return Math.round(n * 100) / 100; }

  function interiorFields(viewer) {
    var box = viewer.getContainer().getBoundingClientRect();
    return {
      view: 'interior',
      scene: String(viewer.getScene()),
      yaw: round2(viewer.getYaw()),
      pitch: round2(viewer.getPitch()),
      hfov: round2(viewer.getHfov()),
      viewWidth: Math.max(1, Math.round(box.width)),
      viewHeight: Math.max(1, Math.round(box.height))
    };
  }

  function studioState() {
    var state = Object.assign({}, carState());   // the configurator's own exterior state
    var viewer = panoramaViewer();                // null unless the interior is on screen
    if (viewer) Object.assign(state, interiorFields(viewer));
    return state;
  }

  function send(type) {
    window.parent.postMessage({ type: type, state: studioState() }, STUDIO_ORIGIN);
  }

  window.addEventListener('message', function (event) {
    if (event.origin !== STUDIO_ORIGIN || event.source !== window.parent) return;
    if (event.data && event.data.type === 'studio:getState') send('studio:state');
  });

  // Once the car (and its frames) are known:
  send('studio:ready');
})();
```

Only these two message types are read, only from the framed configurator's own origin and window.

## 3. The frame endpoint for `view: "interior"`

The Studio's server asks, as for the exterior:

```
POST <configurator>/api/studio/frame
Authorization: Bearer <STUDIO_FRAME_SECRET>
Accept: image/png, image/avif, image/jpeg
Content-Type: application/json

{"state":{"brand":"demo","model":"suv","trim":"base","colour":"Demo_Grey","lighting":"Studio","view":"interior","frameIndex":1,"scene":"front_seat"}}
```

Only the scene goes; the look angle stays in the Studio. Answer with that scene's panorama:

- **200**, the body the panorama file itself, the highest resolution available (8192 × 4096 is a good
  size; up to 50 MB);
- a **full-sphere equirectangular** image, **2:1** (360° × 180°), its centre column at yaw 0, the
  same image the viewer shows. A partial panorama is refused ("isn't a full 360° panorama");
- `Content-Type: image/jpeg`, `image/png` or `image/avif`, matching the bytes;
- `X-Frame-Size: <width>x<height>` (checked against the file), and `X-Frame-Source: master` or `web`
  (optional);
- within 30 s, with no redirect.

Refusals (the Studio shows its own sentence, never the configurator's): **401** wrong secret ("not
connected"), **404** no such scene, **400** unreadable state, **429** too many, **422** "no interior
here yet" (the Studio then says the interior view isn't connected yet).

## 4. What the Studio does with it

- It draws the visible view with the viewer's projection (rectilinear; yaw about the vertical, then
  pitch; horizontal field `hfov`, vertical `2·atan(tan(hfov/2)·viewHeight/viewWidth)`), bilinear,
  across the ±180° seam, on its own server (sharp). A very large panorama is reduced first.
- The picture has the visible aspect at the panorama's own detail at the centre of the view: its long
  side is at least 1920 px where that is at most twice the panorama's detail, never under 1024 px and
  never over 3840 px. An 8192-wide panorama at a 90° field gives about 2600 px; a 4096-wide one 1920.
- It is kept like any frame (`frames/…`, expires after 7 days) with its reference, scene and look angle
  included, so a regenerate takes the same view again from the same panorama. It counts against the
  company's limits like any view.

## 5. Checking a new configurator

1. Open Key visual on the interior, look somewhere distinctive (a screen, a badge), press Generate:
   the car picture under the result must be what the viewer showed.
2. Repeat at yaw about 0, 90 and −90, pitch about +30 and −30, zoomed in and out, and once looking
   across the panorama's back seam (yaw about 180).
3. If the picture is mirrored left to right, the viewer's yaw grows to the left: send `-yaw`.
