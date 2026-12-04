<?php
// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// Moodle is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with Moodle.  If not, see <http://www.gnu.org/licenses/>.

/**
 * Language strings for filter_shelllab, language 'en'.
 *
 * @package    filter_shelllab
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

$string['check'] = 'Check';
$string['check_command_not_used'] = 'Command not used';
$string['check_command_used'] = 'Command used';
$string['check_cwd_equals'] = 'Current directory';
$string['check_dir_exists'] = 'Directory exists';
$string['check_file_acl'] = 'ACL entry';
$string['check_file_content_equals'] = 'File content';
$string['check_file_content_regex'] = 'File content matches';
$string['check_file_exists'] = 'File exists';
$string['check_file_mode'] = 'Permissions';
$string['check_file_not_exists'] = 'File does not exist';
$string['check_file_owner'] = 'Owner';
$string['check_git_branch_exists'] = 'Branch exists';
$string['check_git_clean_working_tree'] = 'Clean working tree';
$string['check_git_commit_count'] = 'Number of commits';
$string['check_git_file_not_tracked'] = 'File not committed';
$string['check_git_file_tracked'] = 'File committed';
$string['check_git_head_branch'] = 'Current branch';
$string['check_git_merged_into'] = 'Branch merged';
$string['check_git_remote_synced'] = 'Remote branch synced';
$string['check_git_tag_exists'] = 'Tag exists';
$string['check_last_exit_code'] = 'Exit status of the last command';
$string['check_max_commands'] = 'At most this many commands';
$string['check_symlink_target'] = 'Symbolic link';
$string['checkdone'] = 'Well done: every check passes.';
$string['checkfailed'] = 'Not yet';
$string['checkpassed'] = 'Done';
$string['checkscore'] = '{$a->passed} of {$a->total} checks pass.';
$string['editor_close'] = 'Close';
$string['editor_keys'] = 'Ctrl+S save, Ctrl+X close';
$string['editor_readonly'] = 'Read only';
$string['editor_save'] = 'Save';
$string['editor_saved'] = 'Saved.';
$string['editor_text'] = 'Content of {$a}';
$string['editor_title'] = 'Editor: {$a}';
$string['editor_unsaved'] = 'The changes are not saved. Close again to discard them.';
$string['exitfullscreen'] = 'Exit full screen';
$string['files'] = 'Files';
$string['filtername'] = 'ShellLab';
$string['fullscreen'] = 'Full screen';
$string['gitgraph'] = 'Graph';
$string['gitgraph_aria'] = 'Git commit graph with {$a} commits';
$string['gitgraph_empty'] = 'No commits yet.';
$string['help_intro'] = 'These shell commands are built in. Type man followed by a name for any command, for example man ls.';
$string['inputhint'] = 'Type a command and press Enter. Tab completes names, arrow up and down recall earlier commands, Ctrl+R searches them, Ctrl+C cancels the line and Ctrl+L clears the screen.';
$string['invalidconfig'] = 'This ShellLab exercise could not be read.';
$string['key_amp'] = 'Ampersand';
$string['key_ctrlc'] = 'Ctrl+C, cancel the line';
$string['key_dash'] = 'Dash';
$string['key_down'] = 'Next command';
$string['key_pipe'] = 'Pipe';
$string['key_redirect'] = 'Redirect to a file';
$string['key_slash'] = 'Slash';
$string['key_tab'] = 'Tab, complete the name';
$string['key_tilde'] = 'Tilde, home folder';
$string['key_up'] = 'Previous command';
$string['keys'] = 'Special keys';
$string['man_alias'] = 'define or show aliases';
$string['man_awk'] = 'pattern scanning and text processing language';
$string['man_basename'] = 'strip the directory and suffix from a file name';
$string['man_bash'] = 'run commands from a string or a script';
$string['man_cat'] = 'print files one after another';
$string['man_cd'] = 'change the working directory';
$string['man_chgrp'] = 'change the group of files';
$string['man_chmod'] = 'change the permissions of files';
$string['man_chown'] = 'change the owner and group of files';
$string['man_clear'] = 'clear the terminal screen';
$string['man_cp'] = 'copy files and directories';
$string['man_cut'] = 'print selected parts of lines';
$string['man_date'] = 'print the date and time';
$string['man_diff'] = 'compare files line by line';
$string['man_dirname'] = 'strip the last part of a file name';
$string['man_du'] = 'estimate the disk space of files';
$string['man_echo'] = 'print a line of text';
$string['man_env'] = 'run a command with a changed environment';
$string['man_exit'] = 'leave the shell or a script';
$string['man_export'] = 'make variables visible to commands';
$string['man_find'] = 'search for files in a directory tree';
$string['man_getfacl'] = 'get file access control lists';
$string['man_git'] = 'the version control system';
$string['man_grep'] = 'print lines that match a pattern';
$string['man_groupadd'] = 'create a new group';
$string['man_groupdel'] = 'delete a group';
$string['man_groups'] = 'print the groups of a user';
$string['man_head'] = 'print the first lines of files';
$string['man_help'] = 'show help for the shell builtins';
$string['man_history'] = 'show the command history';
$string['man_hostname'] = 'print the name of the computer';
$string['man_id'] = 'print user and group ids';
$string['man_kill'] = 'send a signal to a process';
$string['man_ln'] = 'make links between files';
$string['man_ls'] = 'list directory contents';
$string['man_man'] = 'show the manual page of a command';
$string['man_mkdir'] = 'make directories';
$string['man_mv'] = 'move or rename files';
$string['man_name'] = 'NAME';
$string['man_nano'] = 'a simple text editor';
$string['man_nl'] = 'number the lines of files';
$string['man_passwd'] = 'change the password of a user';
$string['man_printenv'] = 'print environment variables';
$string['man_printf'] = 'format and print data';
$string['man_ps'] = 'show the running processes';
$string['man_pwd'] = 'print the working directory';
$string['man_read'] = 'read a line into variables';
$string['man_readlink'] = 'print the target of a symbolic link';
$string['man_realpath'] = 'print the resolved absolute path';
$string['man_rev'] = 'reverse the characters of every line';
$string['man_rm'] = 'remove files or directories';
$string['man_rmdir'] = 'remove empty directories';
$string['man_sed'] = 'stream editor for filtering and changing text';
$string['man_seq'] = 'print a sequence of numbers';
$string['man_set'] = 'set shell options and positional parameters';
$string['man_setfacl'] = 'set file access control lists';
$string['man_sleep'] = 'wait for a number of seconds';
$string['man_sort'] = 'sort lines of text';
$string['man_source'] = 'run commands from a file in this shell';
$string['man_stat'] = 'show the status of files';
$string['man_sudo'] = 'run a command as another user';
$string['man_synopsis'] = 'SYNOPSIS';
$string['man_tail'] = 'print the last lines of files';
$string['man_tar'] = 'pack and unpack archives';
$string['man_tee'] = 'copy input to files and to the output';
$string['man_test'] = 'check file types and compare values';
$string['man_touch'] = 'change file times or create empty files';
$string['man_tr'] = 'translate or delete characters';
$string['man_tree'] = 'list directories as a tree';
$string['man_type'] = 'show how a name would be run';
$string['man_uname'] = 'print system information';
$string['man_uniq'] = 'report or omit repeated lines';
$string['man_unset'] = 'remove variables or functions';
$string['man_useradd'] = 'create a new user';
$string['man_userdel'] = 'delete a user';
$string['man_usermod'] = 'change a user account';
$string['man_wc'] = 'count lines, words and bytes';
$string['man_which'] = 'show the full path of commands';
$string['man_whoami'] = 'print the current user name';
$string['msg_depth'] = 'the commands are nested deeper than {$a} levels (endless recursion?).';
$string['msg_editor_terminal'] = 'the editor works only in the terminal window.';
$string['msg_editor_usage'] = 'give the name of the file to edit, for example nano notes.txt.';
$string['msg_git_editor'] = 'ShellLab has no editor for commit messages yet: use git commit -m "message".';
$string['msg_history_clear'] = 'the history of this exercise cannot be cleared.';
$string['msg_nested_shell'] = 'an interactive shell inside the terminal is not supported; use bash -c or a script.';
$string['msg_output'] = 'the output is larger than 1 MB, the command was stopped.';
$string['msg_quota'] = 'the virtual disk is full (too many files or too much data).';
$string['msg_steps'] = 'the command was stopped after {$a} steps (an endless loop?).';
$string['msg_sudo_shell'] = 'a root shell is not supported; put sudo in front of each command.';
$string['output'] = 'Terminal output';
$string['pluginname'] = 'ShellLab';
$string['preset_acl-project_task'] = 'In /srv/project, grant user "ana" rwx on /srv/project and rw- on /srv/project/spec.txt, and grant user "bob" r-x on /srv/project and r-- on /srv/project/spec.txt. Set a default ACL on /srv/project giving "ana" rwx, then create /srv/project/plan.txt so it inherits it.';
$string['preset_acl-project_title'] = 'Project permissions with ACL';
$string['preset_append-log_task'] = 'Add the line "backup done" to the end of "log.txt" without deleting the lines that are already there.';
$string['preset_append-log_title'] = 'Append to a log';
$string['preset_archive_task'] = 'Pack the folder "project" into the compressed archive "project.tar.gz".';
$string['preset_archive_title'] = 'Pack an archive';
$string['preset_awk-total_task'] = 'The second column of "sales.txt" is the number of pieces sold. Write the total of that column into "total.txt".';
$string['preset_awk-total_title'] = 'Add up a column';
$string['preset_backup-copy_task'] = 'Copy the whole folder "site" with all its subfolders to "site.bak". The original must stay where it is.';
$string['preset_backup-copy_title'] = 'Backup copy';
$string['preset_cleanup_task'] = 'Delete every file ending in .tmp in the folder "work" and in all its subfolders. Keep all other files.';
$string['preset_cleanup_title'] = 'Clean up';
$string['preset_count-lines_task'] = 'Count the lines of "names.txt" and write only the number into "count.txt".';
$string['preset_count-lines_title'] = 'Count the lines';
$string['preset_cut-column_task'] = 'Write the e-mail addresses, the third column of "people.csv" without the header line, into "emails.txt".';
$string['preset_cut-column_title'] = 'One column';
$string['preset_find-logs_task'] = 'Find every file ending in .log under "srv", in all subfolders, and write the list into "logs.txt".';
$string['preset_find-logs_title'] = 'Find the logs';
$string['preset_first-steps_task'] = 'Create the folder "projects" in your home folder and an empty file "notes.txt" inside it.';
$string['preset_first-steps_title'] = 'First steps';
$string['preset_git-branch_task'] = 'Create and switch to the branch "feature", create "feature.txt", commit it on "feature", and switch back to "main".';
$string['preset_git-branch_title'] = 'Working with branches';
$string['preset_git-first-repo_task'] = 'Initialize a Git repository in ~/project, create "README.md", stage and commit it, and tag the commit as "v1.0".';
$string['preset_git-first-repo_title'] = 'First repository';
$string['preset_git-ignore_task'] = 'Create a ".gitignore" so that Git ignores the folder "build/", all ".log" files and ".env", then commit it. Do not delete the ignored files.';
$string['preset_git-ignore_title'] = 'Ignore files with .gitignore';
$string['preset_git-merge-conflict_task'] = 'Merge "feature" into "main", resolve the conflict in "config.txt" so it contains "port=9090", and commit the merge.';
$string['preset_git-merge-conflict_title'] = 'Merge conflict';
$string['preset_git-merge-ff_task'] = 'Fast-forward merge the branch "hotfix" into "main" and keep the working tree clean.';
$string['preset_git-merge-ff_title'] = 'Fast-forward merge';
$string['preset_git-rebase_task'] = 'Rebase the current branch "feature" onto "main" so the history is linear.';
$string['preset_git-rebase_title'] = 'Linear history with rebase';
$string['preset_git-semver_task'] = 'Tag the current commit with the annotated tag "v1.0.0-rc.1". Then change "app.txt" to "stable", commit it, and tag that commit with the annotated tag "v1.0.0". Check the result with "git describe".';
$string['preset_git-semver_title'] = 'Semantic versioning with tags';
$string['preset_git-stash_task'] = 'Stash your uncommitted change in "app.txt", create a commit adding "hotfix.txt", and restore your stashed work.';
$string['preset_git-stash_title'] = 'Save work with stash';
$string['preset_git-team_task'] = 'Pull your teammate\'s commit from "origin", commit a new file "mine.txt" on "main", and push "main" to "origin".';
$string['preset_git-team_title'] = 'Teamwork with a remote';
$string['preset_git-undo_task'] = 'Safely undo the last broken commit using "git revert --no-edit HEAD" so "app.txt" is "ok" again.';
$string['preset_git-undo_title'] = 'Undo with revert';
$string['preset_git-untrack_task'] = 'The secret file ".env" was committed by mistake. Remove it from the index with "git rm --cached" (keep it on disk), add it to ".gitignore", and commit.';
$string['preset_git-untrack_title'] = 'Stop tracking a file';
$string['preset_grep-errors_task'] = 'Write every line of "app.log" that contains "ERROR" into a new file "errors.txt".';
$string['preset_grep-errors_title'] = 'Find the errors';
$string['preset_make-executable_task'] = 'Set the permissions of "deploy.sh" so that only you can read, change and run it (rwx------).';
$string['preset_make-executable_title'] = 'Private script';
$string['preset_navigate_task'] = 'Go to the folder /var/log and look at what is in it.';
$string['preset_navigate_title'] = 'Moving around';
$string['preset_organize_task'] = 'Move the pictures (.jpg and .png) from "inbox" into a new folder "images" and the text files (.txt) into a new folder "texts".';
$string['preset_organize_title'] = 'Tidy up the inbox';
$string['preset_script-backup_task'] = 'Write the script "backup.sh" that copies every .txt file from "docs" into the folder "backup" with a for loop, and run it.';
$string['preset_script-backup_title'] = 'Script with a loop';
$string['preset_script-greet_task'] = 'Write the script "greet.sh" that greets the name given as its first argument ($1), give it the permissions rwxr-xr-x and run it.';
$string['preset_script-greet_title'] = 'First script';
$string['preset_sed-config_task'] = 'Use sed to change every "debug=true" in "app.ini" to "debug=false", in the file itself.';
$string['preset_sed-config_title'] = 'Change a setting';
$string['preset_shared-folder_task'] = 'Set the folder "shared" to rwxr-x--- and both files in it to rw-r-----.';
$string['preset_shared-folder_title'] = 'Shared folder';
$string['preset_sort-unique_task'] = 'Write the names from "visitors.txt" into "unique.txt", sorted alphabetically and each name only once.';
$string['preset_sort-unique_title'] = 'Sorted, each once';
$string['preset_symlink_task'] = 'Create a symbolic link "current" in your home folder that points to the relative path "releases/v2".';
$string['preset_symlink_title'] = 'Symbolic link';
$string['preset_top-visitor_task'] = 'The first column of "access.log" is the IP address. Find the address with the most requests and write it into "top.txt" (the count in front of it may stay).';
$string['preset_top-visitor_title'] = 'The busiest visitor';
$string['preset_users-groups_task'] = 'Create the group "devs" and the user "ana" with a home folder, then add "ana" to the group "devs". You need sudo.';
$string['preset_users-groups_title'] = 'Users and groups';
$string['preset_write-file_task'] = 'Create the file "hello.txt" with the single line "Hello, Linux!".';
$string['preset_write-file_title'] = 'Write a file';
$string['privacy:metadata'] = 'The ShellLab filter does not store any personal data.';
$string['reset'] = 'Reset';
$string['term_search'] = 'reverse-i-search';
$string['term_search_failed'] = 'failed reverse-i-search';
$string['terminal'] = 'Terminal';
$string['toolbar'] = 'ShellLab tools';
$string['tree_denied'] = 'permission denied';
$string['tree_more'] = 'more files are not shown';
