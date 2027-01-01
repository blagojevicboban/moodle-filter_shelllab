# Changelog

## 1.0.0 (2027010100), 2027-01-01

- Graduated from beta to `MATURITY_STABLE` (1.0.0).
- Added optional `local_labtutor` floating Socratic tutor integration (`kind: shelllab`).

## 0.9.2 (2026122801), 2026-12-28

- The terminal fills the whole height of the screen in full screen, and long output scrolls inside it.
- Class view lists the students who have not started the exercise.
- Class view in courses with separate groups: copies of other groups no longer take the place of the students of the teacher.

## 0.9.1 (2026122800), 2026-12-28

- Fixed the editor of nano in a low terminal: the row with Save, Close, the keys and the warning about unsaved changes was cut off.

## 0.9.0 (2026122701), 2026-12-27

- Lazy loading: moved `presets`, `grader`, `classlive`, `config`, `theme`, `fullscreen`, `snapshot`, `checklist` and `viewer-lazy` out of Moodle's global `first.js` behind a thin `viewer.js` entry point (reducing `filter_shelllab` in `first.js` from 85.3 KB to 2.2 KB).
- True dark and high-contrast themes using CSS custom properties (including automatic `[data-bs-theme="dark"]` support) without `filter: invert()`, preserving Git graph and Remote panel badge colours and fullscreen stacking.
- Responsive mobile CSS (`@media (max-width: 768px)`) for stacked panels and larger touch targets.
- Deduplicated `js_call_amd('filter_shelllab/viewer', 'init')` per page with `\WeakMap`.
- Added PHPUnit tests for `privacy\provider`, `external\*` (Class view and Follow the teacher), `observer`, `cleanup_work`, and `text_filter` deduplication, plus a Behat test and `--check` freshness mode in `write-grading-json.mjs`.
- Fixed the class view: it showed an error message to the teacher although the copies of the students were loaded.
- Updated `description.html` Privacy notice and plugin family list; raised maturity to beta.

## 0.8.2 - 2026-12-20

- Faster pages on the whole site: the terminal engine and its panels are no longer part of the JavaScript that Moodle loads on every page (first.js). They are loaded only on pages with a terminal.

## 0.8.1 (2026120900), 2026-12-09

- Colour theme follows the colour mode of Moodle (Moodle 5.3 and later) until the student picks a theme with the button; older Moodle stays light. The own choice, saved under codelab_theme, always wins. Inside the workspace Bootstrap stays light, so the dark theme is not inverted twice.

## 0.8.0 (2026120703), 2026-12-07

- `su` for two people in one exercise: `su ana`, `su - ana`, `su -c COMMAND ana` and `sudo su`; `exit` returns to the
  previous account. An account commits under its own name, and the GitHub owner stays the login account, so a pull
  request can be opened by one account and approved by another. The lab accounts have no passwords; root can be
  entered only by root (`sudo su`).
- Actions: `workflow_dispatch` with `inputs` (`gh workflow list` and `gh workflow run NAME -f key=value --ref BRANCH`),
  `paths` and `paths-ignore` filters, step `id` with `$GITHUB_OUTPUT`, job `outputs` and `needs.JOB.outputs.NAME`,
  job `if:`, and the expression functions `contains`, `startsWith`, `endsWith`, `format`, `join` with `&&`, `||` and `!`.
- `gh pr checkout N` and a read-only `gh api` (`user`, `repos/{owner}/{repo}`, issues, pulls and Actions runs, `--jq .key`).
- New exercise `gh-two-accounts` (a pull request approved from the account `ana`); 61 in all (45 Linux and 16 Git).
- Fixed: a repository that the current account cannot see was forgotten by the shell for good (a later `git status`
  as the owner failed).

## 0.7.0 (2026120702), 2026-12-07

- Simulated GitHub on the remote repository: `gh issue`, `gh pr` (create, list, view, diff, checks, comment, close,
  review, merge with merge commit, squash or rebase) and `gh run`, protected branches, `Fixes #N` closing issues.
