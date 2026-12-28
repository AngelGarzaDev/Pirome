# Dockhand MCP — two instances, one stack

mcp-dockhand run twice from one compose file: a **read** instance on a
least-privilege credential registering only read tools, and a **write**
instance on the admin credential registering only the write tools you
name. The separation that matters — process, credential, registered tool
set — is per-service; one stack keeps a single lifecycle and a single
image pin, where two stacks would only duplicate those. Split into two
stacks only if the write instance must run on a different host/daemon,
or you want to stop it independently of reads.

This is the server side of the `dockhand-approvals` plugin: the plugin
gates every non-read call (and asks a person first), this stack bounds
what exists to gate. Neither layer alone is the whole surface — with the
plugin off, the write instance's registered writes are still reachable,
just fewer of them; with this stack read-only-only, there would be no
writes to approve at all.

## Setup

1. Copy `.env.example` to `.env` and fill it in (in Dockhand, use the
   stack's environment panel instead). Create the two Dockhand API
   tokens under **different Dockhand accounts** if your edition has
   roles: a read-only one for `DOCKHAND_READ_TOKEN`, admin for
   `DOCKHAND_WRITE_TOKEN`. Generate two distinct transport secrets.
2. Start the stack. Both ports publish on host loopback only
   (`127.0.0.1:8081` reads, `127.0.0.1:8082` writes by default) — never
   widen past loopback without also setting `MCP_ALLOWED_HOSTS` for the
   address Pi Roam actually dials.
3. Verify each instance answers `get_server_info` with the expected
   `toolPolicy`: reads with `readOnly` and no registered writes; writes
   with exactly the registered write names and no reads.
4. In Pi Roam, make **two** MCP server things in the Homelab workspace,
   both aliased `Dockhand` (the nearer takes the plain name, the other
   gets the hash suffix): one per instance, each with its own
   `MCP_AUTH_TOKEN` as the bearer. The approvals plugin matches the
   whole `dockhand`-prefixed alias family, so both instances' calls are
   gated by the same rules thing.

## Caveats

- **Free Edition:** every Dockhand user is an administrator there, so a
  read-only Dockhand account may not exist to mint the read token from.
  The split then rests on registration (the read process registers no
  writes) rather than on Dockhand-side privilege — still two distinct
  tokens, so the read credential can be scoped the day RBAC exists.
  Either way, a leaked read token against the *write registration* is
  impossible: the instances authenticate independently.
- **Deny-list startup:** upstream refuses to start if an
  `MCP_READ_TOOLS_DENY` entry matches no tool in its version. If yours
  lacks a name (older server), remove that entry rather than fighting it.
- **Upgrades:** both services share `MCP_DOCKHAND_IMAGE`; bump it once
  and both move together. After an upgrade, re-check each instance's
  `toolPolicy`, and refresh the plugin's `READ_TOOLS`/`WRITE_TOOLS`
  snapshot (`plugins/dockhand-approvals/scripts/update-read-tools.mjs`).
- **Topology:** loopback publishing assumes Pi Roam dials from the host
  (or reaches loopback). If Pi Roam runs containerised on another stack,
  attach the stacks to a shared network and dial the service names, and
  set `MCP_ALLOWED_HOSTS` to the Host values that path sends.
