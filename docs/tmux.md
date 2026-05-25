# tmux integration

`tmux` is now a legacy compatibility path, not the primary architecture.

Current migration-state notes:

- legacy pane discovery via `tmux list-panes`
- legacy metadata lookup via `tmux display-message`
- legacy terminal snapshots via `tmux capture-pane`
- legacy fallback prompt injection via `tmux set-buffer`, `tmux paste-buffer`, and `tmux send-keys Enter`

The target architecture does **not** depend on tmux for primary session discovery or prompt control.
Primary discovery now comes from local harness session folders, default `~/.omp/agent/sessions/` plus legacy `~/.pi/agent/sessions/`, and primary control comes from attached harness RPC subprocesses such as `omp --mode rpc` or `pi --mode rpc`.

Tests must still use an isolated tmux socket, e.g. `tmux -L pi-lan-hub-test -f /dev/null ...`.