- GitHub Actions: workflows in `.github/workflows` run on `push` and `pull_request` (branch filters, jobs, `needs`,
  matrix, `env`, `${{ }}` expressions, `if:`, `continue-on-error`); the steps run in the ShellLab shell. New YAML
  subset parser (`engine/yaml.js`), tested against PyYAML.
- Remote panel (issues, pull requests, runs) beside the terminal and a YAML error report when a `.yml` file is saved in nano.
- Checks `gh_issue`, `gh_pr`, `gh_run` and `file_yaml` (graded in the browser and by `qtype_shelllab` 0.6.0).
- 4 new ready exercises: `gh-issue-fix`, `gh-actions-test`, `gh-protected-main` and `team-conflict`; 60 in all
  (45 Linux and 15 Git).
- `git commit -qam "text"` and other clusters of short flags (`-qu`, `-qc`) work as in Git.

## 0.6.0 (2026120700), 2026-12-07

- Class view for teachers: the copies of the students' terminals (command lines and saved nano edits), shown large and
  replayed read-only, names can be hidden.
- Follow the teacher: the teacher broadcasts an exercise live, students are offered to follow it (never automatic), the
  terminal is locked while following; Take a copy and Stop following.
- Restore original brings the exercise back to its start and removes the student's copy.
- New tables `filter_shelllab_work` and `filter_shelllab_live`, capabilities `viewclasswork`, `sharework` and
  `broadcast`, a cleanup task and privacy provider.

## 0.5.1 (2026120601), 2026-12-06

- Colour theme button beside the full-screen button: light, dark and high contrast, saved in the browser under
  `codelab_theme` so the choice follows the student across all lab plugins.
- `fdisk` creates extended and logical partitions in MBR tables and GPT tables (`g`); the lists of partition types are
  shortened.
- Swap space: `mkswap`, `swapon` and `swapoff`; the machine starts with the swap file `/swapfile`, which `free` and
  `/etc/fstab` show. The `disk_partition` check knows `swap`, `active`, `gpt`, `extended` and `logical` (needs the
  matching qtype_shelllab).
- `apt install` puts the files of a package on the machine; the `nginx` package can be removed and installed again.
- 4 new ready exercises: `shared-folder-acl`, `swap-partition`, `logical-partitions` and `gpt-partition`; 56 in all
  (45 Linux and 11 Git).

## 0.5.0 (2026120600), 2026-12-06

- `gpg` as GnuPG 2.4: key generation, listing, export, import and deleting, signing and verifying, encryption and
  decryption, also symmetric. Ed25519 and cv25519 keys only; no compressed or AEAD data and no key signing. Keys are
  for exercises only.
- `openssl s_client` against the simulated nginx, whose `listen ... ssl` servers present their certificates. The TLS
  session itself is not simulated.
- `w` and `last`; `who` with `-H`, `-b`, `-q` and `who am i`. The only login of the made-up machine is the student's.
- System crontabs: cron runs the jobs of `/etc/crontab` and `/etc/cron.d` as the user named in the line. `run-parts` and
  `/etc/cron.daily` and its siblings are not simulated.
- 2 new ready exercises: `gpg-sign-pair` and `openssl-tls-check`; 52 in all (41 Linux and 11 Git).
- Differential tests: 356 command sequences, now also against GnuPG 2.4.4. `w` and `s_client` are tested by unit tests
  only.

## 0.4.0 (2026120500), 2026-12-05

- Ignore rules in Git: `.gitignore` in every directory, `.git/info/exclude` and `core.excludesFile`; `status
  --ignored`, `add -f`, `check-ignore`, `clean`, `ls-files`, `describe` and `tag -n`.
- `bc` in the GNU bc 1.07 language: arbitrary precision, `ibase` and `obase`, variables, arrays, functions, control
  statements and the `-l` math library.
- POSIX ACLs: `getfacl` and `setfacl` with masks and default ACLs; permission checks respect them.
- Disk quotas per user and group: `quota`, `setquota` and `repquota` with soft and hard limits and grace periods;
  `sleep` lets grace periods run out. Not supported: `setquota -T` and `-b`.
