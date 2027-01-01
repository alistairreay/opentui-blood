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
    { request => .Refuse },                                             // passwords, questions, and keys with `ask`
    { mut ui, mut session => .Run(build(mut ui, session)) },            // or .Deny("reason"), or .Later
    { mut state, mut ui, mut session, ev => .Continue },                // as in opentui.run
    { move state, session => { let _ = state } },                       // the session closed
    { ev => .Serve },                                                   // connects, errors; .Stop ends the server
)
server.close()
```

`examples/ssh_hello` is a whole app. `examples/ssh_lobby` has middleware and a login of several questions.

## Sessions

- `session.end()` ends a session from any callback that has it; `Control.End(id)` from `watch` ends any session.
- `session.write(bytes)` sends the client's terminal bytes as they are. Before the app opens they stay on the main screen.
- `max_sessions` limits the whole server, and `max_sessions_per_connection` (1) the shells of one connection, which
  OpenSSH shares with `ssh -M -S socket`. A shell too many is refused, and the connection goes on.
- `idle_timeout_ms` and `max_timeout_ms` close sessions; `duration_ms("10m")` reads the original's notation.

## Authentication

- `auth` has no default. The original's default, no authentication, must be written: `auth: .Open`. Listening beyond this
  machine that way prints a warning on standard error.
- `.Methods` offers only what it names: `public_key` (`Any`, or `Only` with a file, keys, or `ask`), `password`,
  `keyboard_interactive` and `interactive`. Naming nothing is an error.
- `check` answers `Accept`, `Refuse`, `Ask` with another round of questions, or `Later`. After `Later` it is asked again
  about the same request some milliseconds on, and everyone else is served meanwhile: start the slow part elsewhere (a
  thread, a process, a socket) at the first call for a `request.id`, and answer once it is done. `start` and middleware
  can say `Later` too.
- A key counts once libssh has verified a signature made with it. Certificates are refused.
- `authorized_keys` lines with options are an error, since ignoring `command=` or `from=` would widen the key.
- `session.identity.username` is what the client typed. With a public key, decide by `fingerprint`.
- Commands, sftp and forwarding are refused. A client is dropped after `max_auth_tries` refusals or `login_timeout_ms`.
- `host_key` is a `Path`, a `Pem`, `Ephemeral`, or `Several` of them, one of each type. `server.host_keys()` has every
  fingerprint.

## Middleware

```blood
struct Visitor { role: str = "" }                    // the context: each session has its own
let chain: opentui_ssh.Chain<App, Visitor> = opentui_ssh.Chain.new(new_visitor)
chain.add(opentui_ssh.logging(keep_log))             // fn(mut App, move LogEvent)
chain.add(.{ enter: .Some(gate) })                   // .Next, .Deny("reason"), .End or .Later
chain.add(.{ enter: .Some(find_role), leave: .Some(goodbye) })
let app = server.serve_chain(chain, App {}, ..)      // the callbacks get the app and the session's context
```

`enter` runs in the order of the chain before `start`, and `leave` in reverse once the session is over, for those that
let it pass. `LogEvent.line` and `ServerEvent.line` write the original's log lines, without control characters.

## Differences from the original

- One thread and one loop serve every session, so a callback that blocks holds up all of them; answer `Later` instead.
- A middleware is two plain functions, not one that awaits `next()`, and the context is one struct whose fields they
  fill in, not a type that grows with each: Blood keeps no closures that capture.
- Two host keys of one type are an error, since libssh offers only the last.
- `startup_banner` is off unless set; `server.banner()` has the text.
- A client that stops reading gets no new frames, and is dropped once 8 MiB of raw writes are queued for it.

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
