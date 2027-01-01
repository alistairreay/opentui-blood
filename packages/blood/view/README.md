# opentui.view

Describe the screen as a tree built from your state, and only what changed is applied to the `Ui`. This is the Blood way to do
what `@opentui/react` and `@opentui/solid` do; neither runs here, as both are JavaScript.

```blood
fn draw(s: State) -> opentui.view.Element {
    let body: Vec<opentui.view.Element> = []
    body.push(opentui.view.input(.{ value: s.draft.clone(), placeholder: "What needs doing?" }, "draft"))
    body.push(opentui.view.label("${s.items.len()} left"))
    opentui.view.box(.{ border: true, title: " To do " }, move body)
}

let tree = opentui.view.Tree.new()
tree.render(mut ui, draw(state))
opentui.run(mut ui, .{}) { mut ui, ev =>
    let action = tree.on(mut ui, ev)          // for components and widgets
    update(mut state, tree.key_in(ui, ev), ev)
    tree.render(mut ui, draw(state))
    action
}
```

`examples/todo`, `examples/controls` and `examples/table` are written like this, and `examples/components` with components.

- **Elements** take the options of the renderable they make, a `key`, and children. A list's rows keep their state by key when
  they change places. There is one for every renderable: `group`, `box`, `text`, `input`, `textarea`, `select`, `tab_select`,
  `slider`, `scroll_box`, `code`, `line_numbers`, `ascii_font`, `text_table`, `frame_buffer`, `markdown`, `diff`, `qr_code`,
  `scrollbar`, `time_to_first_draw`, and `custom` for one of your own.
- **Options change in place.** The cursor, typed text, selected row and scrolling stay. A render in which nothing is new does
  nothing at all, and new words of the same width only repaint their row. Functions cannot be compared in Blood, so a hook or
  callback in the options is taken again when the `context` number beside it changes.
- **Inline elements** go in a `rich_text`: `words`, `span`, `bold`, `italic`, `underline`, `link` and `line_break`, nested as you
  like. Components and fragments of them work too.
- `element.focused()`, `.with_hooks(..)`, `.live()` and `.translated(x, y)` set what any renderable has. `tree.node_of(key)`
  gives the renderable itself, in place of a `ref`.
- `fragment`, `portal` (to the root, a node, or the renderable with an `id`) and `boundary` place things and catch failures.
- `Tree.under(node)` renders under any node, so that several trees share a `Ui`. `tree.unmount` takes one off.

## Components

A component is a struct that keeps its own state: its fields are its properties and its state, and `take_props` says which are
which. See `component.blood` for the whole trait.

```blood
struct Counter { label: str, count: u64 = 0 }

impl opentui.view.Component for Counter {
    fn take_props(mut c: Counter, move next: Counter) -> bool { c.label = next.label.clone(); true }
    fn render(mut c: Counter, mut cx: opentui.view.Scope) -> opentui.view.Element { opentui.view.label("${c.label}: ${c.count}") }
    fn on(mut c: Counter, mut ui: opentui.Ui, mut cx: opentui.view.Scope, ev: opentui.Event) -> opentui.Action {
        if ev is .Key(key) && key.name == "+" {
            c.count += 1
            return .Handled           // and it is drawn again
        }
        .Continue
    }
}
// opentui.view.component(Counter { label: "clicks" }, "counter")
```

| React, Solid | Here |
| --- | --- |
| `useState`, `createSignal` in one component | the component's fields |
| `useKeyboard`, `usePaste`, `onFocus`, `onBlur`, `useSelectionHandler`, `useOnResize` | `on`, which gets those events; releases too with `RunOptions.key_releases` |
| `onInput`, `onSelect` and the like on an element | `on` or the app's handler, with `cx.key()` or `tree.key_in(ui, ev)` |
| callbacks to the parent | `cx.emit(name, text, number)`, and `on_message` in any component around it, or `tree.take_messages()` |
| `useTerminalDimensions` | `cx.dimensions()` in `render` |
| `useAnimationTick` | `cx.set_tick(fps)`; `on` gets `Event.Tick`, and `cx.delta_ms` |
| `useTimeline` | `cx.motion`, an `animation.Engine` of the component's own, which plays by itself |
| `useEffect(.., [])`, `onMount`, `onCleanup` | `on_mount`, `on_unmount` |
| `useContext` | `cx.share(name, signal)` and `cx.shared(name)` |
| `props.children` | the children given to `component`, which show at its `outlet()` |
| `createSignal`, `createMemo` shared by several | `cx.signal`, `cx.memo`, or `tree.scope.store` |
| `<ErrorBoundary>` | `boundary(children, fallback, reset_key)`, for `cx.fail(message)` |
| `<Portal>` | `portal` |
| `extend({...})` | a struct with `impl opentui.view.Widget`, and `widget(..)` |
| `createDynamic`, `<Dynamic>` | a `match` or `if`, as elements are values |
| `render`, `createRoot` | `tree.render` and `opentui.run`, or `tree.run(mut ui)` for an app that is all components |
| `testRender` | `opentui.view.test_render(element, options)` |
| `writeSolidToScrollback` | `opentui.view.write_to_scrollback(mut ui, element, options)` |

**Signals** (`signals.blood`) are read with `cx.get(signal)`. When one changes, only the components that read it are drawn again.
Solid does this for single expressions, each a closure that remembers what it read. Blood can store no closure that captures, so
here a component is the smallest unit, a memo is a struct that computes itself (`impl Memo`), and there is no `createEffect`: what
should happen on a change goes in `render` or `on`.

Limits:

- A component's or widget's struct can hold anything but functions, as Blood keeps no function in the kind of box that lets
  types of any kind live in one tree. A number can stand for one.
- A boundary catches failures that are reported. A trap (an index out of bounds, say) ends the program, as Blood has no way to
  catch one.
- Children that were shown in an outlet and hidden come back with the app's next `render`; `tree.wants_render()` says when one
  is needed.

## Keys

`opentui.view_keymap` (`keymaps/`) keeps the layers of a `keymap.Keymap` on elements, as `useBindings` does. Say after each render
which there should be; those not named any more are taken off:

```blood
layers.begin()
layers.use_layer(mut map, tree, "sidebar", side_layer())   // while "sidebar" or something in it has focus
layers.use_global(mut map, "app", app_layer())
layers.finish(mut map)
```

`useActiveKeys` and `usePendingSequence` are `map.active_keys(ui)` and `map.pending_sequence(ui)`, asked while you draw.
`examples/which_key` shows all three.

## Pictures, videos, terminals and plugins

These need files, programs or devices, which a tree cannot reach, so each has a package of its own with an element and a host to
keep beside the tree and `sync` on every event:

| Package | Element | Host |
| --- | --- | --- |
| `opentui.view_images` (`images/`) | `image(source, options, key)` | `Pictures` |
| `opentui.view_video` (`video/`) | `video(path, options, key)` | `Videos` |
| `opentui.view_terminals` (`terminals/`) | `terminal(process, options, key)` | `Terminals` |
| `opentui.view_plugins` (`plugins/`) | `slot(name, mode, data, layout, children, key)` | `Slots` |

```blood
let pictures = opentui.view_images.Pictures.new()
// on every event, last:
pictures.sync(mut ui, mut tree)
```
