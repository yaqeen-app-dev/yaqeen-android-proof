# What one generated clip has to satisfy to drop into the app

Written 12 Dec 2026, before asking the image model for motion. Everything here is measured off the app or
read out of its source, except the two items marked unproven.

## The box the figure has to fill

- Measured in the running app at a 360 px wide phone: the figure stage is **326 x 304 CSS px**, aspect
  **1.072** (15:14, slightly wider than tall). The stage's height rule is `min(38vh, 330px)`, so it does not
  grow past 330 px on a tall phone, and it narrows on a narrow one.
- The widest it gets on a common phone (412 px viewport) is about 378 x 352 CSS px.
- Device pixel ratio is 2 on the phones in use here, 3 on the sharpest ones.

So: **deliver a master at 1080 x 1008 px, ship an encode at 720 x 672 px.** The master covers a 3x phone; the
720 encode is what the app plays, and it is 2.2x the CSS box, which is enough that nothing looks soft.

## Background: flat, single colour, no floor, no shadow

The stage behind the figure is not a flat colour and not one colour across the app:

- the stage is `radial-gradient(120% 90% at 50% 0%, #131E33 0%, #0B1220 70%)` with a 1 px gold border
  (`rgba(201,162,39,.35)`) and a 22 px radius;
- the app has six themes (`dark-gold`, `night`, `night-read`, `amoled`, `light`, `contrast`), one of which is
  light (#faf7ef) and one pure black.

A clip with a baked background therefore only works on one theme and looks pasted on the other five. An alpha
channel is not an option either: a `<video>` in an Android WebView does not play alpha.

So the model must deliver on a **flat, evenly lit chroma green (#00B140), no gradient, no vignette, no
floor, no cast shadow, no green spill on the garment**. The app keys the green out at runtime and composites
the figure over its own stage, in every theme.

- No floor and no shadow in the clip: the app already draws both (`.sf-floor` is a gold hairline,
  `.sf-shadow` an ellipse at 50% black) and a baked one cannot match six themes.
- The keying is the risk to prove first. If the edge on a moving robe fringes, that is the thing that kills
  this route, and it will be visible on the first clip.

## Length, rate, and the join

- **30 fps minimum.** 24 only if the model cannot do 30; a figure at 12-15 fps reads as a stutter, which is
  the slideshow problem again.
- **1.2 to 3.0 s per transition.** Today the drawn figure takes 720 ms to move plus 200 ms to settle; a real
  body moving at a natural speed needs about 1.5 s for a sujud.
- The **first and last frame must be the resting pose** of the neighbouring clips, exactly. A hold, a replay
  or a loop then has nothing to jump across. This is the requirement most likely to be missed by a model that
  is asked for "a man prostrating".

## Container and codec

- **MP4, H.264 (AVC), yuv420p, faststart (moov atom at the front).** This is the format the Android platform
  decoder handles without negotiation, and it plays in the web build too.
- Not HEVC, not ProRes, not VP9 with alpha, not AV1: each of those either needs a licence, is missing on some
  devices, or cannot carry alpha in a WebView `<video>`.
- The app already uses `<video>` in two screens (the rug-alarm camera and the qibla camera), so the element
  works in this WebView. Neither of those plays a file, so file playback is the unproven part.

## Cost

At 720 x 672, 30 fps, 2 s, CRF 23, a clip lands around **0.4 to 1 MB**. Sixteen postures would add 8 to
16 MB to an APK that is 28.4 MB today. The honest option is to ship only the transitions the prayer guide
actually plays (a handful), not all sixteen.

## Behaviour the app needs

- `muted playsinline autoplay` with a `poster` frame, because a WebView will not autoplay with sound and a
  blank first frame looks broken.
- **Reduce motion**: the app already switches animation off app-wide for users who ask. The clip's first frame
  has to be a valid still so those users get a still figure, not a frozen half-second in.
- One clip per transition, not one long clip of the whole prayer, so a step can be held, repeated and read at
  the user's pace.

## Unproven, and how it gets proven

1. **Playback on the Android emulator.** This environment renders with SwiftShader and has no GPU, so H.264
   decode there may be software and slow. A frame time from the emulator is owed on the first real clip, and
   it is a real number or it is not reported.
2. **Edge quality after keying.** Green spill on a cream thobe against a green screen is the specific risk.
   The first clip decides it.

Neither can be settled without a clip, and neither is a reason to ask for a different format yet.
