# Porting an effect

The engine is done and proven: nine effects built on it (wipe, highlight, slide, slice, pour,
expand, burn, smoke, laseretch) print exactly the bytes ttfx prints. What is left is to turn the
other `ttfx/src/effects/*.rs` files into `effects/*.blood`, one file each.

**You edit only `effects/<name>.blood`.** It exists already as a placeholder, and the registry, the
golden test and the tools already know it. Setting `X.PORTED` to true switches the test on.

1. Read `effects/<name>.rs` in ttfx (port from this, not from `src/fx`). Use the Python
   `tte-7a91dd9/terminaltexteffects/effects/effect_<name>.py` to understand it.
2. Read the finished effect most like it: `pour` (paths and scenes), `expand` (events, synced
   scene), `burn` (callbacks, particles, tree), `laseretch` (curves, added characters), `smoke`
   (fill characters, flood), `wipe` (sequence easer).
3. Rewrite everything below the namespace line of your file and set `PORTED` to true.
4. Check it, in this order:

```sh
export PATH="$HOME/.local/blood:$PATH"
blood check .
blood run --release saver.tools.golden.main -- 100x30 <name>    # must say "identical"
blood run --release saver.tools.golden.main -- 200x50 <name>    # this too
blood run --release saver.tools.speed.main -- 274 67 <name>     # slowest tick well under 8333 us
blood test
blood lint                                                      # must find nothing
```

Run them from the repository root. `identical` means the whole output, every frame to the end, has
the length and SHA-256 that ttfx published for seed 1. There is no partial credit: a wrong draw,
tick or colour anywhere changes it. At 400x100 some streams run to gigabytes (pour is 11 GB, 35 s);
use that size only to settle a doubt.

## What to leave out

The screensaver always runs effects with their default options and ignores colours in the art.

- Write the defaults from the `#[arg(...)]` lines as constants. Skip branches that only other
  options reach. Say nothing about them.
- `dynamic` is always false: port the `else` branch. Drop `uses_pre`, `input_fg`, `input_bg`,
  `xterm`, `no_color` and bold.
- `has_input_colors` and the like: for an uncoloured art they are false. `is_burnable` became
  `symbol == ' '`.
- `Result` and `map_err` go: wrong use of the engine traps instead.

## Shape of an effect

```blood
pub const Rain.PORTED: bool = true

pub struct Rain { /* state */ }

pub fn Rain.new() -> Rain { /* empty */ }

pub fn Rain.build(mut r: Rain, mut ctx: saver.engine.Ctx) { /* Rust: build */ }

pub fn Rain.next_frame(mut r: Rain, mut ctx: saver.engine.Ctx) -> bool {
    if /* over */ { return false }
    /* this tick's logic */
    ctx.update()
    ctx.frame()
    true
}
```

`Some(ctx.frame())` is `ctx.frame()` then `true`; `None` is `false`. `new` runs for all 37 effects at
start, so allocate in `build`. Everything in Rust's `new` that depends on config can be a constant.

All effects share the namespace `saver.effects`: **prefix every constant, helper and type with
your effect's name** (`RAIN_SYMBOLS`, `priv fn rain_drop`, `struct RainColumn`).
`effects/common.blood` has `at(column, row)`, `over_text(ctx, spectrum, direction)` (the final
gradient over the text box) and `PURPLE_TO_WHITE` (8A008A, 00D1FF, FFFFFF).

## Rust to Blood

`ctx.terminal.arena[id.0 as usize]` is `ctx.chars[id]`; a `CharId` is a `u64`.

