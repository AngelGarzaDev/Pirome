## [Unreleased]

### Changed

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
