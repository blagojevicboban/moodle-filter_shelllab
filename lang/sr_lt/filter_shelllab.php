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
 * Language strings for filter_shelllab, language 'sr_lt'.
 *
 * @package    filter_shelllab
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

$string['check'] = 'Proveri';
$string['check_command_not_used'] = 'Komanda nije korišćena';
$string['check_command_used'] = 'Korišćena komanda';
$string['check_cwd_equals'] = 'Trenutni direktorijum';
$string['check_dir_exists'] = 'Direktorijum postoji';
$string['check_file_acl'] = 'ACL stavka';
$string['check_file_content_equals'] = 'Sadržaj fajla';
$string['check_file_content_regex'] = 'Sadržaj fajla odgovara';
$string['check_file_exists'] = 'Fajl postoji';
$string['check_file_mode'] = 'Dozvole';
$string['check_file_not_exists'] = 'Fajl ne postoji';
$string['check_file_owner'] = 'Vlasnik';
$string['check_git_branch_exists'] = 'Grana postoji';
$string['check_git_clean_working_tree'] = 'Čist radni direktorijum';
$string['check_git_commit_count'] = 'Broj commit-ova';
$string['check_git_file_not_tracked'] = 'Fajl nije u commit-u';
$string['check_git_file_tracked'] = 'Fajl je u commit-u';
$string['check_git_head_branch'] = 'Trenutna grana';
$string['check_git_merged_into'] = 'Grana je spojena';
$string['check_git_remote_synced'] = 'Udaljena grana je sinhronizovana';
$string['check_git_tag_exists'] = 'Tag postoji';
$string['check_last_exit_code'] = 'Izlazni kod poslednje komande';
$string['check_max_commands'] = 'Najviše ovoliko komandi';
$string['check_symlink_target'] = 'Simbolička veza';
$string['checkdone'] = 'Bravo: sve provere su prošle.';
$string['checkfailed'] = 'Još ne';
$string['checkpassed'] = 'Urađeno';
$string['checkscore'] = 'Prošlo je {$a->passed} od {$a->total} provera.';
$string['editor_close'] = 'Zatvori';
$string['editor_keys'] = 'Ctrl+S čuva, Ctrl+X zatvara';
$string['editor_readonly'] = 'Samo za čitanje';
$string['editor_save'] = 'Sačuvaj';
$string['editor_saved'] = 'Sačuvano.';
$string['editor_text'] = 'Sadržaj fajla {$a}';
$string['editor_title'] = 'Editor: {$a}';
$string['editor_unsaved'] = 'Izmene nisu sačuvane. Zatvori još jednom da ih odbaciš.';
$string['exitfullscreen'] = 'Izađi iz celog ekrana';
$string['files'] = 'Fajlovi';
$string['filtername'] = 'ShellLab';
$string['fullscreen'] = 'Ceo ekran';
$string['gitgraph'] = 'Graf';
$string['gitgraph_aria'] = 'Git graf istorije sa {$a} commit-ova';
$string['gitgraph_empty'] = 'Još nema commit-ova.';
$string['help_intro'] = 'Ove komande su ugrađene u shell. Za bilo koju komandu ukucaj man i njeno ime, na primer "man ls".';
$string['inputhint'] = 'Ukucaj komandu i pritisni Enter. Tab dopunjava imena, strelice gore i dole vraćaju ranije komande, Ctrl+R ih pretražuje, Ctrl+C poništava red, a Ctrl+L briše ekran.';
$string['invalidconfig'] = 'Ova ShellLab vežba ne može da se pročita.';
$string['key_amp'] = 'Znak and';
$string['key_ctrlc'] = 'Ctrl+C, poništi red';
$string['key_dash'] = 'Crtica';
$string['key_down'] = 'Sledeća komanda';
$string['key_pipe'] = 'Cev';
$string['key_redirect'] = 'Preusmeri u fajl';
$string['key_slash'] = 'Kosa crta';
$string['key_tab'] = 'Tab, dopuni ime';
$string['key_tilde'] = 'Tilda, početni direktorijum';
$string['key_up'] = 'Prethodna komanda';
$string['keys'] = 'Posebni tasteri';
$string['man_alias'] = 'definiše ili prikazuje alijase';
$string['man_awk'] = 'jezik za pretragu i obradu teksta po kolonama';
$string['man_basename'] = 'uklanja direktorijum i nastavak iz imena fajla';
$string['man_bash'] = 'izvršava komande iz teksta ili skripte';
$string['man_cat'] = 'ispisuje fajlove jedan za drugim';
$string['man_cd'] = 'menja trenutni direktorijum';
$string['man_chgrp'] = 'menja grupu fajlova';
$string['man_chmod'] = 'menja dozvole fajlova';
$string['man_chown'] = 'menja vlasnika i grupu fajlova';
$string['man_clear'] = 'briše ekran terminala';
$string['man_cp'] = 'kopira fajlove i direktorijume';
$string['man_cut'] = 'ispisuje izabrane delove redova';
$string['man_date'] = 'ispisuje datum i vreme';
$string['man_diff'] = 'poredi fajlove red po red';
$string['man_dirname'] = 'uklanja poslednji deo imena fajla';
$string['man_du'] = 'procenjuje zauzeće diska';
$string['man_echo'] = 'ispisuje red teksta';
$string['man_env'] = 'pokreće komandu u izmenjenom okruženju';
$string['man_exit'] = 'izlazi iz shell-a ili skripte';
$string['man_export'] = 'čini promenljive vidljivim komandama';
$string['man_find'] = 'traži fajlove u stablu direktorijuma';
$string['man_getfacl'] = 'prikazuje liste kontrole pristupa (ACL) fajlova';
$string['man_git'] = 'sistem za kontrolu verzija';
$string['man_grep'] = 'ispisuje redove koji odgovaraju obrascu';
$string['man_groupadd'] = 'pravi novu grupu';
$string['man_groupdel'] = 'briše grupu';
$string['man_groups'] = 'ispisuje grupe korisnika';
$string['man_head'] = 'ispisuje prve redove fajlova';
$string['man_help'] = 'prikazuje pomoć za ugrađene komande';
$string['man_history'] = 'prikazuje istoriju komandi';
$string['man_hostname'] = 'ispisuje ime računara';
$string['man_id'] = 'ispisuje identifikatore korisnika i grupa';
$string['man_kill'] = 'šalje signal procesu';
$string['man_ln'] = 'pravi veze između fajlova';
$string['man_ls'] = 'prikazuje sadržaj direktorijuma';
$string['man_man'] = 'prikazuje uputstvo za komandu';
$string['man_mkdir'] = 'pravi direktorijume';
$string['man_mv'] = 'premešta ili preimenuje fajlove';
$string['man_name'] = 'NAZIV';
$string['man_nano'] = 'jednostavan editor teksta';
$string['man_nl'] = 'numeriše redove fajlova';
$string['man_passwd'] = 'menja lozinku korisnika';
$string['man_printenv'] = 'ispisuje promenljive okruženja';
$string['man_printf'] = 'formatira i ispisuje podatke';
$string['man_ps'] = 'prikazuje pokrenute procese';
$string['man_pwd'] = 'ispisuje trenutni direktorijum';
$string['man_read'] = 'čita red u promenljive';
$string['man_readlink'] = 'ispisuje cilj simboličke veze';
$string['man_realpath'] = 'ispisuje razrešenu apsolutnu putanju';
$string['man_rev'] = 'obrće znakove svakog reda';
$string['man_rm'] = 'briše fajlove ili direktorijume';
$string['man_rmdir'] = 'briše prazne direktorijume';
$string['man_sed'] = 'editor toka za filtriranje i menjanje teksta';
$string['man_seq'] = 'ispisuje niz brojeva';
$string['man_set'] = 'podešava opcije shell-a i parametre';
$string['man_setfacl'] = 'podešava liste kontrole pristupa (ACL) fajlova';
$string['man_sleep'] = 'čeka zadati broj sekundi';
$string['man_sort'] = 'sortira redove teksta';
$string['man_source'] = 'izvršava komande iz fajla u ovom shell-u';
$string['man_stat'] = 'prikazuje podatke o fajlovima';
$string['man_sudo'] = 'pokreće komandu kao drugi korisnik';
$string['man_synopsis'] = 'UPOTREBA';
$string['man_tail'] = 'ispisuje poslednje redove fajlova';
$string['man_tar'] = 'pakuje i raspakuje arhive';
$string['man_tee'] = 'kopira ulaz u fajlove i na izlaz';
$string['man_test'] = 'proverava vrstu fajlova i poredi vrednosti';
$string['man_touch'] = 'menja vreme fajlova ili pravi prazne fajlove';
$string['man_tr'] = 'zamenjuje ili briše znakove';
$string['man_tree'] = 'prikazuje direktorijume kao stablo';
$string['man_type'] = 'prikazuje kako bi se ime izvršilo';
$string['man_uname'] = 'ispisuje podatke o sistemu';
$string['man_uniq'] = 'prijavljuje ili izostavlja ponovljene redove';
$string['man_unset'] = 'uklanja promenljive ili funkcije';
$string['man_useradd'] = 'pravi novog korisnika';
$string['man_userdel'] = 'briše korisnika';
$string['man_usermod'] = 'menja korisnički nalog';
$string['man_wc'] = 'broji redove, reči i bajtove';
$string['man_which'] = 'prikazuje punu putanju komandi';
$string['man_whoami'] = 'ispisuje ime trenutnog korisnika';
$string['msg_depth'] = 'komande su ugnežđene dublje od {$a} nivoa (beskonačna rekurzija?).';
$string['msg_editor_terminal'] = 'editor radi samo u prozoru terminala.';
$string['msg_editor_usage'] = 'navedi ime fajla koji uređuješ, na primer "nano notes.txt".';
$string['msg_git_editor'] = 'ShellLab još nema editor za poruke commit-a: koristi git commit -m "poruka".';
$string['msg_history_clear'] = 'istorija ove vežbe ne može da se obriše.';
$string['msg_nested_shell'] = 'interaktivni shell unutar terminala nije podržan; koristi "bash -c" ili skriptu.';
$string['msg_output'] = 'izlaz je veći od 1 MB, komanda je zaustavljena.';
$string['msg_quota'] = 'virtuelni disk je pun (previše fajlova ili podataka).';
$string['msg_steps'] = 'komanda je zaustavljena posle {$a} koraka (beskonačna petlja?).';
$string['msg_sudo_shell'] = 'root shell nije podržan; stavi sudo ispred svake komande.';
$string['output'] = 'Izlaz terminala';
$string['pluginname'] = 'ShellLab';
$string['preset_acl-project_task'] = 'U /srv/project dodeli korisniku "ana" prava rwx na /srv/project i rw- na /srv/project/spec.txt, a korisniku "bob" prava r-x na /srv/project i r-- na /srv/project/spec.txt. Postavi podrazumevani (default) ACL na /srv/project koji korisniku "ana" daje rwx, pa napravi fajl /srv/project/plan.txt da ga nasledi.';
$string['preset_acl-project_title'] = 'Dozvole projekta uz ACL';
$string['preset_append-log_task'] = 'Dodaj red "backup done" na kraj fajla "log.txt", a da ne obrišeš redove koji su već u njemu.';
$string['preset_append-log_title'] = 'Dopisivanje u log';
$string['preset_archive_task'] = 'Spakuj direktorijum "project" u kompresovanu arhivu "project.tar.gz".';
$string['preset_archive_title'] = 'Pakovanje arhive';
$string['preset_awk-total_task'] = 'Druga kolona fajla "sales.txt" je broj prodatih komada. Upiši zbir te kolone u "total.txt".';
$string['preset_awk-total_title'] = 'Zbir kolone';
$string['preset_backup-copy_task'] = 'Kopiraj ceo direktorijum "site" sa svim poddirektorijumima u "site.bak". Original mora da ostane gde je.';
$string['preset_backup-copy_title'] = 'Rezervna kopija';
$string['preset_cleanup_task'] = 'Obriši sve fajlove koji se završavaju na .tmp u direktorijumu "work" i svim njegovim poddirektorijumima. Ostale fajlove zadrži.';
$string['preset_cleanup_title'] = 'Čišćenje';
$string['preset_count-lines_task'] = 'Prebroj redove fajla "names.txt" i upiši samo broj u "count.txt".';
$string['preset_count-lines_title'] = 'Prebroj redove';
$string['preset_cut-column_task'] = 'Upiši adrese elektronske pošte, treću kolonu fajla "people.csv" bez reda sa zaglavljem, u "emails.txt".';
$string['preset_cut-column_title'] = 'Jedna kolona';
$string['preset_find-logs_task'] = 'Pronađi sve fajlove koji se završavaju na .log ispod "srv", u svim poddirektorijumima, i upiši spisak u "logs.txt".';
$string['preset_find-logs_title'] = 'Pronađi logove';
$string['preset_first-steps_task'] = 'U svom početnom direktorijumu napravi direktorijum "projects" i u njemu prazan fajl "notes.txt".';
$string['preset_first-steps_title'] = 'Prvi koraci';
$string['preset_git-branch_task'] = 'Napravi granu "feature" i pređi na nju, napravi fajl "feature.txt", sačuvaj ga commit-om na "feature" i vrati se na "main".';
$string['preset_git-branch_title'] = 'Rad sa granama';
$string['preset_git-first-repo_task'] = 'Inicijalizuj Git repozitorijum u "~/project", napravi "README.md", dodaj ga i napravi prvi commit, pa ga označi tagom "v1.0".';
$string['preset_git-first-repo_title'] = 'Prvi repozitorijum';
$string['preset_git-ignore_task'] = 'Napravi ".gitignore" tako da Git ignoriše folder "build/", sve ".log" fajlove i ".env", pa ga sačuvaj commit-om. Ne briši ignorisane fajlove.';
$string['preset_git-ignore_title'] = 'Ignorisanje fajlova uz .gitignore';
$string['preset_git-merge-conflict_task'] = 'Spoji "feature" u "main", reši konflikt u fajlu "config.txt" tako da sadrži "port=9090" i potvrdi spajanje commit-om.';
$string['preset_git-merge-conflict_title'] = 'Konflikt pri spajanju';
$string['preset_git-merge-ff_task'] = 'Spoji granu "hotfix" u "main" (fast-forward) i ostavi radni direktorijum čistim.';
$string['preset_git-merge-ff_title'] = 'Fast-forward spajanje';
$string['preset_git-rebase_task'] = 'Prebaci trenutnu granu "feature" na vrh grane "main" komandom "git rebase" da istorija bude linearna.';
$string['preset_git-rebase_title'] = 'Linearna istorija uz rebase';
$string['preset_git-semver_task'] = 'Označi trenutni commit anotiranim tagom "v1.0.0-rc.1". Zatim promeni "app.txt" u "stable", napravi commit i označi ga anotiranim tagom "v1.0.0". Proveri rezultat komandom "git describe".';
$string['preset_git-semver_title'] = 'Semantičko verzionisanje uz tagove';
$string['preset_git-stash_task'] = 'Skloni nesačuvanu izmenu u "app.txt" komandom "git stash", napravi commit sa fajlom "hotfix.txt", pa vrati sklonjenu izmenu.';
$string['preset_git-stash_title'] = 'Čuvanje rada uz stash';
$string['preset_git-team_task'] = 'Preuzmi izmene kolege sa "origin", dodaj novi fajl "mine.txt" u commit na "main" i pošalji "main" na "origin".';
$string['preset_git-team_title'] = 'Timski rad sa udaljenim repozitorijumom';
$string['preset_git-undo_task'] = 'Bezbedno poništi poslednji pokvareni commit komandom "git revert --no-edit HEAD" tako da "app.txt" ponovo sadrži "ok".';
$string['preset_git-undo_title'] = 'Poništavanje uz revert';
$string['preset_git-untrack_task'] = 'Tajni fajl ".env" je greškom ušao u commit. Ukloni ga iz indeksa komandom "git rm --cached" (neka ostane na disku), dodaj ga u ".gitignore" i napravi commit.';
$string['preset_git-untrack_title'] = 'Prestanak praćenja fajla';
$string['preset_grep-errors_task'] = 'Upiši svaki red fajla "app.log" koji sadrži "ERROR" u novi fajl "errors.txt".';
$string['preset_grep-errors_title'] = 'Pronađi greške';
$string['preset_make-executable_task'] = 'Podesi dozvole fajla "deploy.sh" tako da samo ti možeš da ga čitaš, menjaš i pokrećeš (rwx------).';
$string['preset_make-executable_title'] = 'Privatna skripta';
$string['preset_navigate_task'] = 'Pređi u direktorijum /var/log i pogledaj šta se u njemu nalazi.';
$string['preset_navigate_title'] = 'Kretanje kroz direktorijume';
$string['preset_organize_task'] = 'Premesti slike (.jpg i .png) iz "inbox" u novi direktorijum "images", a tekstualne fajlove (.txt) u novi direktorijum "texts".';
$string['preset_organize_title'] = 'Sređivanje direktorijuma';
$string['preset_script-backup_task'] = 'Napiši skriptu "backup.sh" koja petljom "for" kopira svaki .txt fajl iz "docs" u direktorijum "backup", i pokreni je.';
$string['preset_script-backup_title'] = 'Skripta sa petljom';
$string['preset_script-greet_task'] = 'Napiši skriptu "greet.sh" koja pozdravlja ime dato kao prvi argument ($1), daj joj dozvole rwxr-xr-x i pokreni je.';
$string['preset_script-greet_title'] = 'Prva skripta';
$string['preset_sed-config_task'] = 'Pomoću komande "sed" promeni svako "debug=true" u fajlu "app.ini" u "debug=false", u samom fajlu.';
$string['preset_sed-config_title'] = 'Promena podešavanja';
$string['preset_shared-folder_task'] = 'Podesi dozvole direktorijuma "shared" na rwxr-x---, a oba fajla u njemu na rw-r-----.';
$string['preset_shared-folder_title'] = 'Deljeni direktorijum';
$string['preset_sort-unique_task'] = 'Upiši imena iz "visitors.txt" u "unique.txt", sortirana po abecedi i svako ime samo jednom.';
$string['preset_sort-unique_title'] = 'Sortirano, svako jednom';
$string['preset_symlink_task'] = 'U početnom direktorijumu napravi simboličku vezu "current" koja pokazuje na relativnu putanju "releases/v2".';
$string['preset_symlink_title'] = 'Simbolička veza';
$string['preset_top-visitor_task'] = 'Prva kolona fajla "access.log" je IP adresa. Pronađi adresu sa najviše zahteva i upiši je u "top.txt" (broj ispred nje sme da ostane).';
$string['preset_top-visitor_title'] = 'Najčešći posetilac';
$string['preset_users-groups_task'] = 'Napravi grupu "devs" i korisnika "ana" sa početnim direktorijumom, pa dodaj "ana" u grupu "devs". Potreban je sudo.';
$string['preset_users-groups_title'] = 'Korisnici i grupe';
$string['preset_write-file_task'] = 'Napravi fajl "hello.txt" sa jednim redom "Hello, Linux!".';
$string['preset_write-file_title'] = 'Pisanje u fajl';
$string['privacy:metadata'] = 'Filter ShellLab ne čuva lične podatke.';
$string['reset'] = 'Iz početka';
$string['term_search'] = 'pretraga unazad';
$string['term_search_failed'] = 'neuspešna pretraga unazad';
$string['terminal'] = 'Terminal';
$string['toolbar'] = 'ShellLab alati';
$string['tree_denied'] = 'pristup odbijen';
$string['tree_more'] = 'ostali fajlovi nisu prikazani';
