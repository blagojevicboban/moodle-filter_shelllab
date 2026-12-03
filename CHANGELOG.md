# Changelog

## 0.2.0 (2026120301), 2026-12-03

- Phase 1, the Linux set. Shell language: if, for (also arithmetic for), while, until, case, functions with local and
  return, subshells, command substitution, arithmetic, all parameter expansions, test, [ and [[, here-documents,
  here-strings, read, source, set -e/-u/-x, aliases of the Ubuntu .bashrc in the interactive terminal, and scripts
  (bash s.sh, ./s.sh with the x permission).
- About 85 commands: cp, mv, ln, rmdir, tree, stat, find (with -exec and -delete), chown, chgrp, du, head, tail, sort, uniq,
  cut, tr, tee, seq, nl, rev, diff, printf, a GNU sed subset, a gawk subset, tar (c, x, t, z, v, C), users and groups
  (sudo, useradd, usermod, userdel, groupadd, groupdel, passwd, /etc/passwd and /etc/group), man, help and whatis.
- New terminal: ANSI colours (ls and grep --color), Tab completion of commands, paths, ~ and variables, history with the
  arrow keys, Ctrl+R search, Ctrl+C, Ctrl+L, Ctrl+A/E/U/K/W, continuation lines and a key bar for touch screens.
- File tree beside the terminal with permissions, refreshed after every command.
- nano and edit open an editor panel; saving goes through the virtual file system (permissions, quotas) and the edits
  are part of the snapshot, so a quiz attempt is replayed to the same state.
- 22 ready Linux exercises: a scenario with "preset" loads the files, the task text and the checks; the Check button
  shows the checklist with the same grader as the question type.
- Differential tests: 239 command sequences, all identical to bash 5.2, coreutils 9.4 and git 2.43.
- All panels in Mustache templates, all texts in lang/en, sr_lt and sr_cr.

## 0.1.0 (2026120300), 2026-12-03

- Phase 0 scaffold of filter_shelllab: version, language strings (en, sr_lt, sr_cr), privacy provider and CI.
- Engine proof of concept: shell parser, virtual file system with permissions and quotas, ls, mkdir, touch, chmod, rm,
  cat, grep, wc and a Git engine (init to merge with conflicts) with object ids identical to real git.
- Differential tests against bash 5.2, coreutils 9.4 and git 2.43: 131 of 132 cases identical, 1 known difference.
- Snapshot of the final state and a grader with 20 assertion types.