| ttfx | here |
|---|---|
| `ch.input_symbol`, `" "` | `ctx.chars[id].symbol`, `' '` (one code point, `u32`) |
| `ch.input_coord`, `ch.motion.current_coord` | `.home`, `.coord` |
| `ch.motion.set_coordinate(c)` | `ctx.chars[id].coord = c` |
| `ch.layer`, `ch.is_fill_character` | `.layer`, `.is_fill` |
| `ch.animation.current_character_visual.symbol` / `.colors` | `.visual.ch`, `.visual.fg`, `.visual.bg` |
| `ch.neighbors.north` ..., `None` | `.north` ..., `saver.engine.NO_CHARACTER` |
| `Color::from_hex("8A008A")`, no colour | `0x18A008A` (**leading 1**), `0` |
| `terminal_background_color` | `0x1000000` |
| `ColorPair::new(fg, bg)` | two arguments `fg, bg`; `bg` may be left out |
| `Gradient::new(&stops, &steps, ..)`, `with_steps(&stops, n, l)` | `saver.engine.gradient(stops, steps)`, `gradient(stops, [n], l)`; the result **is** the spectrum |
| `get_color_at_fraction(f)` | `saver.engine.colour_at(spectrum, f)` |
| `build_coordinate_color_mapping(..)`, `.get(&c)` | `over_text(..)` or `saver.engine.ColourMap.new(..)`, `.at(c)` (0 outside) |
| `Animation::adjust_color_brightness(&c, b)` | `saver.engine.adjust_brightness(c, b)` |
| `set_appearance(.., Some(sym), Some(pair))` | `ctx.chars[id].set_appearance(symbol, fg, bg)` |
| `new_scene(loop, sync, ease, "x", ..)` | `ctx.chars[id].new_scene(id: X, looping: .., sync: .Step, ease: .Some(..))`; name only what differs |
| `new_scene(.., "", ..)` | `let scene = ctx.chars[id].new_scene()` |
| `scene.add_frame(sym, n, params)` | `ctx.chars[id].add_frame(scene, symbol, n, fg, bg)` |
| `scene.apply_gradient_to_symbols(&syms, n, Some(&fg), None)` | `ctx.chars[id].apply_gradient(scene, symbols, n, fg)`; only a background: `.., [], bg` |
| `scene.reset_scene()` | `ctx.chars[id].reset_scene(scene)` |
| `scene.sync = ..`, `scene.is_looping = ..` afterwards | `let s = ctx.chars[id].scene_slot(scene)`, then `ctx.chars[id].scenes[s].sync = ..` |
| `motion.new_path(speed, ease, layer, hold, loop, "x")` | `ctx.chars[id].new_path(id: X, speed: .., ease: .Some(..), layer: .Some(2), hold: .., looping: ..)` |
| `path.new_waypoint(c, None, "")` | `ctx.chars[id].path_to(path, c)` |
| `path.new_waypoint(c, Some(vec![k]), "")` | `ctx.chars[id].path_curve_to(path, c, k)` |
| `paths.get("x").waypoints[0].coord` | `ctx.chars[id].waypoint(X, 0)` |
| `paths.remove("x")`, `paths.clear()`, `scenes.clear()` | `.remove_path(X)`, `.clear_paths()`, `.clear_scenes()` |
| `paths.keys()`, `.len()`, `.contains_key("x")` | `.paths[i].id`, `.paths.len()`, `.has_path(X)` |
| `motion.active_path.is_none()`, `active_scene` | `.active_path == saver.engine.AUTO`, `.active_scene` likewise |
| `deactivate_path(None)` / `(Some(p))`, scenes alike | `.deactivate_path()` / `.deactivate_path(p)`, `.deactivate_scene()` |
| `ctx.register_event(id, Event::PathComplete, CallerKey::Path(p), EventAction::ActivateScene(s))` | `ctx.chars[id].on(.PathComplete, p, .ActivateScene(s))` |
| `EventAction::SetLayer(n)`, `SetCoordinate(c)`, `ResetAppearance` | `.SetLayer(n)`, `.SetCoordinate(c)`, `.ResetAppearance` |
| `ctx.chain_paths(id, &paths, loop)` | `ctx.chars[id].chain_paths(paths, looped)` |
| `ctx.activate_path(self, id, p)`, `activate_scene`, `update`, `tick`, `motion_move`, `step_animation` | `ctx.activate_path(id, p)`, `activate_scene`, `update`, `tick`, `move_one`, `animate` (but see Callbacks) |
| `terminal.set_character_visibility(id, v)` | `ctx.set_visible(id, v)` |
| `terminal.add_character(sym, c)` | `ctx.add_character(symbol, c)` |
| `terminal.get_characters(rng, filter, CharacterSort::X)` | `ctx.get_characters(.X)`, `ctx.get_characters(.X, inner_fill: true, outer_fill: true)` |
| `terminal.get_characters_grouped(filter, CharacterGroup::X)` | `ctx.get_characters_grouped(.X, ..)` |
| `terminal.input_characters` | `ctx.input` |
| `get_character_by_input_coord(c)` | `ctx.character_at(c)` (an `Option`) |
| `ctx.active_characters.insert / extend / remove / is_empty / len / contains / clear` | `ctx.active.` the same |
| `ctx.active_characters.iter()` | `for id in ctx.active.ids()` (ascending) |
| `canvas.top`, `right`, `center`, `text_left` ... | `ctx.canvas.` the same; `center_row` is `center.row`, `text_center_row` is `text_center.row`; `width` is `right`, `height` is `top` |
| `canvas.random_coord(rng, false, text)` / `(rng, true, _)` | `ctx.canvas.random_coord(mut ctx.rng, text)` / `random_coord_outside(mut ctx.rng)` |
| `rng.randint`, `randrange`, `uniform`, `random`, `choice_index` | `ctx.rng.` the same |
| `rng.choice(&xs)` | `ctx.rng.choice(xs)`; if `xs` holds owned values, `xs[ctx.rng.choice_index(xs.len())]` |
| `rng.shuffle(&mut xs)` | `ctx.rng.shuffle(mut xs)` |
| `ctx.clock.now_wall()`, `now_monotonic()` | `ctx.now` |
| `geometry::find_coords_on_circle`, `_in_circle` / `coords_in_circle`, `_in_rect`, `_on_rect` | `saver.engine.coords_on_circle`, `coords_in_circle`, `coords_in_rect`, `coords_on_rect` |
| `find_length_of_line(a, b, d)`, `extrapolate_along_ray`, `find_normalized_distance_from_center` | `line_length(a, b, d)`, `extrapolate_along_ray`, `distance_from_center` |
| `round_half_even`, `floor_div`, `py_mod`, `x as i64` | `saver.engine.round_half_even`, `floor_div`, `floor_mod`, `x.to_i64()` |
| `powf(2.0)`, `powf(n)` | `saver.engine.pow2(x)`, `pow_int(x, n)` |
| `Easing::OutQuad.ease(t)`, `CubicBezier(..)` | `saver.engine.Easing.OutQuad.ease(t)`, `.Bezier(..)` |
| `SequenceEaser::new(groups, e, n)` | the effect keeps `groups`; `SequenceEaser.new(len, e, n)` gives index ranges (see `wipe`) |
| `PrimsSimple`, `PrimsWeighted`, `RecursiveBacktracker`, `BreadthFirst` | same names; `char_link_order` is `order`, `explored_last_step` is `reached` |
| `HashMap<CharId, T>` | a local variable if it is only used inside one loop, else `Vec.filled(ctx.chars.len(), ..)` indexed by id |
| `BTreeMap<i64, Vec<CharId>>` by row | `ctx.get_characters_grouped(.RowBottomToTop)`, or a `Vec<Vec<u64>>` indexed by row |