- Checksums and encodings: `md5sum`, `sha1sum`, `sha256sum`, `base64`, `xxd` and `od`.
- `openssl`: `dgst`, `enc` with AES-CBC, `base64`, `rand`, `genrsa`, `genpkey`, `rsa`, `pkey`, `req`, `x509` and
  `verify`. RSA only; random numbers come from the virtual machine, so keys are for exercises only.
- `sudo` follows `/etc/sudoers` and `/etc/sudoers.d`; `sudo -l` and `visudo`.
- Simulated services (`systemctl`, `journalctl`, `nginx -t`), packages (`apt`, `apt-get`, `dpkg`) and disks
  (`lsblk`, `blkid`, `fdisk`, `mkfs`, `mount`, `umount`, `df`, `/etc/fstab`).
- `rsync` for local copies, `crontab` with scheduled jobs and incremental backups with `tar --listed-incremental`.
- The machine and its network: `free`, `lscpu`, `ip` and `ping` (made up values).
- New checks: `git_file_not_tracked`, `file_acl`, `quota_limits`, `service_state`, `disk_partition`, `mounted`,
  `package_state` and `sudo_allowed`; the clean working tree check respects ignore rules.
- 20 new ready exercises: `git-ignore`, `git-untrack`, `git-semver`, `number-systems`, `acl-project`, `user-quota`,
  `hash-verify`, `base64-codec`, `openssl-encrypt`, `openssl-self-signed`, `backup-restore`, `service-manage`,
  `disk-partition`, `mount-fstab`, `package-install`, `cron-backup`, `tar-incremental`, `least-privilege`,
  `sudo-least-privilege` and `privesc-find-fix`; 50 in all (39 Linux and 11 Git).
- Full screen button in the workspace.
- Fixed Serbian Cyrillic strings: file extensions and Git terms stay in Latin script.
- Differential tests: 351 command sequences, all identical to bash 5.2, coreutils 9.4, acl 2.3.2, bc 1.07.1,
  quota-tools 4.06, xxd 2023-10-25, rsync 3.2.7, OpenSSL 3.0.13 and git 2.43. Services, packages, disks and the
  network are simulations without differential cases.

## 0.3.0 (2026120302), 2026-12-03

- Phase 2, the Git set.
- Inspection and undo commands: `diff` (working tree, `--staged`/`--cached`, commit ranges, `--stat`, `--name-only`,
  `--name-status`, paths), `show` (commit diff, `--stat`, `<rev>:<path>`), `log` (`--graph`, `--stat`, `-p`,
  `--format`/`--pretty`, paths), `reset` (`--soft`, `--mixed`, `--hard`, paths), `restore` (`--staged`, `--source`),
  `revert` (with conflicts and `--abort`/`--continue`), `tag` (lightweight and annotated `-a -m` with tag objects),
  `rm` with safety checks, `mv`, `commit --amend`, `cat-file`, and `reflog`.
- Local bare remotes in the virtual file system: `init --bare`, `clone`, `remote` (`-v`, `add`, `remove`, `get-url`,
  `set-url`), `fetch`, `pull` (fast-forward and merge), `push` (`-u`, new branches, non-fast-forward rejection),
  `branch -a/-r/-vv`, upstream ahead/behind status, and `git.remote` in scenarios.
- History rewriting and stash: `cherry-pick` (with conflicts, `--continue`, `--abort`), `rebase` (with conflicts,
  `--continue`, `--abort`, `--skip`), and `stash` (`push`, `-m`, `-u`, `list`, `show`, `pop`, `apply`, `drop`, `clear`).
- Live SVG Git commit graph (`ui/git_graph.js`) with branch lanes, HEAD, branch, tag and remote badges, refreshed after
  every command, plus a Graph toggle button in the toolbar (`ui.showGitGraph`, on by default in `git` mode).
- `git_remote_synced` assertion in `grader.js` and bare repositories included in snapshots.
- 8 ready Git exercises (`git-first-repo`, `git-branch`, `git-merge-ff`, `git-merge-conflict`, `git-rebase`, `git-undo`,
  `git-stash`, `git-team`) with model solutions and translations in en, sr_lt and sr_cr.
- Differential tests: 271 command sequences, all identical to bash 5.2, coreutils 9.4 and git 2.43.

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
