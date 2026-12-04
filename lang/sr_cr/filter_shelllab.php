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
 * Language strings for filter_shelllab, language 'sr_cr'.
 *
 * @package    filter_shelllab
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

$string['check'] = 'Провери';
$string['check_command_not_used'] = 'Команда није коришћена';
$string['check_command_used'] = 'Коришћена команда';
$string['check_cwd_equals'] = 'Тренутни директоријум';
$string['check_dir_exists'] = 'Директоријум постоји';
$string['check_file_acl'] = 'ACL ставка';
$string['check_file_content_equals'] = 'Садржај фајла';
$string['check_file_content_regex'] = 'Садржај фајла одговара';
$string['check_file_exists'] = 'Фајл постоји';
$string['check_file_mode'] = 'Дозволе';
$string['check_file_not_exists'] = 'Фајл не постоји';
$string['check_file_owner'] = 'Власник';
$string['check_git_branch_exists'] = 'Грана постоји';
$string['check_git_clean_working_tree'] = 'Чист радни директоријум';
$string['check_git_commit_count'] = 'Број commit-ова';
$string['check_git_file_not_tracked'] = 'Фајл није у commit-у';
$string['check_git_file_tracked'] = 'Фајл је у commit-у';
$string['check_git_head_branch'] = 'Тренутна грана';
$string['check_git_merged_into'] = 'Грана је спојена';
$string['check_git_remote_synced'] = 'Удаљена грана је синхронизована';
$string['check_git_tag_exists'] = 'Таг постоји';
$string['check_last_exit_code'] = 'Излазни код последње команде';
$string['check_max_commands'] = 'Највише оволико команди';
$string['check_symlink_target'] = 'Симболичка веза';
$string['checkdone'] = 'Браво: све провере су прошле.';
$string['checkfailed'] = 'Још не';
$string['checkpassed'] = 'Урађено';
$string['checkscore'] = 'Прошло је {$a->passed} од {$a->total} провера.';
$string['editor_close'] = 'Затвори';
$string['editor_keys'] = 'Ctrl+S чува, Ctrl+X затвара';
$string['editor_readonly'] = 'Само за читање';
$string['editor_save'] = 'Сачувај';
$string['editor_saved'] = 'Сачувано.';
$string['editor_text'] = 'Садржај фајла {$a}';
$string['editor_title'] = 'Едитор: {$a}';
$string['editor_unsaved'] = 'Измене нису сачуване. Затвори још једном да их одбациш.';
$string['exitfullscreen'] = 'Изађи из целог екрана';
$string['files'] = 'Фајлови';
$string['filtername'] = 'ShellLab';
$string['fullscreen'] = 'Цео екран';
$string['gitgraph'] = 'Граф';
$string['gitgraph_aria'] = 'Git граф историје са {$a} commit-ова';
$string['gitgraph_empty'] = 'Још нема commit-ова.';
$string['help_intro'] = 'Ове команде су уграђене у shell. За било коју команду укуцај man и њено име, на пример "man ls".';
$string['inputhint'] = 'Укуцај команду и притисни Enter. Tab допуњава имена, стрелице горе и доле враћају раније команде, Ctrl+R их претражује, Ctrl+C поништава ред, а Ctrl+L брише екран.';
$string['invalidconfig'] = 'Ова ShellLab вежба не може да се прочита.';
$string['key_amp'] = 'Знак анд';
$string['key_ctrlc'] = 'Ctrl+C, поништи ред';
$string['key_dash'] = 'Цртица';
$string['key_down'] = 'Следећа команда';
$string['key_pipe'] = 'Цев';
$string['key_redirect'] = 'Преусмери у фајл';
$string['key_slash'] = 'Коса црта';
$string['key_tab'] = 'Tab, допуни име';
$string['key_tilde'] = 'Тилда, почетни директоријум';
$string['key_up'] = 'Претходна команда';
$string['keys'] = 'Посебни тастери';
$string['man_alias'] = 'дефинише или приказује алијасе';
$string['man_awk'] = 'језик за претрагу и обраду текста по колонама';
$string['man_basename'] = 'уклања директоријум и наставак из имена фајла';
$string['man_bash'] = 'извршава команде из текста или скрипте';
$string['man_cat'] = 'исписује фајлове један за другим';
$string['man_cd'] = 'мења тренутни директоријум';
$string['man_chgrp'] = 'мења групу фајлова';
$string['man_chmod'] = 'мења дозволе фајлова';
$string['man_chown'] = 'мења власника и групу фајлова';
$string['man_clear'] = 'брише екран терминала';
$string['man_cp'] = 'копира фајлове и директоријуме';
$string['man_cut'] = 'исписује изабране делове редова';
$string['man_date'] = 'исписује датум и време';
$string['man_diff'] = 'пореди фајлове ред по ред';
$string['man_dirname'] = 'уклања последњи део имена фајла';
$string['man_du'] = 'процењује заузеће диска';
$string['man_echo'] = 'исписује ред текста';
$string['man_env'] = 'покреће команду у измењеном окружењу';
$string['man_exit'] = 'излази из shell-а или скрипте';
$string['man_export'] = 'чини променљиве видљивим командама';
$string['man_find'] = 'тражи фајлове у стаблу директоријума';
$string['man_getfacl'] = 'приказује листе контроле приступа (ACL) фајлова';
$string['man_git'] = 'систем за контролу верзија';
$string['man_grep'] = 'исписује редове који одговарају обрасцу';
$string['man_groupadd'] = 'прави нову групу';
$string['man_groupdel'] = 'брише групу';
$string['man_groups'] = 'исписује групе корисника';
$string['man_head'] = 'исписује прве редове фајлова';
$string['man_help'] = 'приказује помоћ за уграђене команде';
$string['man_history'] = 'приказује историју команди';
$string['man_hostname'] = 'исписује име рачунара';
$string['man_id'] = 'исписује идентификаторе корисника и група';
$string['man_kill'] = 'шаље сигнал процесу';
$string['man_ln'] = 'прави везе између фајлова';
$string['man_ls'] = 'приказује садржај директоријума';
$string['man_man'] = 'приказује упутство за команду';
$string['man_mkdir'] = 'прави директоријуме';
$string['man_mv'] = 'премешта или преименује фајлове';
$string['man_name'] = 'NAZIV';
$string['man_nano'] = 'једноставан едитор текста';
$string['man_nl'] = 'нумерише редове фајлова';
$string['man_passwd'] = 'мења лозинку корисника';
$string['man_printenv'] = 'исписује променљиве окружења';
$string['man_printf'] = 'форматира и исписује податке';
$string['man_ps'] = 'приказује покренуте процесе';
$string['man_pwd'] = 'исписује тренутни директоријум';
$string['man_read'] = 'чита ред у променљиве';
$string['man_readlink'] = 'исписује циљ симболичке везе';
$string['man_realpath'] = 'исписује разрешену апсолутну путању';
$string['man_rev'] = 'обрће знакове сваког реда';
$string['man_rm'] = 'брише фајлове или директоријуме';
$string['man_rmdir'] = 'брише празне директоријуме';
$string['man_sed'] = 'едитор тока за филтрирање и мењање текста';
$string['man_seq'] = 'исписује низ бројева';
$string['man_set'] = 'подешава опције shell-а и параметре';
$string['man_setfacl'] = 'подешава листе контроле приступа (ACL) фајлова';
$string['man_sleep'] = 'чека задати број секунди';
$string['man_sort'] = 'сортира редове текста';
$string['man_source'] = 'извршава команде из фајла у овом shell-у';
$string['man_stat'] = 'приказује податке о фајловима';
$string['man_sudo'] = 'покреће команду као други корисник';
$string['man_synopsis'] = 'UPOTREBA';
$string['man_tail'] = 'исписује последње редове фајлова';
$string['man_tar'] = 'пакује и распакује архиве';
$string['man_tee'] = 'копира улаз у фајлове и на излаз';
$string['man_test'] = 'проверава врсту фајлова и пореди вредности';
$string['man_touch'] = 'мења време фајлова или прави празне фајлове';
$string['man_tr'] = 'замењује или брише знакове';
$string['man_tree'] = 'приказује директоријуме као стабло';
$string['man_type'] = 'приказује како би се име извршило';
$string['man_uname'] = 'исписује податке о систему';
$string['man_uniq'] = 'пријављује или изоставља поновљене редове';
$string['man_unset'] = 'уклања променљиве или функције';
$string['man_useradd'] = 'прави новог корисника';
$string['man_userdel'] = 'брише корисника';
$string['man_usermod'] = 'мења кориснички налог';
$string['man_wc'] = 'броји редове, речи и бајтове';
$string['man_which'] = 'приказује пуну путању команди';
$string['man_whoami'] = 'исписује име тренутног корисника';
$string['msg_depth'] = 'команде су угнежђене дубље од {$a} нивоа (бесконачна рекурзија?).';
$string['msg_editor_terminal'] = 'едитор ради само у прозору терминала.';
$string['msg_editor_usage'] = 'наведи име фајла који уређујеш, на пример "nano notes.txt".';
$string['msg_git_editor'] = 'ShellLab још нема едитор за поруке commit-а: користи git commit -m "poruka".';
$string['msg_history_clear'] = 'историја ове вежбе не може да се обрише.';
$string['msg_nested_shell'] = 'интерактивни shell унутар терминала није подржан; користи "bash -c" или скрипту.';
$string['msg_output'] = 'излаз је већи од 1 MB, команда је заустављена.';
$string['msg_quota'] = 'виртуелни диск је пун (превише фајлова или података).';
$string['msg_steps'] = 'команда је заустављена после {$a} корака (бесконачна петља?).';
$string['msg_sudo_shell'] = 'роот shell није подржан; стави sudo испред сваке команде.';
$string['output'] = 'Излаз терминала';
$string['pluginname'] = 'ShellLab';
$string['preset_acl-project_task'] = 'У /srv/project додели кориснику "ana" права rwx на /srv/project и rw- на /srv/project/spec.txt, а кориснику "bob" права r-x на /srv/project и r-- на /srv/project/spec.txt. Постави подразумевани (default) ACL на /srv/project који кориснику "ana" даје rwx, па направи фајл /srv/project/plan.txt да га наследи.';
$string['preset_acl-project_title'] = 'Дозволе пројекта уз ACL';
$string['preset_append-log_task'] = 'Додај ред "backup done" на крај фајла "log.txt", а да не обришеш редове који су већ у њему.';
$string['preset_append-log_title'] = 'Дописивање у лог';
$string['preset_archive_task'] = 'Спакуј директоријум "project" у компресовану архиву "project.tar.gz".';
$string['preset_archive_title'] = 'Паковање архиве';
$string['preset_awk-total_task'] = 'Друга колона фајла "sales.txt" је број продатих комада. Упиши збир те колоне у "total.txt".';
$string['preset_awk-total_title'] = 'Збир колоне';
$string['preset_backup-copy_task'] = 'Копирај цео директоријум "site" са свим поддиректоријумима у "site.bak". Оригинал мора да остане где је.';
$string['preset_backup-copy_title'] = 'Резервна копија';
$string['preset_cleanup_task'] = 'Обриши све фајлове који се завршавају на .tmp у директоријуму "work" и свим његовим поддиректоријумима. Остале фајлове задржи.';
$string['preset_cleanup_title'] = 'Чишћење';
$string['preset_count-lines_task'] = 'Преброј редове фајла "names.txt" и упиши само број у "count.txt".';
$string['preset_count-lines_title'] = 'Преброј редове';
$string['preset_cut-column_task'] = 'Упиши адресе електронске поште, трећу колону фајла "people.csv" без реда са заглављем, у "emails.txt".';
$string['preset_cut-column_title'] = 'Једна колона';
$string['preset_find-logs_task'] = 'Пронађи све фајлове који се завршавају на .log испод "srv", у свим поддиректоријумима, и упиши списак у "logs.txt".';
$string['preset_find-logs_title'] = 'Пронађи логове';
$string['preset_first-steps_task'] = 'У свом почетном директоријуму направи директоријум "projects" и у њему празан фајл "notes.txt".';
$string['preset_first-steps_title'] = 'Први кораци';
$string['preset_git-branch_task'] = 'Направи грану "feature" и пређи на њу, направи фајл "feature.txt", сачувај га commit-ом на "feature" и врати се на "main".';
$string['preset_git-branch_title'] = 'Рад са гранама';
$string['preset_git-first-repo_task'] = 'Иницијализуј Git репозиторијум у "~/project", направи "README.md", додај га и направи први commit, па га означи тагом "v1.0".';
$string['preset_git-first-repo_title'] = 'Први репозиторијум';
$string['preset_git-ignore_task'] = 'Направи ".gitignore" тако да Git игнорише фолдер "build/", све ".log" фајлове и ".env", па га сачувај commit-ом. Не бриши игнорисане фајлове.';
$string['preset_git-ignore_title'] = 'Игнорисање фајлова уз .gitignore';
$string['preset_git-merge-conflict_task'] = 'Споји "feature" у "main", реши конфликт у фајлу "config.txt" тако да садржи "port=9090" и потврди спајање commit-ом.';
$string['preset_git-merge-conflict_title'] = 'Конфликт при спајању';
$string['preset_git-merge-ff_task'] = 'Споји грану "hotfix" у "main" (fast-forward) и остави радни директоријум чистим.';
$string['preset_git-merge-ff_title'] = 'Fast-forward спајање';
$string['preset_git-rebase_task'] = 'Пребаци тренутну грану "feature" на врх гране "main" командом "git rebase" да историја буде линеарна.';
$string['preset_git-rebase_title'] = 'Линеарна историја уз rebase';
$string['preset_git-semver_task'] = 'Означи тренутни commit анотираним тагом "v1.0.0-rc.1". Затим промени "app.txt" у "stable", направи commit и означи га анотираним тагом "v1.0.0". Провери резултат командом "git describe".';
$string['preset_git-semver_title'] = 'Семантичко верзионисање уз тагове';
$string['preset_git-stash_task'] = 'Склони несачувану измену у "app.txt" командом "git stash", направи commit са фајлом "hotfix.txt", па врати склоњену измену.';
$string['preset_git-stash_title'] = 'Чување рада уз stash';
$string['preset_git-team_task'] = 'Преузми измене колеге са "origin", додај нови фајл "mine.txt" у commit на "main" и пошаљи "main" на "origin".';
$string['preset_git-team_title'] = 'Тимски рад са удаљеним репозиторијумом';
$string['preset_git-undo_task'] = 'Безбедно поништи последњи покварени commit командом "git revert --no-edit HEAD" тако да "app.txt" поново садржи "ok".';
$string['preset_git-undo_title'] = 'Поништавање уз revert';
$string['preset_git-untrack_task'] = 'Тајни фајл ".env" је грешком ушао у commit. Уклони га из индекса командом "git rm --cached" (нека остане на диску), додај га у ".gitignore" и направи commit.';
$string['preset_git-untrack_title'] = 'Престанак праћења фајла';
$string['preset_grep-errors_task'] = 'Упиши сваки ред фајла "app.log" који садржи "ERROR" у нови фајл "errors.txt".';
$string['preset_grep-errors_title'] = 'Пронађи грешке';
$string['preset_make-executable_task'] = 'Подеси дозволе фајла "deploy.sh" тако да само ти можеш да га читаш, мењаш и покрећеш (rwx------).';
$string['preset_make-executable_title'] = 'Приватна скрипта';
$string['preset_navigate_task'] = 'Пређи у директоријум /var/log и погледај шта се у њему налази.';
$string['preset_navigate_title'] = 'Кретање кроз директоријуме';
$string['preset_organize_task'] = 'Премести слике (.jpg и .png) из "inbox" у нови директоријум "images", а текстуалне фајлове (.txt) у нови директоријум "texts".';
$string['preset_organize_title'] = 'Сређивање директоријума';
$string['preset_script-backup_task'] = 'Напиши скрипту "backup.sh" која петљом "for" копира сваки .txt фајл из "docs" у директоријум "backup", и покрени је.';
$string['preset_script-backup_title'] = 'Скрипта са петљом';
$string['preset_script-greet_task'] = 'Напиши скрипту "greet.sh" која поздравља име дато као први аргумент ($1), дај јој дозволе rwxr-xr-x и покрени је.';
$string['preset_script-greet_title'] = 'Прва скрипта';
$string['preset_sed-config_task'] = 'Помоћу команде "sed" промени свако "debug=true" у фајлу "app.ini" у "debug=false", у самом фајлу.';
$string['preset_sed-config_title'] = 'Промена подешавања';
$string['preset_shared-folder_task'] = 'Подеси дозволе директоријума "shared" на rwxr-x---, а оба фајла у њему на rw-r-----.';
$string['preset_shared-folder_title'] = 'Дељени директоријум';
$string['preset_sort-unique_task'] = 'Упиши имена из "visitors.txt" у "unique.txt", сортирана по абецеди и свако име само једном.';
$string['preset_sort-unique_title'] = 'Сортирано, свако једном';
$string['preset_symlink_task'] = 'У почетном директоријуму направи симболичку везу "current" која показује на релативну путању "releases/v2".';
$string['preset_symlink_title'] = 'Симболичка веза';
$string['preset_top-visitor_task'] = 'Прва колона фајла "access.log" је IP адреса. Пронађи адресу са највише захтева и упиши је у "top.txt" (број испред ње сме да остане).';
$string['preset_top-visitor_title'] = 'Најчешћи посетилац';
$string['preset_users-groups_task'] = 'Направи групу "devs" и корисника "ana" са почетним директоријумом, па додај "ana" у групу "devs". Потребан је sudo.';
$string['preset_users-groups_title'] = 'Корисници и групе';
$string['preset_write-file_task'] = 'Направи фајл "hello.txt" са једним редом "Hello, Linux!".';
$string['preset_write-file_title'] = 'Писање у фајл';
$string['privacy:metadata'] = 'Филтер ShellLab не чува личне податке.';
$string['reset'] = 'Из почетка';
$string['term_search'] = 'претрага уназад';
$string['term_search_failed'] = 'неуспешна претрага уназад';
$string['terminal'] = 'Терминал';
$string['toolbar'] = 'ShellLab алати';
$string['tree_denied'] = 'приступ одбијен';
$string['tree_more'] = 'остали фајлови нису приказани';