**Names.** Scene, path and waypoint ids are `u32`. Give named ones constants from 1000 up. Where the
original makes ids out of numbers (`paths.len().to_string()`), use the number itself. Ids belong to
one character, so every character can use the same constants.

## Callbacks

An effect whose original has a non-empty `dispatch_callback` implements `saver.engine.Hooks`:

```blood
ctx.chars[id].on(.SceneComplete, BURN, .Call(.{ id: EMIT_SMOKE, arg: 7 }))

impl saver.engine.Hooks for Burn {
    fn on_callback(mut b: Burn, mut ctx: saver.engine.Ctx, character: u64, callback: saver.engine.Callback) -> () { .. }
}
```

Such an effect must call `ctx.update_with(mut b)`, `ctx.activate_path_with(mut b, id, p)`,
`ctx.activate_scene_with(mut b, id, s)` and so on **everywhere**. If a callback fires through a plain
method, the engine traps in `NoHooks.on_callback`. Callbacks and events run at once, in the middle
of the tick, as in the original.

Registering the same action twice for one event traps. The original passes a running number as the
callback's argument to avoid that (see `emissions` in `burn`).

**Particles.** `pool.preallocate(mut ctx)` makes one; loop for `initial_count` and set each up.
`pool.emit(mut ctx, origin)` returns the particle and whether it is `fresh`: set a fresh one up, then
do what the original's `on_emit` closure does. `pool.reclaim(mut ctx, id)` belongs in `on_callback`.

