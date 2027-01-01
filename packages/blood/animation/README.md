# animation

OpenTUI's `Timeline` and easing functions for Blood. An `Engine` owns the timelines and the numbers they change.

```blood
let engine = animation.Engine.new()
let panel = engine.target([("x", 30.0)])
let slide = engine.timeline(.{ duration: 700.0 })?
let _ = engine.add(slide, [panel], [("x", 0.0)], .{ duration: 700.0, ease: .OutBounce, on_complete: true })
// On Event.Tick (opentui.run(mut ui, .{ tick_ms: 16 })):
if engine.tick(elapsed_ms) {
    ui.set_translate(node, engine.value(panel, "x").to_i32(), 0)
    for event in engine.take_events() { if event is .Complete { .. } { done = true } }
}
```

The original's callbacks are events here: set `on_start`, `on_update`, `on_loop` or `on_complete` to get them, and use
`engine.call(timeline, "name", at)` for a callback at a time. `sync` plays one timeline inside another.

With no steady `tick_ms`, let the engine say when it needs the next tick, as the original asks its renderer for frames only
while something plays:

```blood
if engine.due_in() is .Some(ms) { ui.wake_after(ms) }
```

`unregister` and `update_timeline` move a timeline by hand, and `on_state` queues what the original tells state change
listeners. One `Engine` belongs to one `Ui` by being kept beside it, so there is no `attach`.
