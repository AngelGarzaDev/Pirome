## [Unreleased]

### Fixed

- Best-practices cleanup (Pi Roam 1.11.0): a failed schedule check is reported and retried instead of ending
  the scheduler loop silently; deleting a job removes all its run rows (paged until empty); the next run after
  configure/enable derives inside the store transaction, so parallel writes cannot commit a stale next run;
  refusals carry person-facing messages; times are typed `EpochMs` end to end; sub-minute intervals read as
  seconds and a paused job shows no next run.

- Worker tools renamed to kebab-case (`set-enabled`, `run-now`): the harness refuses snake_case verbs
  (`set_enabled is no kebab-case verb`) and left both tools uninstalled in sessions.

### Changed

- Renamed `angel.schedules` → `pirome.schedules`. Jobs made under the old name do not carry over.

## [0.1.0]

### Added

- First version.
