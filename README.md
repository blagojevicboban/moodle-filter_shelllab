# ShellLab filter for Moodle (filter_shelllab)

ShellLab turns an embedded exercise into a live Linux terminal with a virtual file system and Git. Everything runs in
the browser: no server, container or virtual machine per student, and nothing the student types can reach the real
server.

**Status: 0.2.0 alpha (phase 1).** The Linux set is done: the shell language for scripts, about 85 commands, a
terminal with colours, Tab completion and history search, a file tree, the nano editor and 22 ready exercises with a
Check button. The Git set (graph, rebase, stash, remotes) comes in phase 2.

## What it has

- **Shell language:** quotes, variables, globs, pipes, redirects, `&&`, `||`, `if`, `for`, `while`, `until`, `case`,
  functions with `local` and `return`, subshells, `$(...)`, `$((...))`, all `${...}` expansions, `test`, `[` and `[[`,
  here-documents, `read`, `source`, `set -e -u -x` and scripts (`bash s.sh`, `./s.sh` needs the `x` permission).
- **Commands:** files (`ls`, `cp`, `mv`, `ln`, `rm`, `rmdir`, `mkdir`, `touch`, `tree`, `stat`, `find`, `chmod`,
  `chown`, `chgrp`, `du`), text (`cat`, `grep`, `head`, `tail`, `sort`, `uniq`, `cut`, `tr`, `tee`, `wc`, `diff`, `nl`,
  `rev`, `seq`, `printf`, `sed`, `awk`), system (`sudo`, `useradd`, `usermod`, `groupadd`, `passwd`, `id`, `groups`,
  `ps`, `env`, `which`, `type`, `uname`, `date`), `tar`, `man`, `help` and Git (`init` to `merge` with conflicts).
- **Terminal:** ANSI colours (`ls --color`, `grep --color`), Tab completion (commands, paths, `~`, variables), history
  with the arrow keys, Ctrl+R, Ctrl+C, Ctrl+L, Ctrl+A/E/U/K/W, continuation lines and a key bar on touch screens.
- **File tree** beside the terminal with permissions and owners, refreshed after every command (`ui.showFileTree`).
- **nano / edit** open an editor panel; saving goes through the virtual file system, so permissions and quotas apply.
- **Accounts:** users, groups, rwx permissions, `/etc/passwd` and `/etc/group` as on Ubuntu.
- **Limits:** a step budget stops endless loops, output is capped at 1 MB, quotas limit files and bytes, and a virtual
  clock (60 seconds per command line) makes every run repeatable.
- **Grading:** a snapshot of the final state (files, history, edits, repositories) is checked against the assertions of
  the scenario. `qtype_shelllab` sends the same snapshot to the server, which checks it again.

## Ready exercises

A scenario with `"preset": "<id>"` loads one of 22 Linux exercises with its files, task text and checks; the Check
button shows which checks pass. The ids, in course order: `first-steps`, `navigate`, `organize`, `backup-copy`,
`cleanup`, `make-executable`, `shared-folder`, `symlink`, `write-file`, `append-log`, `grep-errors`, `count-lines`,
`sort-unique`, `top-visitor`, `cut-column`, `sed-config`, `awk-total`, `find-logs`, `script-greet`, `script-backup`,
`users-groups`, `archive`. Own files and checks of the scenario are added to those of the preset.

## Tested against real bash and git

`tests/differential/` holds 239 command sequences. `devtools/shelllab-diff.mjs` runs them in bash 5.2, coreutils 9.4
and git 2.43 (WSL, `LC_ALL=C.UTF-8`) and in the engine and compares output, exit codes and the final files: all 239 are
identical. The expected results are stored in `tests/differential/expected.json`, so CI runs the comparison without
bash. The unit tests also run the model solution of every ready exercise.

Run the tests: `node --import ./tests/register.mjs --test "tests/unit/*.test.mjs"`

## Embedding

```html
<div class="shelllab-embed" data-shelllab="1" data-config='{"schema":"shelllab-v1","mode":"linux","files":{"/home/student/notes.txt":"hello\n"}}'></div>
<div class="shelllab-embed" data-shelllab="1" data-config='{"schema":"shelllab-v1","preset":"grep-errors"}'></div>
```

The TinyMCE plugin `tiny_shelllab` inserts such blocks.

## Requirements

Moodle 4.5 to 5.3, PHP 8.2 or later.

## License

GNU GPL v3 or later.
