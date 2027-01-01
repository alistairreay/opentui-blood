# opentui.fetch_http

The `Fetcher` of [`opentui.fetch`](../fetch/README.md) over Blood's `http` package, on eight tasks beside the event loop.

> **HTTPS here is early pre-alpha.** Blood's `tls` is its own implementation. It calls itself unaudited, and the layer is named
> `tls.Unaudited` for that reason. Do not send passwords or anything private through it.

```blood
provide {
    opentui.Live, std.tasks.PoolTasks, tls.Unaudited, http.DnsLookup,
    http.Client.Reactor(http.ClientReactorConfig {}), http.Client.Redirects(http.RedirectConfig {}),
    opentui.fetch_http.Background,
} {
    opentui.fetch_http.run() {
        opentui.run(mut ui, .{ tick_ms: 50 }) { mut ui, ev => ... }
    }
}
```

- `http.ClientReactorConfig` refuses plain `http:` and addresses on your own network unless `allow_http` and
  `allow_private_ips` are set. `examples/radio` sets both. Leave them off where URLs come from strangers.
- Without `http.Client.Redirects` a redirect is an answer like any other.
- Requests are GET, HEAD, POST or PUT without a body. What has not been taken stays within limits, so a stream that plays slowly
  is read slowly.
- `opentui.fetch_http.testing` has a small server on localhost for tests.
