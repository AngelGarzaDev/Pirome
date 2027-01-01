## [Unreleased]

### Fixed

- The push gate now reads and keys the proposal before accepting a settled approval: an approval answers
  only the exact proposal a person was shown, never a different one swapped under the same call.
- A proposal's file list past the cap now ends with an "…and N more" line (commits already did), so the
  approval never silently truncates what it asks about.
- Unpairing a repository after a proposal was made stops its push: pairing is re-checked at push time.
- Vault and row now move together in `adopt`/`forget` (the displaced secret leaves after the row commits;
  `forget` deletes the row, then the secrets), reconciled at serve-open; stale proposal bundle dirs from
  an earlier run are swept by age. Refusals from the kind's methods now carry their catalogued messages
  (English text unchanged apart from the `github: ` prefix).
- A first-push proposal is now scoped at the branch's merge-base with the repository's default branch (named
  as the proposal's `base`, shown on the approval card), instead of diffing against the empty tree and asking a
  person to approve the branch's whole ancestry and tree — including everything already on GitHub. A first push
  sharing no history with the default branch is refused rather than listed whole.

### Changed

- Removed the hands-free plugin's large push-approval buttons: they sized by that plugin's mode signal,
  which is gone with the plugin (voice is now provided by the external `mark.voice` plugin over
  `earendil-works/sts-server`, which exposes no mode signal to react to). Approval buttons are ordinary-sized
  again; a person's tap still decides, never a voice.
- Tool descriptions front-load the push workflow and its rules (never push with bash — it has no token;
  commit, bundle one branch, propose, approved push; `main` or `agent/<name>-<task>` branches only,
  fast-forward; `credential` is the credential thing's id and `repo` its paired `owner/repo`), so an
  agent learns the flow from the description alone instead of from a refused bash push.
- Renamed `angel.github` → `pirome.github` (the repo's name). Stored data under the old name (the
  credential thing, its vault adoption) does not carry over: make a fresh GitHub credential, sign in
  again, and re-list the paired repositories.

## [0.1.0]

### Added

- GitHub credential kind: a personal access token in Pi's vault (Auth sign-in flow, verified against GitHub),
  paired repositories, and a Settings face to edit them, sign in again, and test the token.
- Agent tools (`readRepo`, `listIssues`, `open`, `close`, `merge`) over the GitHub API, server-side.
- Approval-gated bundle push (`proposePush`/`push`): the server checks the bundle whole (one pushable branch,
  fast-forward only) and a person approves the exact commits and files before anything is sent.

Ported from Pi Durable Harness's GitHub handling; the token is offered only to github.com over https, in the
environment, and never reaches agents, workers, or bash.
