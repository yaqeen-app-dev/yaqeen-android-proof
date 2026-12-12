# Free figure route: pipeline and negative result

Status: stopped 2026-12-12 by decision. The body works. The garment does not.
Keep this so nobody repeats the three failed attempts below.

## What was installed (all free, no account, no licence risk)

| Thing | Source | Size | Licence |
| --- | --- | --- | --- |
| Blender 4.2.1 LTS | download.blender.org/release/Blender4.2/blender-4.2.1-linux-x64.tar.xz | 352 MB | GPL |
| MPFB 2.0.18 | extensions.blender.org (Blender extension) | 46 MB | code GPL, assets CC0 |
| MakeHuman system assets | files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip | 280 MB | CC0 |

MPFB output is CC0: "Can I sell models made with MPFB? Yes." No attribution, no sales cap.

Install, headless:

```
tar -xf blender-4.2.1-linux-x64.tar.xz
blender --command extension install-file --repo user_default --enable mpfb.zip
unzip -qo makehuman_system_assets_cc0.zip \
  -d ~/.config/blender/4.2/extensions/user_default/mpfb/data/asset_packs/makehuman_system_assets
```

The asset pack must sit at `data/asset_packs/<pack name>/` with its `clothes/`, `skins/`,
`hair/`, `proxies/` subfolders. MPFB does not see a pack unpacked anywhere else.

## The body

```python
bpy.ops.preferences.addon_enable(module="bl_ext.user_default.mpfb")
from bl_ext.user_default.mpfb.services.humanservice import HumanService
macro = {"gender":0.0,"age":0.5,"muscle":0.55,"weight":0.5,"height":0.55,
         "proportions":0.5,"cupsize":0.5,"firmness":0.5,
         "race":{"african":0.15,"asian":0.0,"caucasian":0.85}}
human = HumanService.create_human(macro_detail_dict=macro, scale=0.1, feet_on_ground=True)
bpy.ops.mpfb.add_standard_rig()
```

Notes that cost time to discover:
- `macro_detail_dict` needs `race` as a nested dict. Any unknown key raises `ValueError`.
- The result is 19,158 vertices, about 1.68 m with `height` 0.55. It is a single parameter to 1.78.
- The rig is 130-plus bones: `spine01` to `spine05`, `neck01` to `neck03`, `head`, `jaw`,
  `upperarm01/02.L`, `lowerarm01/02.L`, `wrist.L`, three-bone fingers on every digit,
  `upperleg01/02.L`, `lowerleg01/02.L`, `foot.L`, `toe1-1.L`. Bone names are MakeHuman's,
  not UE Manny's, so the pose spec needs a name map.
- Clothes load with `bpy.ops.mpfb.load_clothes(filepath=<name>.mhclo)` and are auto-fitted and
  rigged to the human. Hair and shoes load the same way from `hair/` and `clothes/shoesNN`.
- Skin: the pack has `.mhmat` shaders and plain diffuse PNGs. Wiring the diffuse PNG into a
  Principled BSDF base colour is enough at card size and avoids the shader-graph work.

## Posing without knowing the bone axes

Bone roll differs per bone, so guessing "rotate X by 70" fails. Point the bone at a target
instead, parent-first, and the axes stop mattering:

```python
def aim(name, target):
    pb = arm.pose.bones[name]
    bpy.context.view_layer.update()
    head = arm.matrix_world @ pb.head
    d = (Vector(target) - head).normalized()
    m = pb.matrix.copy()
    y = (m.to_3x3() @ Vector((0,1,0))).normalized()
    q = y.rotation_difference(d)
    nm = q.to_matrix().to_4x4() @ m
    nm.translation = m.translation
    pb.matrix = nm
    bpy.context.view_layer.update()
```

Call `bpy.context.view_layer.update()` before reading `pb.head` and after writing `pb.matrix`,
or the next bone aims from a stale parent. Lower the whole figure for kneeling poses with
`arm.location.z -= 0.5`; the root does not move on its own.

## Camera and light, matched to the app

The app's figure SVG uses `viewBox` equal to the figure's own bounding box with
`preserveAspectRatio="xMidYMid meet"` and a floor line at the bottom, inside a 326x304 CSS box.
So frame the figure to the box's limiting dimension with about 6 per cent margin:

```python
cam.data.type = 'ORTHO'
cam.data.ortho_scale = max(H, W) * 1.08 * (326/304)
```

Background is the app's own navy `#0B1220`. Three area lights (key, fill, rim) at the values in
`three.py`. Cycles, CPU, 64 samples, denoise: **six seconds a frame** at 326x304 on this box.
That is fast enough to iterate on poses freely.

## What worked

- The body reads as a man at 326x304. Correct male silhouette, clothing reads as cloth, lighting
  sits on the navy the way the rest of the app does.
- The rig is good enough to drive from the pose spec: 130 bones, real fingers, a five-bone spine.
- The pipeline is reproducible in about ten minutes of installs and six seconds a frame.

## What failed: the garment, in three attempts

The robe is the whole problem, and it is not a body problem.

**Attempt 1, unbound lofted tube.** Loft a closed tube around the body's cross-sections from
waist to ankle, widen towards the hem, subdivide, displace for folds. Standing: correct, and
arguably good. Kneeling: a rigid white cone with the man inside it, because the garment does not
follow the body. This is the frame where sujud is a cone with a head poking out of the bottom.

**Attempt 2, cloth simulation.** Cloth modifier on the skirt, waist ring pinned, body as a
collision object, 45 frames baked. It ballooned into a table shape within twenty frames: no
self-collision, gravity pulling a closed tube outward, and a pin ring that only holds the top.

**Attempt 3, bound to the rig with automatic weights.** `parent_set(type='ARMATURE_AUTO')`.
Sujud and jalsa now hold together as shapes, which is why this is the version in the evidence
frames, but the weights spread to the arms and legs: standing it clings like trousers and loses
the robe, sitting the shoulders inflate like a duvet.

## What would actually fix it

Not a body problem and not a quick one:
1. a small skirt bone chain (4 to 6 bones from waist to hem) with hand-painted weights, so the
   robe folds at the hips and knees instead of following the legs, or
2. a per-pose cloth bake tuned by someone who does it for a living, with self-collision, correct
   pinning at the waist and shoulders, and a collision body that includes the folded legs.

Both are hours of skilled work. That is exactly the 3D-artist job the free route was meant to
avoid, and it is why the route was stopped rather than pushed further.

## The comparison that came out of it

| Route | Cost | Garment | Body |
| --- | --- | --- | --- |
| Bought character (CGTrader, Realistica) | $14.50 | already worn, rigged with the body | 60k polys, UE Manny skeleton |
| Free (MPFB + own thobe) | $0 | unsolved, three attempts failed | CC0, 130-bone rig, good enough at card size |

The bought character is cheaper than the problem it removes. The free body is worth keeping for
anything where the garment is not the point.

## Files

- `three.py` in this session: body, thobe tube, three poses, camera, lights, render.
- Evidence frames: qiyam, sujud, jalsa at 326x304 on #0B1220.