## Keeping the draws in order

- Count the draws. `randint`, `choice`, `shuffle` and `.Random` consume them; the other sorts, trees
  once started as `BreadthFirst`, gradients and geometry do not.
- Keep the order of **statements that draw**, also across a loop: one loop that draws twice per
  character is not two loops that draw once.
- Evaluate arguments in the original's order. `Coord::new(rng.randint(..), rng.randint(..))` draws
  the column first. Use `let` when in doubt.
- Loops that draw nothing can be merged, split or reordered, as long as ids (`add_character`) are
  handed out in the original order: ids decide who ticks first and who is on top.
- Copy float expressions as written, term by term.

When the tool says DIFFERENT, compare byte counts. The same count means a colour, symbol or order
slip with the right timing. A different count means a wrong draw, tick or visibility. Then reread
the Rust line by line; it is nearly always a loop bound, an `else`, or what happens on the very
last tick. To look at frames, print them from a scratch `main` with `saver.tools.golden.push_frame`.

## Blood traps

- There are no imports and no aliases: write `saver.engine.X` in full. Where the type is known,
  `.X`, `.Some(x)` and `.{ column, row }` are enough.
- Labelled arguments (`speed: 0.5`) fill the fields of a **trailing options struct**. Ordinary
  parameters, also those with defaults, are positional: `add_frame(scene, symbol, 3, fg)`.
- `match` and `is` cannot change what they look at, and there is no `as_mut`. Keep optional state
  as plain fields, or take it out with `std.mem.replace(mut x, .None)` and put it back (see `smoke`).
- `for id in b.ids { .. }` borrows `b.ids`, so `mut b` cannot be passed inside. Loop over indices and
  copy the id out first (`let id = b.ids[i]`), or over `std.mem.take(mut b.ids)`.
- `remove(0)` is slow in a loop: keep a cursor (see `slide`, `pour`). `remove` is also fallible; for
  an index you know is good, read `xs[i]` and then `let _ = xs.try_remove(i)`.
- Whole numbers are checked: `a - b` on `u64` traps below zero, so do coordinate maths in `i64`. There is
  no `as`; use `.to_i64()`, `.to_u64()`, `.to_f64()` (float to integer truncates, as Rust does).
- A literal needs a type from somewhere: `for i in 0i64..n`, and
  `let symbols: [u32; 2] = ['a', 'b']` before looping over them.
- `self`, `test`, `region` and `recur` are keywords. Parenthesise closures in `if` and `while`
  headers: `if xs.any({ x => x > 0 }) { .. }`.
- `let` variables are mutable. Shadowing a **parameter** is a lint finding, and so is a struct of
  plain values without `@derive(Copy)`.
- `xs.get(i)` and `xs.slice(a, b)` copy; `xs[i]` and `xs[a..b]` borrow.
- `dbg(x)` prints while debugging; remove it afterwards.
- Allocate nothing per tick. `speed` shows allocations: reuse a `Vec` with `.clear()`.

## The parts

| File | Holds |
|---|---|
| `engine/ctx.blood` | `Ctx`: events, stepping paths and scenes, ticking, drawing |
| `engine/character.blood`, `scene.blood`, `path.blood` | a character and what it plays and follows |
| `engine/query.blood` | sorted and grouped characters |
| `engine/particles.blood`, `trees.blood` | pools and spanning trees |
| `engine/colour.blood`, `easing.blood`, `geometry.blood`, `num.blood`, `rng.blood` | the maths |
| `engine/canvas.blood`, `input.blood`, `active.blood` | the canvas, the art parser, the active set |
| `effects/registry.blood` | the 37 effects in ttfx's order |
| `effects/animator.blood` | `Animator`, what the display uses |
| `tools/golden.blood`, `tools/speed.blood` | the two checks above |

`blood map --sig engine` lists every signature. If the engine seems to lack something, look there
first; if it really does, put a helper in your own file rather than change the engine while others
are porting.

When all 37 are in: delete `Placeholder`, and take `unwired_export` out of `blood-lint.json`.
