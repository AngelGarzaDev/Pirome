# GitHub

GitHub credentials for sessions: a personal access token kept in Pi's vault, paired with the repositories it
serves, and the GitHub work sessions do with it — reads, issues and pull requests, merges, and pushes a person
approves — without the token ever reaching an agent, a worker, or bash. Ported from Pi Durable Harness's GitHub
handling (its encrypted store, repo pairings, folder grants and approval-gated push), rebuilt with Roam's own
pieces: the vault, Auth's sign-in flows, kind ticks in place of grant files, and the approval gate.

## What it adds

- **GitHub credential** (`pirome.github.credential`, configuration): one thing per token, made at Global by
  signing in (a pasted personal access token, verified against GitHub in the flow). Its paired repositories
  (`owner/repo` each), its token's GitHub login, and whether a token is stored are its state; the token itself
  rests only in Pi's vault, adopted from the finished sign-in in `making` as a model provider's key is.
  **Settings** (Configure) edits the repositories and tests the token against GitHub; **Sign in again**
  (Sign in) replaces it. Ticks: Read (state), Configure, Sign in, Use (the agent tools).
- **Agent tools** (behind code mode, `pirome__github__credential__*`), each opening the credential with Use:
  `read-repo`, `list-issues`, `open` (issue or pull request), `close`, `merge`, `propose-push`, `push` — the
  camelCase kind methods (`readRepo`, `proposePush`, …) are what the server calls them; agents meet the
  kebab-case tool names. A tool names the credential and a repository it serves; an unpaired repository is
  refused, naming the fix.
- **The push flow**: the agent commits, makes a bundle with its own bash (`git bundle create`, no credential
  involved), and proposes it. The server imports the bundle into a bare mirror, checks it whole (only that
  branch, only `main` or `agent/<name>-<task>`, fast-forward only), and lists what it would send. The `push`
  tool's gate raises a request a person answers with those exact commits and files; only then does the server
  push, the token traveling in the environment (`GIT_CONFIG_*` extraheader) to github.com over https alone.
  The approval form's buttons grow while hands-free mode is on in that browser (`pirome.hands-free`'s toggle,
  remembered under its storage key): a large tap target for voice-driven use, but still a tap — never a voice
  answer — so the consent stays physical.
  A first push of a new branch is scoped at its merge-base with the repository's default branch, so the card
  lists only what the branch adds; a branch sharing no history with the default branch is refused rather than
  listed whole against the empty tree.
  Proposals expire after 24 hours; a restarted Pi drops them, and the push starts from a fresh bundle.
- **GitHub API on the server**: every call carries the token as this plugin's one request authorization,
  answered in this plugin's own words with the token (and its encoded form) taken out of any failure.

## For people

- **Make one**: Settings → Things → GitHub credential (at Global): name the repositories it serves (a
  fine-grained token only reaches the repositories it was made for — pair only those), then paste the token.
  GitHub must accept it before the credential is made.
- **Settings**: the token's login, the repositories (one `owner/repo` per line), **Test token** (GitHub's
  answer per repository), and **Sign in again** to replace the token.
- **Pushing**: ask the agent to propose a push; the approval card shows the branch, both tips (or, on a first
  push, the merge-base its changes are scoped at), and the commits and files. Answering yes pushes exactly that;
  no (or waiting) pushes nothing. Bash cannot push — it has no token — and the agent is told so.

## Rules

- A token is offered only to `https://github.com` (API and git alike), only as an authorization header carried
  in the environment for one git command or one API request: never in a remote URL, on a command line, in a
  file, or in a log.
- One credential serves only its paired repositories. A repository with no pairing is never answered with
  another credential's token (fail closed, as Durable's pairings refuse).
- Only `main` and `agent/<name>-<task>` branches are pushed, only as fast-forwards; a bundle carrying any
  other ref is refused whole.
- A person's yes is for the exact proposal its card showed (tip and remote tip key the question); a proposal
  changed, expired or dropped is proposed again, never pushed on an old yes.
- Removing a credential removes its secret; the vault (`pi.secrets`) holds the value, so backups carry no
  token (the vault key story is `pi.secrets`').

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```
