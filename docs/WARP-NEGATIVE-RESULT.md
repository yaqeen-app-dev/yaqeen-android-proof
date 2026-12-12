# Measured negative result: a spline warp cannot carry a 90 degree posture change

Status: closed. Do not re-run this as a route to the prayer figure. The numbers below are why.

## What was tested

One generated still (the sujud frame from the image model) driven through a rise to a standing torso by a
planar skeleton measured off that still: bone lengths held fixed, joints rotated, cloth points riding their
nearest bone rigidly, a thin-plate spline re-solving the whole image every frame. Nine frames, full
resolution 1122x1402.

## The measurement

Tearing is not a matter of opinion here. For every frame the Jacobian of the warp was computed on a grid
over the figure. Where the determinant goes to zero or below, the map folds: two source pixels land on one
output pixel, which is what a tear or a smear is made of.

| torso rotation | t | folded area | det min | det max | min linear scale |
|---|---|---|---|---|---|
| 4.5° | 0.05 | 0.0% | 0.951 | 1.039 | 0.975 |
| 9.0° | 0.1 | 0.0% | 0.805 | 1.13 | 0.897 |
| 13.5° | 0.15 | 0.0% | 0.563 | 1.242 | 0.75 |
| 18.0° | 0.2 | 0.0% | 0.269 | 1.297 | 0.519 |
| 22.5° | 0.25 | 1.3% | -0.148 | 1.178 | 0.044 |
| 27.0° | 0.3 | 5.66% | -0.381 | 1.138 | 0.017 |
| 31.5° | 0.35 | 11.87% | -0.462 | 1.193 | 0.006 |
| 36.0° | 0.4 | 18.85% | -0.57 | 1.264 | 0.003 |
| 40.5° | 0.45 | 24.4% | -0.721 | 1.353 | 0.016 |
| 45.0° | 0.5 | 29.2% | -0.828 | 1.465 | 0.011 |
| 49.5° | 0.55 | 32.67% | -0.876 | 2.06 | 0.017 |
| 54.0° | 0.6 | 28.79% | -1.378 | 2.629 | 0.022 |
| 58.5° | 0.65 | 19.5% | -1.954 | 2.852 | 0.007 |
| 63.0° | 0.7 | 17.43% | -2.594 | 4.753 | 0.011 |
| 67.5° | 0.75 | 17.18% | -4.267 | 10.359 | 0.018 |
| 72.0° | 0.8 | 11.34% | -31.115 | 47.506 | 0.016 |
| 76.5° | 0.85 | 4.65% | -33.796 | 165.602 | 0.035 |
| 81.0° | 0.9 | 4.05% | -45.197 | 79.082 | 0.011 |
| 85.5° | 0.95 | 5.94% | -62.151 | 37.29 | 0.025 |
| 90.0° | 1.0 | 8.2% | -60.241 | 29.435 | 0.011 |

Sweep at 4.5 degree steps, 8,450 sample points per frame.

## Verdict

- Clean up to 18 degrees of torso rotation per keyframe: zero folded area.
- First fold at 22.5 degrees.
- At 45 degrees nearly a third of the sampled area is folded.
- At 90 degrees the folded area drops but the fold depth is extreme (determinant to -60): that is the smearing.

The failure is not uniform. It localises at the ends of chains: the wrist and the neck go first, because a
small positional error on a short bone is a large rotation. The torso survives further than the hands. The
cloth is the second failure: hem points riding one bone rigidly are pulled two ways at the hip and crease.

## What this means for planning

About 15 degrees of rotation per keyframe is the usable budget. A sujud to standing move is roughly 90
degrees of torso, so it needs six stills, not two, for the warp to hold at every step.

## A short dissolve is not the answer either

Measured on the same two stills: the two figure masks overlap by an intersection-over-union of 0.285, 58.9%
of the sujud body is not where the standing body is, the centroid of the figure moves 98.6 px, and 69.8% of
the body area differs by more than 30 levels. A blend of the two therefore has to show both bodies at once.
The 6 fps cut confirms it: a double exposure, not motion.

## Caveats, stated so the result is judged rather than trusted

- The control points were hand-measured off the still. A real pipeline fits the rig to the image. A misplaced
  joint tears the cloth for reasons that belong to the measurement, not the technique. The 11 degree frame is
  clean, which says the skeleton is close, not exact.
- This drove one still the whole 90 degrees. Between two real stills the error is split across both ends, but
  the math and the fold are the same, so the verdict is not expected to change.

## Reproduce

`scripts/warp-test.py` and `scripts/dissolve-test.py` in the app repo (untracked, not part of the app).
