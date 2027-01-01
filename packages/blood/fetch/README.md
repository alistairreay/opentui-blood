# opentui.fetch

Getting URLs without stopping the event loop. `opentui.images` and `opentui.audio` ask for the service `Fetcher`:

```blood
let t = opentui.fetch.Fetcher.start(.{ url: "http://localhost:8000/data.json" })
// on every tick:
match opentui.fetch.Fetcher.poll(t) {
    .Pending => {}, .Head { head } => ..., .Data { bytes } => ..., .End => ..., .Failed { message } => ...,
}
```

- `opentui.fetch_http.Background` gets them over HTTP; see [`fetch_http/`](../fetch_http/README.md).
- `Offline` refuses them all, for an app without the network. `Scripted` answers from a list, for tests.
- Write a layer of your own to get them another way, as with the original's `fetch` option.
- `data_url`, `file_url` and `scheme_of` take URLs apart.
