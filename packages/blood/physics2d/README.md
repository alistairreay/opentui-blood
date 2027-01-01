# physics2d: rigid bodies in two dimensions

Boxes, circles and convex shapes that fall, turn, slide, bounce and pile up. OpenTUI's physics demos use the JavaScript
packages Rapier or Planck for this; Blood has none, so this is its own, built the way Box2D and Planck are.

```blood
let world = physics2d.World.new()
let ground = world.create_body(.{ kind: .Static, position: math.Vec2.new(0.0, -8.0) })
let _ = world.add_box(ground, 30.0, 0.4)
let crate = world.create_body(.{ position: math.Vec2.new(0.0, 5.0), linear_damping: 0.1 })
let _ = world.add_box(crate, 1.0, 1.0, .{ density: 1.0, friction: 0.7, restitution: 0.3 })
world.apply_impulse(crate, math.Vec2.new(2.0, 0.0))
// Each frame:
world.step(1.0 / 60.0)
let (at, angle) = (world.position(crate), world.angle(crate))
```

- Static, kinematic and dynamic bodies, each with any number of shapes; mass and inertia come from the shapes.
- Friction, restitution, density, damping, gravity per body, impulses, forces and torques.
- Heaps that come to rest go to sleep. Quick, small bodies do not pass through thin ones.
- `World.touching` and `World.body_at` for finding out what is where.
- No joints, sensors, collision filters or concave shapes (give a body several convex ones), and no rolling friction: a ball
  on a flat floor rolls on unless it is damped.

A step takes about 0.18 ms with 100 boxes in a heap and 0.8 ms with 400 (see `bench3d/more.blood`; Xeon 2.10 GHz, one core).
