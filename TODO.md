# ShellLab TODO: predlozi i izmene

Ovde idu svi predlozi i planirane izmene za ShellLab (`filter_shelllab`, `tiny_shelllab`, `qtype_shelllab`). Urađena
stavka se briše odavde i upisuje u CHANGELOG. Kod, README i CHANGELOG na engleskom; novi stringovi (zadaci i provere
preseta, poruke) idu u `en`, `sr_lt` i `sr_cr`.

Izvor (2026-12-04): nastavni plan i program za profil elektrotehničar informacionih tehnologija (`tit_sp_12_2024.pdf`):
**Razvoj softverskih projekata, III i IV razred** (III: 68 V + 30 blok; IV: 62 V + 30 blok), **Računarski sistemi, II
razred** (70 V) i komandna linija iz **Zaštite informacionih sistema, IV razred** (plan na početku proverava rad iz
komandne linije Linux-a i koristi Kali).

Stanje: `filter_shelllab` 0.3.0 (oko 85 Linux komandi, ceo Git tok, 30 preseta, 271 diferencijalni test prema pravom
bash-u i git-u), `tiny_shelllab` 0.3.0, `qtype_shelllab` 0.3.0, sva tri čista.

Pravilo ostaje: svaka nova komanda dobija diferencijalne testove prema pravom alatu (`tests/differential/`,
`devtools/shelllab-diff.mjs`) gde pravi alat postoji u WSL-u; simulirani alati (Docker, GitHub) dobijaju dokumentovanu
semantiku i jedinične testove. Stavke označene **[dizajn]** traže odobrenje maintainera pre koda.

---

## 1. Razvoj softverskih projekata

