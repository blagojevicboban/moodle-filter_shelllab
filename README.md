# ShellLab filter for Moodle (filter_shelllab)

**Website:** [ShellLab on CodeLab Edu](https://codelabedu.com/linux-git-terminal-moodle) · [playground](https://codelabedu.com/play-shelllab) · [free question packs](https://codelabedu.com/packs)

ShellLab turns an embedded exercise into a live Linux terminal with a virtual file system and Git. Everything runs in
the browser: no server, container or virtual machine per student, and nothing the student types can reach the real
server.

**Status: 0.8.0 alpha.** Both the Linux set and the Git set are done: the shell language for scripts, about 100
Linux commands, the full Git workflow (`diff`, `show`, `log --graph`, `reset`, `restore`, `revert`, `tag`, `mv`, `rm`,
`commit --amend`, `reflog`, bare remotes with `clone`/`remote`/`fetch`/`pull`/`push`, `cherry-pick`, `rebase`, `stash`,
`.gitignore` with `check-ignore` and `clean`, `describe`), a terminal with colours, Tab completion and history search, a
file tree, a live SVG Git commit graph, the nano editor and 61 ready exercises (45 Linux + 16 Git) with a Check button.

## What it has

- **Shell language:** quotes, variables, globs, pipes, redirects, `&&`, `||`, `if`, `for`, `while`, `until`, `case`,
  functions with `local` and `return`, subshells, `$(...)`, `$((...))`, all `${...}` expansions, `test`, `[` and `[[`,
  here-documents, `read`, `source`, `set -e -u -x` and scripts (`bash s.sh`, `./s.sh` needs the `x` permission).
- **Commands:** files (`ls`, `cp`, `mv`, `ln`, `rm`, `rmdir`, `mkdir`, `touch`, `tree`, `stat`, `find`, `chmod`,
  `chown`, `chgrp`, `getfacl`, `setfacl`, `quota`, `setquota`, `repquota`, `du`), text (`cat`, `grep`, `head`, `tail`,
  `sort`, `uniq`, `cut`, `tr`, `tee`, `wc`, `diff`, `nl`, `rev`, `seq`, `printf`, `sed`, `awk`, `bc` with `-l`), checksums
  and encodings (`md5sum`, `sha1sum`, `sha256sum` with `-c`, `base64`, `xxd`, `od`), `openssl`
  (OpenSSL 3.0: `dgst` with `-hmac`, `-sign` and `-verify`, `enc` with AES-CBC, `base64`, `rand`, `genrsa`, `genpkey`,
  `rsa`, `pkey`, `req`, `x509`, `verify` and `s_client` against the simulated
  nginx, whose `listen ... ssl` servers present their certificates (the TLS session itself is not simulated); RSA only, keys and certificates are exchangeable with a real system, but the
  random numbers come from the virtual machine so that a replayed attempt gets the same keys: for exercises only), `gpg`
  (GnuPG 2.4: `--quick-gen-key`, `--gen-key`, listing, `--export`, `--import`, deleting, `--sign`, `--clearsign`,
  `--detach-sign`, `--verify`, `--encrypt`, `--decrypt`, `--symmetric`; Ed25519 and cv25519 keys only, no compressed
  or AEAD data and no key signing; keys, signatures and messages are exchangeable with a real system; for exercises
  only), local
  copies with `rsync` (`-a`, `-r`, `-u`, `-n`, `-v`, `-i`, `--delete`, `--exclude`; the byte counts of the `-v` summary
  are estimates), services
  (`systemctl`, `journalctl`, `nginx -t` over simulated `ssh`, `nginx` and `cron` units with a journal and
  `/var/log/syslog`; modelled on systemd 255, not compared with a real one), packages
  (`apt`, `apt-get`, `dpkg -l/-L/-s/-S` over a small local catalog; removing a package takes its commands away, nothing
  is downloaded, sizes are estimates, no differential cases), `crontab` (the jobs run while the
  `cron` service is active; every command line is one minute of the virtual clock and the output of jobs is dropped),
  the machine and its network (`free`, `lscpu`, `ip address|link|route`, `ping` of the machine and its gateway; made up
  values), disks (`lsblk`, `blkid`, `fdisk` including MBR primary, extended and logical partitions and GPT tables, `mkfs.ext4`, `mkfs.vfat`, `mkswap`, `swapon`, `swapoff`, `mount`, `umount`, `df` and
  `/etc/fstab` over a simulated system disk and an empty second disk `/dev/sdb`; messages
  follow util-linux 2.39 and e2fsprogs 1.47, sizes of free space are estimates, no differential cases), system
  (`sudo` with the rules of `/etc/sudoers` and `/etc/sudoers.d`, `sudo -l`, `visudo`; no password
  is asked, `useradd`, `usermod`, `groupadd`, `passwd`, `id`, `groups`, `ps`, `env`, `which`, `type`, `uname`, `date`),
  `tar` (with `--listed-incremental`), `man`, `help` and Git (`init` including `--bare`, `clone`, `remote`, `fetch`, `pull`, `push`, `add`, `rm`,
  `mv`, `commit` including `--amend`, `status`, `diff`, `show`, `log` with `--graph`/`--stat`/`-p`/`--format`, `branch
  -a/-r/-vv`, `switch`, `checkout`, `merge`, `reset`, `restore`, `revert`, `cherry-pick`, `rebase`, `stash`, `tag`
  including `-n`, `describe`, `reflog`, `rev-parse`, `cat-file`, `config`, `ls-files`, `check-ignore`, `clean`; `status
  --ignored`). Ignore rules come from `.gitignore` in every directory, `.git/info/exclude` and `core.excludesFile`.
- **Simulated GitHub** on the remote (bare) repository: the `gh` command (`issue create/list/view/close/reopen/comment`,
  `pr create/list/view/diff/checks/comment/close/review/merge` with `--merge`, `--squash`, `--rebase`, `--delete-branch`,
  `run list/view` with `--log`, `auth status`), protected branches (a direct push is refused with the GH006 message),
  closing keywords (`Fixes #3` in a commit or pull request closes the issue when it reaches the default branch) and
  **Actions**: `.github/workflows/*.yml` is parsed (a YAML subset checked against PyYAML) and runs on `push` and
  `pull_request` with `branches` filters, `jobs`, `needs`, `strategy.matrix`, `env`, `${{ }}` for `github`, `env`,
  `matrix`, `runner`, `run:` steps (executed in a copy of the commit by the ShellLab shell, `bash -e`), `if:` with
  `success()`, `failure()`, `always()`, `contains`, `startsWith`, `endsWith`, `format`, `&&`, `||`, `!` and `==`, `continue-on-error`,
  `paths` / `paths-ignore`, `workflow_dispatch` with `inputs` (`gh workflow list/run -f key=value`), step `id` with
  `$GITHUB_OUTPUT`, job `outputs` and `needs.JOB.outputs.NAME`; `uses:` actions are no-ops. `gh pr checkout` and a read-only
  `gh api` are available too. A Remote panel next to
  the terminal lists issues, pull requests and runs. Saving a `.yml` file in nano reports the line of a YAML error.
  There is no real GitHub to compare with, so this part has unit tests (`tests/unit/github.test.mjs`), not differential
  ones; you cannot approve your own pull request, as on GitHub, so reviews come from teammates seeded by the scenario or from
  a second account entered with `su` (`sudo useradd -m ana`, `su ana`, `exit`; no passwords, root only from root):
  `git.remote.hub = {protected: ["main"], requireReview: true, issues: [{title, body, author, labels, closed}],
  prs: [{title, body, head, base, author, reviews: [{author, state}]}]}`, and `git.remote.ahead` steps may carry a
  `branch` to create the head branch of a seeded pull request.
- **Live Git graph** beside the terminal (`ui.showGitGraph`, on by default in `git` mode) showing commit lanes, `HEAD`,
  branches, tags and remote-tracking refs, refreshed after every command.
- **Terminal:** ANSI colours (`ls --color`, `grep --color`), Tab completion (commands, paths, `~`, variables), history
  with the arrow keys, Ctrl+R, Ctrl+C, Ctrl+L, Ctrl+A/E/U/K/W, continuation lines, light/dark/high-contrast colour themes
  and a key bar on touch screens.
- **File tree** beside the terminal with permissions and owners, refreshed after every command (`ui.showFileTree`).
- **nano / edit** open an editor panel; saving goes through the virtual file system, so permissions and quotas apply.
- **Accounts:** users, groups, rwx permissions, POSIX ACLs (`getfacl`, `setfacl` with masks and default ACLs), disk
  quotas per user and group (soft and hard limits with grace periods), `/etc/passwd` and `/etc/group` as on Ubuntu.
- **Limits:** a step budget stops endless loops, output is capped at 1 MB, quotas limit files and bytes, and a virtual
  clock (60 seconds per command line) makes every run repeatable.
- **Grading:** a snapshot of the final state (files, history, edits, repositories) is checked against the assertions of
  the scenario. `qtype_shelllab` sends the same snapshot to the server, which checks it again.

## Ready exercises

A scenario with `"preset": "<id>"` loads one of 61 exercises (45 Linux and 16 Git) with its files, task text and checks;
the Check button shows which checks pass. Linux ids: `first-steps`, `navigate`, `organize`, `backup-copy`, `cleanup`,
`make-executable`, `shared-folder`, `shared-folder-acl`, `symlink`, `write-file`, `append-log`, `grep-errors`, `count-lines`, `sort-unique`,
`top-visitor`, `cut-column`, `sed-config`, `awk-total`, `find-logs`, `script-greet`, `script-backup`, `users-groups`,
`archive`, `acl-project`, `number-systems`, `user-quota`, `hash-verify`, `base64-codec`, `openssl-encrypt`, `openssl-self-signed`, `openssl-tls-check`, `gpg-sign-pair`,
`backup-restore`,
`service-manage`, `disk-partition`, `mount-fstab`, `swap-partition`, `logical-partitions`, `gpt-partition`,
`package-install`, `cron-backup`, `tar-incremental`, `least-privilege`,
`sudo-least-privilege`, `privesc-find-fix`. Git ids: `git-first-repo`, `git-branch`, `git-merge-ff`,
`git-merge-conflict`, `git-rebase`, `git-undo`, `git-stash`, `git-team`, `git-ignore`, `git-untrack`, `git-semver`, `gh-issue-fix`, `gh-actions-test`, `gh-protected-main`, `team-conflict`, `gh-two-accounts`.
Own files and checks of the scenario are added to those of the preset.

## Tested against real bash and git

`tests/differential/` holds 356 command sequences. `devtools/shelllab-diff.mjs` runs them in bash 5.2, coreutils 9.4,
acl 2.3.2, bc 1.07.1, quota-tools 4.06, xxd 2023-10-25, rsync 3.2.7, OpenSSL 3.0.13, GnuPG 2.4.4 and git 2.43 (WSL, `LC_ALL=C.UTF-8`) and in the engine and compares output, exit
codes and the final files: all 356 are identical. The expected results are stored in `tests/differential/expected.json`,
so CI runs the comparison without bash. The unit tests also run the model solution of every ready exercise.

Run the tests: `node --import ./tests/register.mjs --test "tests/unit/*.test.mjs"`

## Embedding

```html
<div class="shelllab-embed" data-shelllab="1" data-config='{"schema":"shelllab-v1","mode":"linux","files":{"/home/student/notes.txt":"hello\n"}}'></div>
<div class="shelllab-embed" data-shelllab="1" data-config='{"schema":"shelllab-v1","preset":"grep-errors"}'></div>
```

The TinyMCE plugin `tiny_shelllab` inserts such blocks.

## Requirements

Moodle 4.5 to 5.3, PHP 8.2 or later.

## Support the project

This plugin is free and open source, and every feature in it stays free. If it is useful in your teaching, you can support its development:

- [Sponsor on GitHub](https://github.com/sponsors/blagojevicboban)
- [Donate via PayPal](https://paypal.me/blagojevicboban)

A donation is voluntary. It does not unlock features or buy support. Bug reports and ideas are just as welcome in the issue tracker of this repository.

## License

GNU GPL v3 or later.
