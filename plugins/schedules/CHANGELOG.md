## [Unreleased]

### Fixed

- Worker tools renamed to kebab-case (`set-enabled`, `run-now`): the harness refuses snake_case verbs
  (`set_enabled is no kebab-case verb`) and left both tools uninstalled in sessions.

### Changed

- Renamed `angel.schedules` → `pirome.schedules`. Jobs made under the old name do not carry over.

## [0.1.0]

### Added

- First version.
