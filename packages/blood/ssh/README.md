# OpenTUI over SSH for Blood

Serves an `opentui` app over SSH: every client that opens a shell gets its own `Ui`. A port of `@opentui/ssh`. The
protocol and all cryptography are [libssh](https://www.libssh.org)'s, called from Blood; there is no C code here.

Needs libssh 0.10 or later: `apt install libssh-dev` on Debian and Ubuntu. Tested with 0.10.6 and OpenSSH 9.6 on Linux.

```blood
let server = opentui_ssh.Server.listen(.{
    host_key: .Path("host_key"),                                        // made on the first run, mode 0600
    auth: .Methods(.{ public_key: .Only { file: "authorized_keys" } }),
})?
server.serve(
    { attempt => false },                                               // passwords, and keys with `ask`
    { mut ui, session => .Run(build(mut ui, session)) },                // or .Deny("reason")
    { mut state, mut ui, ev => .Continue },                             // as in opentui.run
    { move state, session => { let _ = state } },                       // the session closed
    { ev => .Serve },                                                   // connects, errors; .Stop ends the server
)
server.close()
```

`examples/ssh_hello` is a whole app.

## Authentication

- `auth` has no default. The original's default, no authentication, must be written: `auth: .Open`.
- `.Methods` offers only what it names: `public_key` (`Any`, or `Only` with a file, keys, or `ask`), `password` and
  `keyboard_interactive`. Naming nothing is an error.
- A key counts once libssh has verified a signature made with it. Certificates are refused.
- `authorized_keys` lines with options are an error, since ignoring `command=` or `from=` would widen the key.
- `session.identity.username` is what the client typed. With a public key, decide by `fingerprint`.
- Commands, sftp, forwarding and second channels are refused. A client is dropped after `max_auth_tries` refusals or
  `login_timeout_ms`.

## Differences from the original

- One thread and one loop serve every session, so a callback that blocks holds up all of them.
- One shell per connection. `max_sessions` limits the whole server.
- No middleware chain: check, enrich or refuse in `start`, and log in `watch`.
- Keyboard-interactive asks one fixed round of questions.
- A client that stops reading gets no new frames, and is dropped once `Ui.write_raw` has queued 8 MiB for it.

## Without libssh

Any `opentui` app also works under OpenSSH's own server, which starts one process per client. In `sshd_config`:

```
Match User guest
    ForceCommand /usr/local/bin/myapp
    PermitTTY yes
    AllowTcpForwarding no
    X11Forwarding no
```

## Tests

`blood test ssh` starts servers on free ports of 127.0.0.1 and logs in with the system's `ssh` and `ssh-keygen`.