| Tema | Pokrivenost | Šta ima | Šta fali |
|---|---|---|---|
| III: Kontrola verzija i saradnja (22 V) | ~70 % | `init`, `clone`, `add`, `commit`, `status`, `remote`, `push`, `pull`, `branch`, `merge`, konflikti, `tag`, `log --graph`, živi graf | **`.gitignore`**, **`git rm --cached`** („brisanje keša“ iz plana), semantičko verzionisanje kao vežba, **GitHub sloj**: issues, pull request, review, **Actions sa YAML-om** |
| III: Upravljanje projektom (16 V) + blok | ~10 % | – | kanban tabla povezana sa repo-om (issue ↔ commit „closes #3“), uloge u timu |
| IV: Simulacija produkcionog okruženja (10 V) | 0 % | – | **Docker**: slike, kontejneri, slojevi, `Dockerfile`, **Docker Compose** sa YAML-om (plan: express + nginx kao reverzni proksi) |
| IV: Mikroservisi, veb aplikacija | 0 % | – | isti Compose sa više servisa i mrežom (iz D2) |

### S1: `.gitignore`, keš i sitnice u Git-u (`0.4.0`, S)

- **`.gitignore`** (i `.git/info/exclude`, globalni `core.excludesFile`): obrasci sa `*`, `**`, `!`, `/` na početku i
  kraju; poštuju ga `status`, `add`, `add -A`, `clean`. **`git check-ignore -v`**.
- **`git rm --cached`** i `git rm -r --cached .` (praćeni fajl koji treba ignorisati), `git clean -n/-f/-d`.
- **`git log --oneline --decorate`, `git describe`**, `git tag -a` sa porukom (postoji `tag`; proveriti anotirane) za
  vežbu semantičkog verzionisanja (`v1.0.0-alpha`, `-beta`, `-rc.1`, `v1.0.0`).
- **Preseti**: `git-ignore` (build fajlovi i `.env` ne smeju u commit), `git-untrack` (fajl već u repo-u, ukloniti iz
  keša), `git-semver` (tagovi po pravilima semver-a).
- Diferencijalni testovi za sve (pravi git 2.43 u WSL-u).

### S2: GitHub sloj: issues, PR, Actions (`0.5.0`, L) **[dizajn]**

Plan: „kreira nerešene probleme, radne tokove i akcije“, „kreira jednostavan YAML skript za radne tokove“, rad u timu
preko GitHub-a. Pravi GitHub iz Moodle-a ne može (nalozi učenika, privatnost), pa simulacija nad udaljenim (bare)
repo-om koji ShellLab već ima.

- **Panel „Remote“** pored terminala: lista grana, commit-a i **issue-a** udaljenog repo-a; komanda `gh` (podskup):
  `gh issue create/list/close`, `gh pr create/list/view/merge`, `gh pr review --approve`, `gh run list/view`.
- **Pull request**: grana → `main`, diff, komentar, merge (fast-forward, merge commit, squash); zaštićena grana (ne može
  direktan `push` na `main`), kako rade i naši repo-i.
- **Issue i commit**: „Fixes #3“ u poruci zatvara issue pri merge-u.
- **Actions**: `.github/workflows/*.yml` se parsira (YAML podskup: mape, liste, skalari, višelinijski `|`); podržani
  `on: push / pull_request` sa `branches`, `jobs.<id>.steps[]` sa `run:` (izvršava se u ShellLab shell-u nad kopijom
  repo-a) i `name:`; `uses: actions/checkout@v4` je no-op. Rezultat: zeleni ili crveni run, log po koraku. Jedinični
  test je npr. `bash test.sh` u koraku. Ishod plana: „automatizovanje poslova korišćenjem radnih tokova i akcija“.
- **YAML provera** u editoru (nano): greška uvlačenja sa brojem reda.
- **Timski rad**: više „korisnika“ u istoj vežbi (učenik se prebacuje `su ana`, `su marko`, svaki ima svoj klon),
  za konflikte i PR review bez drugih učenika. Prava timska vežba (više učenika na istom remote-u) traži server **[dizajn]**.
- **qtype**: provere `gh_issue` (postoji, zatvoren), `gh_pr` (spojen, ciljna grana), `gh_run` (poslednji run zelen),
  `file_yaml` (ključ postoji, vrednost).
- **Preseti**: `gh-issue-fix` (issue → grana → commit „Fixes #1“ → PR → merge), `gh-actions-test` (napiši workflow koji
  pokreće test na svaki push), `gh-protected-main`, `team-conflict` (dva korisnika, konflikt, rešavanje kroz PR).

### S3: Docker simulacija (`0.6.0`, L) **[dizajn]**

Plan IV razreda: slike i kontejneri, Docker Hub, slojevi, manifest, `docker` komande, `Dockerfile`, Compose (express +
hello world na Node.js + nginx kao reverzni proksi). Pravi Docker u pregledaču ne može; simulacija koja verno prikazuje
**model** (slike, slojevi, kontejneri, mreže, portovi, volumeni), a ne pokreće pravi program.

- **Registar** sa ugrađenim slikama (`node:20-alpine`, `nginx:alpine`, `mysql:8`, `python:3.12-slim`, `alpine`),
  svaka sa manifestom, slojevima (veličine, komande), podrazumevanim `CMD`, izloženim portovima.
- **Komande**: `docker pull/images/rmi/inspect/history`, `docker run` (`-d`, `-p`, `-e`, `-v`, `--name`, `--network`),
  `ps`, `stop`, `start`, `rm`, `logs`, `exec` (otvara ShellLab shell u fajl sistemu kontejnera), `build -t` iz
  `Dockerfile` (`FROM`, `RUN`, `COPY`, `WORKDIR`, `ENV`, `EXPOSE`, `CMD`, `ENTRYPOINT`; svaki korak novi sloj, keš
  slojeva), `network ls/create`, `volume ls/create`.
- **Ponašanje servisa**: poznate slike imaju simulirano ponašanje: `nginx` služi fajlove iz `/usr/share/nginx/html` i
  radi `proxy_pass` iz konfiguracije; `node` pokreće mali podskup (`http.createServer` / express `app.get`) **ili**
  vraća unapred definisan odgovor iz `CMD`; `curl localhost:8080` iz ShellLab-a vraća odgovor kroz mapirani port.
  **[dizajn]**: koliko JS-a izvršavati (bezbedan sandbox postoji u WebLab-u; moguće deliti).
- **Compose**: `compose.yaml` (`services`, `image`, `build`, `ports`, `environment`, `depends_on`, `volumes`,
  `networks`), `docker compose up -d/ps/logs/down`; DNS imena servisa u istoj mreži (`curl http://api:3000`).
- **qtype**: provere `docker_container` (radi, port mapiran), `docker_image` (postoji, broj slojeva, `EXPOSE`),
  `http_get` (odgovor na `localhost:port` sadrži tekst), `file_yaml`.
- **Preseti**: `docker-first-run`, `docker-layers` (isti `Dockerfile` sa lošim i dobrim redosledom, keš),
  `docker-node-app`, `compose-express-nginx` (zadatak iz plana), `compose-db` (aplikacija + MySQL sa volumenom).

---

## 2. Računarski sistemi (II razred, 70 V)

| Tema (V) | Pokrivenost | Šta ima | Šta fali |
|---|---|---|---|
| Arhitektura i organizacija računara (10) | ~10 % | `printf` za konverziju | **`bc`** (`obase`, `ibase`), vežbe brojnih sistema; Fon Nojmanov model i prekidi (vizuelizacija, vidi S6) |
| Komponente i sklapanje računara (24) | 0 % | – | fizički hardver; od softvera: **`lscpu`, `lsblk`, `lspci`, `lsusb`, `free`, `dmidecode`** nad simuliranom mašinom, dijagnostika kvara iz `dmesg` |
| Struktura i funkcije OS-a (10) | ~40 % | fajl sistem, dozvole, metapodaci (`stat`), `ps`, `kill` | **stanja procesa i raspoređivanje** (FCFS, RR, SJF, prioriteti), **upravljanje memorijom** (straničenje, zamena stranica), `top`, `jobs`, `&`, `nice`, drajveri (`lsmod`, `modprobe`, `dmesg`) |
| Instaliranje i konfigurisanje OS-a (26) | ~35 % | korisnici i grupe (`useradd`, `usermod`, `groupadd`, `passwd`), dozvole, `tar`, kvote (interno) | **diskovi i particije** (`lsblk`, `fdisk`, `mkfs`, `mount`, `df`, `/etc/fstab`), **kvote kao komande** (`quota`, `setquota`), **ACL** (`getfacl`, `setfacl`), **servisi** (`systemctl`), dnevnici (`journalctl`), **paketi** (`apt`, `dpkg`), **rezervne kopije** (`rsync`, `tar` inkrementalno, `cron`), mreža na računaru (`ip`, `ping`); **Windows** (NTFS dozvole, Task Manager, `cmd`) |

### S4: Sistemska administracija na Linux-u (`0.4.0`–`0.5.0`, M)

- **Diskovi**: simulirani blok uređaji (`/dev/sda` sa particijama, `/dev/sdb` prazan), `lsblk`, `fdisk -l` i
  interaktivni `fdisk` (n, d, p, w), `mkfs.ext4`, `mkfs.vfat`, `mount`/`umount`, `df -h`, `/etc/fstab`, `blkid`.
  Diferencijalni testovi samo za izlaz koji ne zavisi od pravog hardvera.
- **Kvote**: `quota`, `setquota`, `repquota` nad postojećim kvotama virtuelnog FS-a. Plan: „konfiguriše kvote diska
  za korisnički nalog“.
- **ACL**: `getfacl`, `setfacl -m u:ana:rw`, maska, podrazumevani ACL direktorijuma; provera pristupa ih poštuje.
  Paralela sa NTFS dozvolama.
- **Deljeni direktorijum**: grupa + `chmod g+s` + sticky bit (postoji `shared-folder`; dopuniti ACL varijantom).
- **Servisi i dnevnici**: `systemctl status/start/stop/enable/disable` nad simuliranim jedinicama (`ssh`, `nginx`,
  `cron`), `journalctl -u`, `/var/log/syslog`.
- **Paketi**: `apt update/install/remove/list --installed`, `dpkg -l` nad lokalnim katalogom (instalacija dodaje
  komandu i fajlove, npr. `apt install tree` aktivira `tree`).
- **Rezervne kopije i oporavak** (`rsync` i preset `backup-restore` su urađeni):
  `tar` sa `--listed-incremental`, `crontab -e` (simulirani sat pokreće
  posao), vraćanje obrisanog fajla iz kopije.
- **`bc`** za brojne sisteme, **`free`, `uptime`, `who`, `w`, `last`** (deo postoji), **`ip addr`, `ping`** (lokalni
  odgovori, bez mreže).
- **Preseti „Računarski sistemi II“**: `number-systems` (`bc`, `printf`), `disk-partition`, `mount-fstab`,
  `user-quota`, `acl-project`, `least-privilege`, `service-manage`, `package-install`.

### S5: Procesi, raspoređivanje i memorija (`0.6.0`, M) **[dizajn]**

ShellLab je terminal; ovo su vizuelni simulatori OS koncepata. Pitanje za maintainera: deo ShellLab-a (panel pored
terminala) ili poseban modul / plugin.

- **Procesi**: `&`, `jobs`, `fg`, `bg`, `Ctrl+Z`, `top` (živa lista), `nice`/`renice`, `kill -STOP/-CONT`; dijagram
  stanja procesa (novi, spreman, izvršava se, blokiran, završen) koji se osvetljava dok komande menjaju stanje.
- **Raspoređivanje**: unos poslova (dolazak, trajanje, prioritet), algoritmi FCFS, SJF, SRTF, RR (kvant), prioriteti;
  Gantov dijagram, prosečno vreme čekanja i odziva; qtype provera izračunatih vremena.
- **Memorija**: straničenje (tabela stranica, prevođenje adrese), zamena stranica FIFO, LRU, OPT sa nizom referenci,
  broj promašaja; segmentacija kao dijagram.

### S6: Arhitektura računara (`0.7.0`, S/M) **[dizajn]**

- Fon Nojmanov model kao animacija prenosa podatka (ulaz → memorija → CPU → izlaz) i **mehanizam prekida** korak po
  korak (plan: „vizuelno predstavi … korake mehanizma prekida“). Moguće je i van ShellLab-a (npr. Algorithm ili
  poseban modul); pitati maintainera.

### S7: Windows komandna linija (`0.8.0`, L) **[dizajn]**

Plan Računarskih sistema radi na Windows-u (NTFS dozvole, Task Manager, `msconfig`, Command Prompt), a Zaštita IS na
Windows VM-ovima. Predlog: režim `mode: "windows"` sa `cmd` podskupom (`dir`, `cd`, `copy`, `move`, `del`, `mkdir`,
`type`, `attrib`, `icacls`, `net user`, `net localgroup`, `whoami /priv`, `tasklist`, `taskkill`, `ipconfig`,
`systeminfo`) nad istim VFS-om sa NTFS dozvolama. Veliki posao; samo ako škole to traže.

---

## 3. Komandna linija za Zaštitu IS (IV razred)

Plan na početku proverava rad iz Linux komandne linije i koristi Kali. ShellLab može da pokrije bezbedni deo:

- **GnuPG i OpenSSL podskup**: `gpg --gen-key/--export/--import/--sign/--verify/--encrypt/--decrypt`, `openssl
  genrsa/req/x509/s_client` (s_client nad simuliranim serverom), `openssl enc -aes-256-cbc`; sve nad VFS-om, kripto
  preko WebCrypto. Povezano sa `moodle-filter_cyberlab/TODO.md` C4 (pregled sertifikata).
- **Najmanje privilegije**: preseti sa `sudo` pravilima (`/etc/sudoers`), SUID fajlom i upisivim cron skriptom
  (otkrij i popravi eskalaciju privilegija).
- Mrežni alati (`nmap`, `tcpdump`, `arpspoof`) idu u NetLab, ne ovde.

### S8: Bezbednosne komande (`0.5.0`, M)

Heševi (`md5sum`, `sha1sum`, `sha256sum`), `base64`, `xxd`, `od` i preseti `hash-verify`, `base64-codec` su urađeni.
Ostaje: gore navedene komande, diferencijalni testovi prema pravim `coreutils`, `gpg` i `openssl` gde je izlaz
determinističan (`enc` sa fiksnim IV i ključem), preseti `gpg-sign-pair`, `openssl-self-signed`,
`sudo-least-privilege`, `privesc-find-fix`.

---

## 4. Redosled

| Verzija | Faze | Zašto |
|---|---|---|
| `0.4.0` | S1, deo S4 (`bc`, kvote, ACL) | mali posao, direktne rupe iz plana |
| `0.5.0` | S2, S8, ostatak S4 | GitHub i Actions su ishodi RSP III; bezbednosne komande za ZIS |
| `0.6.0` | S3, S5 | Docker za RSP IV; procesi i memorija za RS II |
| kasnije | S6, S7 | posle odluke maintainera |

## 5. Pre početka

1. Issue „ShellLab i planovi RSP / Računarski sistemi / ZIS“ sa §1–§4; dizajn-komentari za S2 (simulirani GitHub i
   timska vežba), S3 (Docker model, izvršavanje Node koda), S5–S7 (opseg plugin-a).
2. YAML parser je zajednički za S2 i S3: jedan modul (`engine/yaml.js`) sa testovima prema pravom parseru (npr. `yq`
   u WSL-u) za podržani podskup.
