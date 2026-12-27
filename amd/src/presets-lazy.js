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
 * Ready Linux exercises: a scenario with "preset": "<id>" loads the files and checks; the title and the task are the
 * lang strings preset_<id>_title and preset_<id>_task.
 *
 * @module     filter_shelllab/presets-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

const H = '/home/student';

const LOG = '2026-01-10 08:00:01 INFO  service started\n2026-01-10 08:05:12 ERROR disk /dev/sdb not found\n' +
    '2026-01-10 08:07:40 INFO  user ana logged in\n2026-01-10 09:12:03 ERROR timeout while reading config\n' +
    '2026-01-10 09:30:55 WARN  memory usage 85%\n2026-01-10 10:01:17 ERROR connection refused by db\n' +
    '2026-01-10 10:02:00 INFO  retry ok\n';

const ACCESS = ['10.0.0.5 GET /index.html 200', '10.0.0.7 GET /about.html 200', '10.0.0.5 GET /missing 404',
    '192.168.1.20 POST /login 302', '10.0.0.5 GET /index.html 200', '10.0.0.7 GET /index.html 200',
    '10.0.0.9 GET /api/items 500', '10.0.0.5 GET /contact.html 200'].join('\n') + '\n';

/** The exercises, in the order of a course. */
export const PRESETS = {
    'first-steps': {
        files: {},
        assertions: [
            {type: 'dir_exists', path: `${H}/projects`},
            {type: 'file_exists', path: `${H}/projects/notes.txt`},
        ],
    },
    'navigate': {
        files: {'/var/log/syslog': 'boot ok\n', '/var/log/auth.log': 'login ok\n'},
        assertions: [
            {type: 'cwd_equals', expected: '/var/log'},
            {type: 'command_used', command: 'cd'},
        ],
    },
    'organize': {
        files: {
            [`${H}/inbox/beach.jpg`]: 'JPG', [`${H}/inbox/logo.png`]: 'PNG', [`${H}/inbox/todo.txt`]: 'milk\n',
            [`${H}/inbox/readme.txt`]: 'hello\n',
        },
        assertions: [
            {type: 'file_exists', path: `${H}/images/beach.jpg`},
            {type: 'file_exists', path: `${H}/images/logo.png`},
            {type: 'file_exists', path: `${H}/texts/todo.txt`},
            {type: 'file_exists', path: `${H}/texts/readme.txt`},
            {type: 'file_not_exists', path: `${H}/inbox/todo.txt`},
        ],
    },
    'backup-copy': {
        files: {
            [`${H}/site/index.html`]: '<h1>Home</h1>\n', [`${H}/site/css/style.css`]: 'body { color: #333; }\n',
            [`${H}/site/img/logo.svg`]: '<svg></svg>\n',
        },
        assertions: [
            {type: 'file_exists', path: `${H}/site.bak/index.html`},
            {type: 'file_exists', path: `${H}/site.bak/css/style.css`},
            {type: 'file_exists', path: `${H}/site.bak/img/logo.svg`},
            {type: 'file_exists', path: `${H}/site/index.html`},
        ],
    },
    'cleanup': {
        files: {
            [`${H}/work/report.txt`]: 'final\n', [`${H}/work/cache.tmp`]: 'x', [`${H}/work/a/old.tmp`]: 'x',
            [`${H}/work/a/data.csv`]: '1,2\n', [`${H}/work/a/b/deep.tmp`]: 'x',
        },
        assertions: [
            {type: 'file_not_exists', path: `${H}/work/cache.tmp`},
            {type: 'file_not_exists', path: `${H}/work/a/old.tmp`},
            {type: 'file_not_exists', path: `${H}/work/a/b/deep.tmp`},
            {type: 'file_exists', path: `${H}/work/report.txt`},
            {type: 'file_exists', path: `${H}/work/a/data.csv`},
        ],
    },
    'make-executable': {
        files: {[`${H}/deploy.sh`]: '#!/bin/bash\necho "Deploying..."\n'},
        assertions: [
            {type: 'file_mode', path: `${H}/deploy.sh`, expected: '0700'},
        ],
    },
    'shared-folder': {
        files: {[`${H}/shared/report.txt`]: 'Q1 numbers\n', [`${H}/shared/plan.txt`]: 'next steps\n'},
        assertions: [
            {type: 'file_mode', path: `${H}/shared`, expected: '0750'},
            {type: 'file_mode', path: `${H}/shared/report.txt`, expected: '0640'},
            {type: 'file_mode', path: `${H}/shared/plan.txt`, expected: '0640'},
        ],
    },
    'shared-folder-acl': {
        cwd: '/srv/shared',
        files: {
            '/home/ana': {type: 'dir', owner: 'ana', mode: '0750'},
            '/home/intern': {type: 'dir', owner: 'intern', mode: '0750'},
            '/srv/shared': {type: 'dir', mode: '0750'},
            '/srv/shared/report.txt': {content: 'Quarterly report\n', mode: '0640'},
        },
        assertions: [
            {type: 'file_mode', path: '/srv/shared', expected: '3770'},
            {type: 'file_acl', path: '/srv/shared', expected: 'user:ana:rwx'},
            {type: 'file_acl', path: '/srv/shared', expected: 'user:intern:r-x'},
            {type: 'file_acl', path: '/srv/shared', expected: 'default:user:ana:rwx'},
            {type: 'file_acl', path: '/srv/shared', expected: 'default:user:intern:r-x'},
            {type: 'file_acl', path: '/srv/shared/report.txt', expected: 'user:ana:rw-'},
            {type: 'file_acl', path: '/srv/shared/report.txt', expected: 'user:intern:r--'},
            {type: 'file_acl', path: '/srv/shared/minutes.txt', expected: 'user:ana:rwx'},
            {type: 'file_acl', path: '/srv/shared/minutes.txt', expected: 'user:intern:r-x'},
        ],
    },
    'symlink': {
        files: {[`${H}/releases/v1/app.txt`]: 'version 1\n', [`${H}/releases/v2/app.txt`]: 'version 2\n'},
        assertions: [
            {type: 'symlink_target', path: `${H}/current`, expected: 'releases/v2'},
        ],
    },
    'write-file': {
        files: {},
        assertions: [
            {type: 'file_content_equals', path: `${H}/hello.txt`, expected: 'Hello, Linux!\n'},
        ],
    },
    'append-log': {
        files: {[`${H}/log.txt`]: 'backup started\ncopying files\n'},
        assertions: [
            {type: 'file_content_equals', path: `${H}/log.txt`, expected: 'backup started\ncopying files\nbackup done\n'},
        ],
    },
    'grep-errors': {
        files: {[`${H}/app.log`]: LOG},
        assertions: [
            {type: 'file_content_equals', path: `${H}/errors.txt`, expected: LOG.split('\n').filter((l) => l.includes('ERROR'))
                .join('\n') + '\n'},
        ],
    },
    'count-lines': {
        files: {[`${H}/names.txt`]: 'ana\nbojan\nceca\ndejan\nema\nfilip\ngoran\n'},
        assertions: [
            {type: 'file_content_regex', path: `${H}/count.txt`, pattern: '^\\s*7\\s*$'},
        ],
    },
    'sort-unique': {
        files: {[`${H}/visitors.txt`]: 'mila\nana\nzoran\nana\nbojan\nmila\nana\n'},
        assertions: [
            {type: 'file_content_equals', path: `${H}/unique.txt`, expected: 'ana\nbojan\nmila\nzoran\n'},
        ],
    },
    'top-visitor': {
        files: {[`${H}/access.log`]: ACCESS},
        assertions: [
            {type: 'file_content_regex', path: `${H}/top.txt`, pattern: '^\\s*(4\\s+)?10\\.0\\.0\\.5\\s*$'},
        ],
    },
    'cut-column': {
        files: {[`${H}/people.csv`]: 'name,city,email\nana,Beograd,ana@example.com\nbojan,Nis,bojan@example.com\n' +
            'ceca,Novi Sad,ceca@example.com\n'},
        assertions: [
            {type: 'file_content_equals', path: `${H}/emails.txt`, expected: 'ana@example.com\nbojan@example.com\n' +
                'ceca@example.com\n'},
        ],
    },
    'sed-config': {
        files: {[`${H}/app.ini`]: '[server]\nport=8080\ndebug=true\n[db]\nhost=localhost\ndebug=true\n'},
        assertions: [
            {type: 'file_content_equals', path: `${H}/app.ini`, expected: '[server]\nport=8080\ndebug=false\n[db]\n' +
                'host=localhost\ndebug=false\n'},
            {type: 'command_used', command: 'sed'},
        ],
    },
    'awk-total': {
        files: {[`${H}/sales.txt`]: 'pencil 12 0.5\nnotebook 5 2.5\neraser 8 0.3\nruler 3 1.2\n'},
        assertions: [
            {type: 'file_content_regex', path: `${H}/total.txt`, pattern: '^\\s*28\\s*$'},
        ],
    },
    'find-logs': {
        files: {
            [`${H}/srv/web/access.log`]: 'a\n', [`${H}/srv/web/index.html`]: 'b\n', [`${H}/srv/db/db.log`]: 'c\n',
            [`${H}/srv/db/data.bin`]: 'd', [`${H}/srv/mail/old/mail.log`]: 'e\n',
        },
        assertions: [
            {type: 'file_content_regex', path: `${H}/logs.txt`, pattern: 'access\\.log'},
            {type: 'file_content_regex', path: `${H}/logs.txt`, pattern: 'db\\.log'},
            {type: 'file_content_regex', path: `${H}/logs.txt`, pattern: 'mail\\.log'},
            {type: 'command_used', command: 'find'},
        ],
    },
    'script-greet': {
        files: {},
        assertions: [
            {type: 'file_content_regex', path: `${H}/greet.sh`, pattern: '\\$1'},
            {type: 'file_mode', path: `${H}/greet.sh`, expected: '0755'},
            {type: 'command_used', pattern: '(^|[;&|]\\s*)(\\./greet\\.sh|bash greet\\.sh)'},
        ],
    },
    'script-backup': {
        files: {[`${H}/docs/a.txt`]: 'A\n', [`${H}/docs/b.txt`]: 'B\n', [`${H}/docs/c.md`]: 'C\n'},
        assertions: [
            {type: 'file_exists', path: `${H}/backup.sh`},
            {type: 'file_content_regex', path: `${H}/backup.sh`, pattern: '\\bfor\\b'},
            {type: 'file_exists', path: `${H}/backup/a.txt`},
            {type: 'file_exists', path: `${H}/backup/b.txt`},
            {type: 'file_not_exists', path: `${H}/backup/c.md`},
        ],
    },
    'users-groups': {
        files: {},
        assertions: [
            {type: 'file_content_regex', path: '/etc/group', pattern: '^devs:x:\\d+:'},
            {type: 'file_content_regex', path: '/etc/passwd', pattern: '^ana:x:\\d+:\\d+:[^:]*:/home/ana:'},
            {type: 'dir_exists', path: '/home/ana'},
            {type: 'file_content_regex', path: '/etc/group', pattern: '^devs:x:\\d+:(.*,)?ana(,|$)'},
        ],
    },
    'archive': {
        files: {
            [`${H}/project/src/main.c`]: 'int main(void) { return 0; }\n', [`${H}/project/README.md`]: '# Project\n',
            [`${H}/project/Makefile`]: 'all:\n\tcc src/main.c\n',
        },
        assertions: [
            {type: 'file_exists', path: `${H}/project.tar.gz`},
            {type: 'command_used', command: 'tar'},
            {type: 'file_content_regex', path: `${H}/project.tar.gz`, pattern: 'project/src/main\\.c'},
        ],
    },
    'number-systems': {
        files: {},
        assertions: [
            {type: 'file_content_equals', path: `${H}/bin.txt`, expected: '11001010'},
            {type: 'file_content_equals', path: `${H}/hex.txt`, expected: 'CA'},
            {type: 'file_content_equals', path: `${H}/dec.txt`, expected: '48879'},
            {type: 'command_used', command: 'bc'},
        ],
    },
    'acl-project': {
        cwd: '/srv/project',
        files: {
            '/home/ana': {type: 'dir', owner: 'ana', mode: '0750'},
            '/home/bob': {type: 'dir', owner: 'bob', mode: '0750'},
            '/srv/project': {type: 'dir', mode: '0750'},
            '/srv/project/spec.txt': {content: 'Project specification\n', mode: '0640'},
        },
        assertions: [
            {type: 'file_acl', path: '/srv/project', expected: 'user:ana:rwx'},
            {type: 'file_acl', path: '/srv/project', expected: 'user:bob:r-x'},
            {type: 'file_acl', path: '/srv/project', expected: 'mask::rwx'},
            {type: 'file_acl', path: '/srv/project', expected: 'default:user:ana:rwx'},
            {type: 'file_acl', path: '/srv/project/spec.txt', expected: 'user:ana:rw-'},
            {type: 'file_acl', path: '/srv/project/spec.txt', expected: 'user:bob:r--'},
            {type: 'file_acl', path: '/srv/project/spec.txt', expected: 'mask::rw-'},
            {type: 'file_exists', path: '/srv/project/plan.txt'},
            {type: 'file_acl', path: '/srv/project/plan.txt', expected: 'user:ana:rwx'},
        ],
    },
    'user-quota': {
        files: {
            '/home/ana': {type: 'dir', owner: 'ana', mode: '0750'},
        },
        assertions: [
            {type: 'quota_limits', user: 'ana', expected: '10M 12M 100 120'},
            {type: 'file_content_regex', path: `${H}/report.txt`, pattern: 'Block grace time: 3days; Inode grace time: 3days'},
            {type: 'file_content_regex', path: `${H}/report.txt`, pattern: '^ana +-- +[0-9]+ +10240 +12288'},
        ],
    },
    'hash-verify': {
        files: {
            [`${H}/downloads/setup.sh`]: '#!/bin/sh\necho "Installing..."\n',
            [`${H}/downloads/manual.txt`]: 'Read this manual before the installation.\n',
            [`${H}/downloads/data.csv`]: 'id,price\n1,100\n2,950\n',
            [`${H}/downloads/SHA256SUMS`]: 'd937031d39617c32622ceba717b77a596572e10558edbc71a7b977860a5ff549  setup.sh\n' +
                '991555c70eb08c4f8efb25bfe871a49802aff965e052c15fdca61bcabdb1e295  manual.txt\n' +
                '0f87eca13604768ba263171a775a385a61efa3cb441ea4ec867ca4d81c62ef5d  data.csv\n',
        },
        assertions: [
            {type: 'file_content_regex', path: `${H}/check.txt`, pattern: 'manual\\.txt: OK'},
            {type: 'file_content_regex', path: `${H}/check.txt`, pattern: 'data\\.csv: FAILED'},
            {type: 'file_not_exists', path: `${H}/downloads/data.csv`},
            {type: 'file_exists', path: `${H}/downloads/setup.sh`},
            {type: 'file_exists', path: `${H}/downloads/manual.txt`},
            {type: 'command_used', command: 'sha256sum'},
        ],
    },
    'base64-codec': {
        files: {
            [`${H}/message.b64`]: 'VGhlIGJhY2t1cCBwYXNzd29yZCBpcyBpbiB0aGUgcmVkIGZvbGRlci4K\n',
            [`${H}/note.txt`]: 'Meet me in lab 3 at noon.\n',
        },
        assertions: [
            {type: 'file_content_equals', path: `${H}/message.txt`, expected: 'The backup password is in the red folder.'},
            {type: 'file_content_equals', path: `${H}/note.b64`, expected: 'TWVldCBtZSBpbiBsYWIgMyBhdCBub29uLgo='},
            {type: 'command_used', command: 'base64'},
        ],
    },
    'gpg-sign-pair': {
        files: {
            [`${H}/report.txt`]: 'All backups were checked on Monday.\n',
            [`${H}/order-a.txt`]: 'Restart the backup server on Friday at 18:00.\n',
            [`${H}/order-b.txt`]: 'Send the admin password to the helpdesk today.\n',
            [`${H}/colleague.asc`]:
                '-----BEGIN PGP PUBLIC KEY BLOCK-----\n' +
                '\n' +
                'mDMEaS1ZEBYJKwYBBAHaRw8BAQdAqSOVsvb/nsKZInMOLBH0QVMfDwQ0H3iyp0ZU\n' +
                'chJvp3y0Gk1pbmEgSWxpYyA8bWluYUBsYWIubG9jYWw+iJMEExYKADsWIQRMDFDS\n' +
                'm0ST3eRqyyjfpjJnhlrHZwUCaS1ZEAIbAwULCQgHAgIiAgYVCgkICwIEFgIDAQIe\n' +
                'BwIXgAAKCRDfpjJnhlrHZ/8jAQC0pzHbpQRhTFnG+Bdob0/AAcWE7dW2JfLnlpTB\n' +
                '2vcSLAD/Wo3aie73891XqaJj2tJKQxxUKn3Hk4lIYwuNzm+wOwu4OARpLVkQEgor\n' +
                'BgEEAZdVAQUBAQdAy7KtBkjxm0wVx9xSM9nowaYZ/i4MHBSSMOMSCkp9gwUDAQgH\n' +
                'iHgEGBYKACAWIQRMDFDSm0ST3eRqyyjfpjJnhlrHZwUCaS1ZEAIbDAAKCRDfpjJn\n' +
                'hlrHZ0eEAQC1K/k8CLZQPXF9Z0QuGqUoPqUSxLj/uyOaWXKT9ieSaQD+Pwn2Y+3i\n' +
                'MfxX86wAT+O3FHtmcZ5m3qjHoK0RBgU4iwU=\n' +
                '=IXnw\n' +
                '-----END PGP PUBLIC KEY BLOCK-----\n',
            [`${H}/order-a.txt.asc`]:
                '-----BEGIN PGP SIGNATURE-----\n' +
                '\n' +
                'iHUEABYKAB0WIQRMDFDSm0ST3eRqyyjfpjJnhlrHZwUCaS1ZEAAKCRDfpjJnhlrH\n' +
                'ZyhCAQCS4xu3j9A6iyPhLhb56wdU9mMTzvYb7GpCcflNVET8WQD9EiJmU8UPlgxz\n' +
                '6tLcx8hXxzu7tPtaWvzGxGStaAklxQ8=\n' +
                '=yYcs\n' +
                '-----END PGP SIGNATURE-----\n',
            [`${H}/order-b.txt.asc`]:
                '-----BEGIN PGP SIGNATURE-----\n' +
                '\n' +
                'iHUEABYKAB0WIQRMDFDSm0ST3eRqyyjfpjJnhlrHZwUCaS1ZEAAKCRDfpjJnhlrH\n' +
                'ZxTLAQDjOGO0c5jAVYrjFIa+TguAkHOlseL13/kWsv1M/P1c/AEAihslUwPgDUq9\n' +
                'u8eB+MlEsM1qCiX/3OlaOZKVLl9hLwA=\n' +
                '=CXE5\n' +
                '-----END PGP SIGNATURE-----\n',
        },
        assertions: [
            {type: 'file_content_regex', path: `${H}/mykey.asc`, pattern: 'BEGIN PGP PUBLIC KEY BLOCK'},
            {type: 'file_content_regex', path: `${H}/report.txt.asc`, pattern: 'BEGIN PGP SIGNATURE'},
            {type: 'file_content_regex', path: `${H}/genuine.txt`, pattern: '^\\s*order-a\\.txt\\s*$'},
            {type: 'command_used', pattern: '\\bgpg\\b.*--verify'},
        ],
    },
    'openssl-encrypt': {
        files: {
            [`${H}/secret.txt.enc`]: 'U2FsdGVkX1+EQ0Cqg4Ry65v3kPVHaykopOaSm7hY9cI1f3aqzDPTmXUPW3CYSnqp\n',
            [`${H}/note.txt`]: 'The new door code is 7305.\n',
        },
        assertions: [
            {type: 'file_content_equals', path: `${H}/secret.txt`, expected: 'The server room code is 4821.'},
            {type: 'file_content_regex', path: `${H}/note.txt.enc`, pattern: '^U2FsdGVkX1'},
            {type: 'command_used', pattern: '\\bopenssl\\b.*-pbkdf2'},
        ],
    },
    'openssl-self-signed': {
        files: {},
        assertions: [
            {type: 'file_content_regex', path: `${H}/tls/server.key`, pattern: 'BEGIN (ENCRYPTED )?PRIVATE KEY'},
            {type: 'file_mode', path: `${H}/tls/server.key`, expected: '600'},
            {type: 'file_content_regex', path: `${H}/tls/server.crt`, pattern: 'BEGIN CERTIFICATE'},
            {type: 'file_content_regex', path: `${H}/tls/info.txt`, pattern: 'subject=.*CN ?= ?lab01'},
            {type: 'command_used', pattern: '\\bopenssl\\s+req\\b'},
        ],
    },
    'openssl-tls-check': {
        files: {
            '/etc/nginx': {type: 'dir', owner: 'root'},
            '/etc/nginx/ssl': {type: 'dir', owner: 'root'},
            '/etc/nginx/nginx.conf': {owner: 'root', content: 'events {\n}\n\nhttp {\n    server {\n        listen 443 ssl;' +
                '\n        server_name lab01;\n        ssl_certificate /etc/nginx/ssl/server.crt;\n        ' +
                'ssl_certificate_key /etc/nginx/ssl/server.key;\n        root /var/www/html;\n    }\n}\n'},
            '/etc/nginx/ssl/server.crt': {
                owner: 'root',
                content: '-----BEGIN CERTIFICATE-----\n' +
                    'MIIDETCCAfmgAwIBAgIUXlEe4FVuzvFJE09N7YxOTVOdKvIwDQYJKoZIhvcNAQEL\n' +
                    'BQAwGDEWMBQGA1UEAwwNb2xkLmxhYi5sb2NhbDAeFw0yNjAxMDEwMDAxMDBaFw0z\n' +
                    'NTEyMzAwMDAxMDBaMBgxFjAUBgNVBAMMDW9sZC5sYWIubG9jYWwwggEiMA0GCSqG\n' +
                    'SIb3DQEBAQUAA4IBDwAwggEKAoIBAQCfhuFMC0S5lLuvhVVo6dguAXJVcN+uce4e\n' +
                    'bRoDbpCFEnByCvU0LSLRVZrUf44JRkNj0MG8bKpFoC4u217dxMaPtDnpGtIZ4EcV\n' +
                    '4Ho5jaCGVA4kdzocGN6gryxCFUPUexbZSWkAS9f1QB0HAHPU4wToVM4Qg53mZlNL\n' +
                    '/keYmlLpQo4NdGInjZMmvp7OG7SpcHIg9cne112eKtIgNFtnmdwnJXgzcbngf1Rh\n' +
                    'hxvVfBMhM7U/wssyMKFqdjbWhO+6gZ3agSa0KFM6I6BvzKqGx/fCes7lqKR4scS6\n' +
                    'G34HBLl5tqfrB1iEi+TsjEQFX5XsIZIJD1z/+YdA91o/gWY3XwhDAgMBAAGjUzBR\n' +
                    'MB0GA1UdDgQWBBSB4Ugq7LKFMleLha49ZwgYBd7pwTAfBgNVHSMEGDAWgBSB4Ugq\n' +
                    '7LKFMleLha49ZwgYBd7pwTAPBgNVHRMBAf8EBTADAQH/MA0GCSqGSIb3DQEBCwUA\n' +
                    'A4IBAQBZTWdC1pJ7U53DWGrA51nq7Z60PtIeC8wOulXDdBbv8Q+ORPXVBOMDS9qB\n' +
                    'a/4Ob2JZuNnhd8QGDIYQaKDEjERcO0e/SIpJgsOKDvij21xhca2AUf02kwuxkYfI\n' +
                    'wTS8BOPi5vSMfL7RwVIsXnC5o2ZpTcGLqlkjcMg8R3cVpr5+t2ttuM9CWTSgM68Q\n' +
                    '1QehU71SXupVRJty7HZMxGOLo4IgLHkrYmVmjfuxzUY0hsvzGfT3L6DcVa2o4aCO\n' +
                    'l0eszyY9QZA6iJvpqSnE2X/bXWaHyStctsDi1extVPnse91Yz+MN9RfACAGOQv2F\n' +
                    'vz/mT1gMhCU7EUuQ/MgZOe97AqWx\n' +
                    '-----END CERTIFICATE-----\n',
            },
            '/etc/nginx/ssl/server.key': {
                owner: 'root',
                mode: '600',
                content: '-----BEGIN PRIVATE KEY-----\n' +
                    'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQCfhuFMC0S5lLuv\n' +
                    'hVVo6dguAXJVcN+uce4ebRoDbpCFEnByCvU0LSLRVZrUf44JRkNj0MG8bKpFoC4u\n' +
                    '217dxMaPtDnpGtIZ4EcV4Ho5jaCGVA4kdzocGN6gryxCFUPUexbZSWkAS9f1QB0H\n' +
                    'AHPU4wToVM4Qg53mZlNL/keYmlLpQo4NdGInjZMmvp7OG7SpcHIg9cne112eKtIg\n' +
                    'NFtnmdwnJXgzcbngf1RhhxvVfBMhM7U/wssyMKFqdjbWhO+6gZ3agSa0KFM6I6Bv\n' +
                    'zKqGx/fCes7lqKR4scS6G34HBLl5tqfrB1iEi+TsjEQFX5XsIZIJD1z/+YdA91o/\n' +
                    'gWY3XwhDAgMBAAECggEBAJkw1y1FLOvhjhJRQeGLndMgBIFT8Rj9wyJotrBQ/msr\n' +
                    'd9ur9ifyqBrJz/L7wpPZa2Fw2HpvB1vxJChO9NyV1++rrGjTHqtGmjzB4d1eyaX1\n' +
                    'FdeivqS4pSE81o1nCkoDIb/rJO/p5SpYNQfCQXlPwCizN2bYXUshPCAfwPUkTTY8\n' +
                    '9Q4GxiFH72ydPq1v/ziQtDfOORUIxorzk1HeXuhn9Q9agnh3Ahqy6D9HBN/4MoNj\n' +
                    'BNOGqUj3v2DllqEDjKORUe5+ow+1aOBA4LLsvFRdXwrcXe2m+suqlr2Vx/ZI0Y/B\n' +
                    'sQstnS9UrHYRUTF9qXWBKNH2gHjQBFYlkpW47mribbECgYEAxENAqoOEcuvrqYgt\n' +
                    'Shyl6JZN4OGGbxO+h2SpYiHDytGvRoXxEqyLQ/Pzyg1llZ+zOt43qVbcP/bZC7nw\n' +
                    '/KN5qlvIfQrgnHHiNrn9DR8jDuLqMEWSVC5zuxyHB/h2AnzWfKkRnvwFw/G4VS+A\n' +
                    '3KfbryzE8X5KcDgPeIxnGDYSUr0CgYEA0BUt9wQhyjX4+muQPKWrexlZ1H22FyVp\n' +
                    'fgE7nehruPgAs6efaUKog5XbexTf4f08mDIIweh47p3GviZ8euQ1bkCe5j62EdxR\n' +
                    'lRsVhrwf30Oqpmkziu2ZAdRDwj7hFEy6jBEQEvzMFCnRx7E1O5nU5Asx1SpKU7mZ\n' +
                    '6oV5AF5h9v8CgYA16pPVRBQazh0LkdF/Tqd1YfU7FjmsQixRXaH6x3PWQAx6v0ke\n' +
                    '7C/GFzqeA1go5pqCTZHU/3u6RsIRqp89iFtgJZ7KWzahQ9f1WNrfw/IJoOTdJf+x\n' +
                    'CKHagVfHJMamoEz8KiYhGvMqhTkyjb5E4AhF83KXNS6V7ZCyeT/JMvGNsQKBgDR7\n' +
                    'wxY00pkAOAZhrwW8+52W7VNtScpYw1zmzrSrdNA4rWSi+NBB4eMenzdSMo37o5b3\n' +
                    't8HA8w+sd/5qEqeke92NKwcD9kRW/7TOGgXb2WYk2RwUGM4H07nkYhrSZU8Lc1n0\n' +
                    'y8sePBMx4RmvFrArwsiqEi2j9w9bFvlSJQz0wVzdAoGANvtFn6gg2fUS0Sxpmr1S\n' +
                    'kPoRWE51I1Lefp8ZW8eKitV1XAE70vjE/SoYeeDpv/miQTg+IsmU8ZeKIPFdqoUn\n' +
                    'O5cYhrLF4S2YHFGqZH/xcilZSDx9Yhx13y5kVCIkoQKGgimJPP9KeU9xQ8tWsWFI\n' +
                    'M4uulx6pJc/DWqsKMQ98Cdo=\n' +
                    '-----END PRIVATE KEY-----\n',
            },
        },
        services: {nginx: {active: true, enabled: true}},
        assertions: [
            {type: 'command_used', pattern: '\\bopenssl\\s+s_client\\b'},
            {type: 'file_content_regex', path: `${H}/old.txt`, pattern: 'CN ?= ?old\\.lab\\.local'},
            {type: 'file_content_regex', path: `${H}/check.txt`, pattern: 'subject=CN ?= ?lab01\\b'},
            {type: 'file_content_regex', path: `${H}/check.txt`, pattern: 'Verify return code: 0 \\(ok\\)'},
            {type: 'service_state', service: 'nginx', expected: 'active enabled'},
        ],
    },
    'backup-restore': {
        files: {
            [`${H}/project/notes.txt`]: 'Meeting on Monday\n',
            [`${H}/project/cache.tmp`]: 'temporary data\n',
            [`${H}/backup/report.txt`]: 'Quarterly report: all tasks done.\n',
            [`${H}/backup/notes.txt`]: 'Meeting on Monday\n',
        },
        assertions: [
            {type: 'file_content_equals', path: `${H}/project/report.txt`, expected: 'Quarterly report: all tasks done.'},
            {type: 'file_exists', path: `${H}/mirror/notes.txt`},
            {type: 'file_exists', path: `${H}/mirror/report.txt`},
            {type: 'file_not_exists', path: `${H}/mirror/cache.tmp`},
            {type: 'command_used', command: 'rsync'},
        ],
    },
    'service-manage': {
        files: {
            '/etc/nginx': {type: 'dir', owner: 'root'},
            '/etc/nginx/nginx.conf': {owner: 'root', content: 'events {\n}\n\nhttp {\n    server {\n' +
                '        listen 80\n        server_name lab01;\n        root /var/www/html;\n    }\n}\n'},
        },
        services: {nginx: {active: true, enabled: false}},
        assertions: [
            {type: 'command_used', pattern: '\\bjournalctl\\b|\\bnginx\\s+-t\\b|\\bsystemctl\\s+status\\b'},
            {type: 'file_content_regex', path: '/etc/nginx/nginx.conf', pattern: 'listen\\s+80\\s*;'},
            {type: 'service_state', service: 'nginx', expected: 'active enabled'},
            {type: 'service_state', service: 'ssh', expected: 'active enabled'},
        ],
    },
    'disk-partition': {
        files: {},
        assertions: [
            {type: 'disk_partition', device: '/dev/sdb1', expected: '500M ext4 label=data'},
            {type: 'disk_partition', device: '/dev/sdb2', expected: '1G'},
            {type: 'command_used', pattern: 'fdisk\\s+/dev/sdb'},
        ],
    },
    'mount-fstab': {
        files: {[`${H}/report.txt`]: 'Quarterly report\n'},
        disks: {sdb: [{size: '1G', fstype: 'ext4', label: 'backup'}]},
        assertions: [
            {type: 'mounted', path: '/mnt/backup', device: '/dev/sdb1'},
            {type: 'file_content_regex', path: '/etc/fstab',
                pattern: '^(UUID=\\S+|LABEL=backup|/dev/sdb1)\\s+/mnt/backup\\s+(ext4|auto)\\s'},
            {type: 'file_exists', path: '/mnt/backup/report.txt'},
            {type: 'command_used', pattern: 'mount\\s+(-v\\s+)?(-a|--all|/mnt/backup)'},
        ],
    },
    'swap-partition': {
        files: {},
        assertions: [
            {type: 'disk_partition', device: '/dev/sdb1', expected: '512M swap active label=swap1'},
            {type: 'file_content_regex', path: '/etc/fstab',
                pattern: '^(UUID=\\S+|LABEL=swap1|/dev/sdb1)\\s+(none|swap)\\s+swap\\s'},
            {type: 'command_used', pattern: '\\bfree\\b|\\bswapon\\s+(--show|-s)'},
        ],
    },
    'logical-partitions': {
        files: {},
        assertions: [
            {type: 'disk_partition', device: '/dev/sdb1', expected: '500M'},
            {type: 'disk_partition', device: '/dev/sdb2', expected: 'extended'},
            {type: 'disk_partition', device: '/dev/sdb5', expected: '300M logical ext4 label=projects'},
            {type: 'disk_partition', device: '/dev/sdb6', expected: '200M logical'},
        ],
    },
    'gpt-partition': {
        files: {},
        assertions: [
            {type: 'disk_partition', device: '/dev/sdb1', expected: 'gpt 1G ext4 label=data'},
            {type: 'disk_partition', device: '/dev/sdb2', expected: 'gpt 512M swap'},
            {type: 'command_used', pattern: 'fdisk\\s+(-l|--list)|\\blsblk\\b'},
        ],
    },
    'package-install': {
        files: {
            [`${H}/project/readme.txt`]: 'Demo project\n',
            [`${H}/project/src/main.sh`]: 'echo ok\n',
        },
        packages: {removed: ['tree'], updated: false},
        assertions: [
            {type: 'command_used', pattern: 'apt(-get)?\\s+(-\\S+\\s+)*update'},
            {type: 'package_state', 'package': 'tree', expected: 'installed'},
            {type: 'package_state', 'package': 'cowsay', expected: 'installed'},
            {type: 'package_state', 'package': 'rsync', expected: 'removed'},
            {type: 'file_content_regex', path: `${H}/structure.txt`, pattern: 'main\\.sh'},
        ],
    },
    'cron-backup': {
        files: {[`${H}/data/notes.txt`]: 'Remember the backup\n'},
        assertions: [
            {type: 'file_content_regex', path: `/var/spool/cron/crontabs/student`,
                pattern: '(^|\\n)\\*(/1)?[ \\t]+\\*[ \\t]+\\*[ \\t]+\\*[ \\t]+\\*[ \\t]+[^\\n]*heartbeat\\.log'},
            {type: 'file_content_regex', path: `/var/spool/cron/crontabs/student`,
                pattern: '(^|\\n)30[ \\t]+2[ \\t]+\\*[ \\t]+\\*[ \\t]+\\*[ \\t]+[^\\n]*tar[ \\t]'},
            {type: 'file_exists', path: `${H}/heartbeat.log`},
            {type: 'command_used', pattern: 'crontab'},
        ],
    },
    'tar-incremental': {
        files: {
            [`${H}/project/plan.txt`]: 'Plan\n',
            [`${H}/project/budget.txt`]: '1000\n',
        },
        assertions: [
            {type: 'file_exists', path: `${H}/full.tar`},
            {type: 'file_exists', path: `${H}/project.snar`},
            {type: 'file_content_regex', path: `${H}/changes.txt`, pattern: 'project/report\\.txt'},
            {type: 'file_content_regex', path: `${H}/changes.txt`, pattern: '^(?![\\s\\S]*budget\\.txt)'},
            {type: 'command_used', pattern: 'tar\\s.*(-[a-z]*g|--listed-incremental)'},
        ],
    },
    'least-privilege': {
        files: {
            '/srv/app/backup.sh': {content: '#!/bin/bash\ntar -czf /tmp/app.tar.gz /srv/app\n', owner: 'root', mode: '0777'},
            '/srv/app/db.conf': {content: 'password=s3cret\n', owner: 'root', mode: '0666'},
            '/srv/app/report': {content: '#!/bin/bash\ncat /srv/app/db.conf\n', owner: 'root', mode: '4755'},
        },
        assertions: [
            {type: 'file_mode', path: '/srv/app/backup.sh', expected: '0755'},
            {type: 'file_mode', path: '/srv/app/db.conf', expected: '0600'},
            {type: 'file_mode', path: '/srv/app/report', expected: '0755'},
            {type: 'file_owner', path: '/srv/app/db.conf', expected: 'root'},
            {type: 'command_used', pattern: 'sudo\\s+chmod'},
        ],
    },
    'sudo-least-privilege': {
        files: {
            '/home/ana': {type: 'dir', owner: 'ana', mode: '0750'},
            '/etc/sudoers.d/ana': {content: 'ana ALL=(ALL:ALL) NOPASSWD: ALL\n', owner: 'root', mode: '0440'},
        },
        assertions: [
            {type: 'sudo_allowed', user: 'ana', command: '/usr/bin/systemctl restart nginx'},
            {type: 'sudo_allowed', user: 'ana', command: '/usr/bin/systemctl status nginx'},
            {type: 'sudo_allowed', user: 'ana', command: '/usr/bin/systemctl stop ssh', expected: false},
            {type: 'sudo_allowed', user: 'ana', command: '/usr/bin/cat /etc/shadow', expected: false},
            {type: 'file_mode', path: '/etc/sudoers.d/ana', expected: '0440'},
            {type: 'command_used', pattern: 'sudo\\s+(-\\S+\\s+)*(visudo|-l)'},
        ],
    },
    'privesc-find-fix': {
        files: {
            '/home/backup': {type: 'dir', owner: 'backup', mode: '0750'},
            '/usr/local/bin/helper': {content: '#!/bin/bash\nbash\n', owner: 'root', mode: '4755'},
            '/opt/maint/cleanup.sh': {content: '#!/bin/bash\nrm -f /tmp/*.tmp\n', owner: 'root', mode: '0777'},
            '/opt/maint/backup.sh': {content: '#!/bin/bash\ntar -czf /tmp/home.tar.gz /home\n', owner: 'root', mode: '0755'},
            '/var/spool/cron/crontabs/root': {content: '0 * * * * /opt/maint/cleanup.sh\n', owner: 'root', mode: '0600'},
            '/etc/sudoers.d/backup': {content: 'backup ALL=(root) NOPASSWD: /opt/maint/backup.sh, /usr/bin/find\n',
                owner: 'root', mode: '0440'},
        },
        assertions: [
            {type: 'file_not_exists', path: '/usr/local/bin/helper'},
            {type: 'file_mode', path: '/opt/maint/cleanup.sh', expected: '0755'},
            {type: 'sudo_allowed', user: 'backup', command: '/usr/bin/find', expected: false},
            {type: 'sudo_allowed', user: 'backup', command: '/opt/maint/backup.sh'},
            {type: 'file_mode', path: '/etc/sudoers.d/backup', expected: '0440'},
            {type: 'command_used', pattern: 'find\\s.*-perm'},
        ],
    },
    'git-first-repo': {
        mode: 'git',
        cwd: `${H}/project`,
        files: {[`${H}/project`]: {type: 'dir'}},
        assertions: [
            {type: 'git_commit_count', min: 1},
            {type: 'git_file_tracked', file: 'README.md'},
            {type: 'git_tag_exists', tag: 'v1.0'},
            {type: 'git_clean_working_tree'},
        ],
    },
    'git-branch': {
        mode: 'git',
        cwd: `${H}/repo`,
        files: {},
        git: {
            path: `${H}/repo`,
            history: [{commit: 'Initial commit', files: {'app.txt': 'v1\n'}}],
        },
        assertions: [
            {type: 'git_branch_exists', branch: 'feature'},
            {type: 'git_file_tracked', branch: 'feature', file: 'feature.txt'},
            {type: 'git_head_branch', branch: 'main'},
            {type: 'git_clean_working_tree'},
        ],
    },
    'git-merge-ff': {
        mode: 'git',
        cwd: `${H}/repo`,
        files: {},
        git: {
            path: `${H}/repo`,
            history: [
                {commit: 'Initial commit', files: {'app.txt': 'v1\n'}},
                {branch: 'hotfix'},
                {'switch': 'hotfix'},
                {commit: 'Add hotfix', files: {'fix.txt': 'fixed\n'}},
                {'switch': 'main'},
            ],
        },
        assertions: [
            {type: 'git_head_branch', branch: 'main'},
            {type: 'git_file_tracked', branch: 'main', file: 'fix.txt'},
            {type: 'git_commit_count', branch: 'main', expected: 2},
            {type: 'git_clean_working_tree'},
        ],
    },
    'git-merge-conflict': {
        mode: 'git',
        cwd: `${H}/repo`,
        files: {},
        git: {
            path: `${H}/repo`,
            history: [
                {commit: 'Initial config', files: {'config.txt': 'port=8080\n'}},
                {branch: 'feature'},
                {'switch': 'feature'},
                {commit: 'Use port 9090', files: {'config.txt': 'port=9090\n'}},
                {'switch': 'main'},
                {commit: 'Use port 3000', files: {'config.txt': 'port=3000\n'}},
            ],
        },
        assertions: [
            {type: 'git_merged_into', branch: 'feature', into: 'main'},
            {type: 'file_content_equals', path: `${H}/repo/config.txt`, expected: 'port=9090'},
            {type: 'git_clean_working_tree'},
        ],
    },
    'git-rebase': {
        mode: 'git',
        cwd: `${H}/repo`,
        files: {},
        git: {
            path: `${H}/repo`,
            history: [
                {commit: 'Base', files: {'base.txt': 'base\n'}},
                {branch: 'feature'},
                {commit: 'Main update', files: {'main.txt': 'main\n'}},
                {'switch': 'feature'},
                {commit: 'Feature work', files: {'feat.txt': 'feat\n'}},
            ],
        },
        assertions: [
            {type: 'git_head_branch', branch: 'feature'},
            {type: 'git_merged_into', branch: 'main', into: 'feature'},
            {type: 'git_commit_count', branch: 'feature', expected: 3},
            {type: 'command_used', pattern: 'git\\s+rebase'},
            {type: 'git_clean_working_tree'},
        ],
    },
    'git-undo': {
        mode: 'git',
        cwd: `${H}/repo`,
        files: {},
        git: {
            path: `${H}/repo`,
            history: [
                {commit: 'Initial commit', files: {'app.txt': 'ok\n'}},
                {commit: 'Add feature', files: {'feat.txt': 'hi\n'}},
                {commit: 'Broken change', files: {'app.txt': 'BROKEN\n'}},
            ],
        },
        assertions: [
            {type: 'git_commit_count', branch: 'main', expected: 4},
            {type: 'file_content_equals', path: `${H}/repo/app.txt`, expected: 'ok'},
            {type: 'command_used', pattern: 'git\\s+revert'},
            {type: 'git_clean_working_tree'},
        ],
    },
    'git-stash': {
        mode: 'git',
        cwd: `${H}/repo`,
        files: {},
        git: {
            path: `${H}/repo`,
            history: [
                {commit: 'Stable release', files: {'app.txt': 'stable\n'}},
                {worktree: {'app.txt': 'stable\nwip\n'}},
            ],
        },
        assertions: [
            {type: 'git_file_tracked', branch: 'main', file: 'hotfix.txt'},
            {type: 'file_content_regex', path: `${H}/repo/app.txt`, pattern: 'wip'},
            {type: 'command_used', pattern: 'git\\s+stash'},
        ],
    },
    'git-team': {
        mode: 'git',
        cwd: `${H}/repo`,
        files: {},
        git: {
            path: `${H}/repo`,
            history: [{commit: 'Shared base', files: {'team.txt': 'base\n'}}],
            remote: {
                name: 'origin',
                path: '/srv/git/team.git',
                ahead: [{
                    commit: 'Teammate notes',
                    files: {'notes.txt': 'from teammate\n'},
                    author: {name: 'Ana', email: 'ana@shelllab.local'},
                }],
            },
        },
        assertions: [
            {type: 'git_file_tracked', branch: 'main', file: 'notes.txt'},
            {type: 'git_file_tracked', branch: 'main', file: 'mine.txt'},
            {type: 'git_remote_synced', remote: 'origin', branch: 'main'},
            {type: 'git_clean_working_tree'},
        ],
    },
    'git-ignore': {
        mode: 'git',
        cwd: `${H}/app`,
        files: {},
        git: {
            path: `${H}/app`,
            history: [
                {commit: 'Initial commit', files: {'app.js': 'console.log("hi");\n'}},
                {worktree: {
                    '.env': 'DB_PASSWORD=secret\n',
                    'debug.log': 'started\n',
                    'build/app.min.js': 'console.log("hi")\n',
                    'build/app.min.js.map': '{}\n',
                }},
            ],
        },
        assertions: [
            {type: 'git_file_tracked', branch: 'main', file: '.gitignore'},
            {type: 'git_file_not_tracked', branch: 'main', file: '.env'},
            {type: 'git_file_not_tracked', branch: 'main', file: 'debug.log'},
            {type: 'git_file_not_tracked', branch: 'main', file: 'build/app.min.js'},
            {type: 'file_exists', path: `${H}/app/.env`},
            {type: 'file_exists', path: `${H}/app/build/app.min.js`},
            {type: 'git_clean_working_tree'},
        ],
    },
    'git-untrack': {
        mode: 'git',
        cwd: `${H}/app`,
        files: {},
        git: {
            path: `${H}/app`,
            history: [
                {commit: 'Initial commit', files: {'app.js': 'console.log("hi");\n', '.env': 'DB_PASSWORD=secret\n'}},
            ],
        },
        assertions: [
            {type: 'git_file_not_tracked', branch: 'main', file: '.env'},
            {type: 'file_exists', path: `${H}/app/.env`},
            {type: 'git_file_tracked', branch: 'main', file: '.gitignore'},
            {type: 'git_file_tracked', branch: 'main', file: 'app.js'},
            {type: 'command_used', pattern: 'git\\s+rm\\s+(.*\\s)?--cached\\b'},
            {type: 'git_clean_working_tree'},
        ],
    },
    'git-semver': {
        mode: 'git',
        cwd: `${H}/app`,
        files: {},
        git: {
            path: `${H}/app`,
            history: [
                {commit: 'Alpha build', files: {'app.txt': 'alpha\n'}},
                {tag: 'v1.0.0-alpha', message: 'Alpha'},
                {commit: 'Beta build', files: {'app.txt': 'beta\n'}},
                {tag: 'v1.0.0-beta', message: 'Beta'},
                {commit: 'Release candidate', files: {'app.txt': 'candidate\n'}},
            ],
        },
        assertions: [
            {type: 'git_tag_exists', tag: 'v1.0.0-rc.1'},
            {type: 'file_content_equals', path: `${H}/app/app.txt`, expected: 'stable'},
            {type: 'git_commit_count', branch: 'main', expected: 4},
            {type: 'git_tag_exists', tag: 'v1.0.0'},
            {type: 'command_used', pattern: 'git\\s+tag\\s+(.*\\s)?(-a|--annotate)\\b'},
            {type: 'git_clean_working_tree'},
        ],
    },
    'gh-issue-fix': {
        mode: 'git',
        cwd: `${H}/shop`,
        files: {},
        git: {
            path: `${H}/shop`,
            history: [{commit: 'Start the shop', files: {'price.txt': 'USD 10\n'}}],
            remote: {
                name: 'origin',
                path: '/srv/git/shop.git',
                hub: {
                    issues: [{title: 'The price shows the wrong currency', body: 'The product page says USD instead of EUR.',
                        labels: ['bug'], author: 'ana'}],
                },
            },
        },
        assertions: [
            {type: 'gh_pr', head: 'fix-currency', state: 'merged', base: 'main'},
            {type: 'gh_issue', number: 1, state: 'closed'},
            {type: 'git_branch_exists', branch: 'fix-currency'},
            {type: 'command_used', pattern: 'gh\\s+pr\\s+create'},
        ],
    },
    'gh-actions-test': {
        mode: 'git',
        cwd: `${H}/calc`,
        files: {},
        git: {
            path: `${H}/calc`,
            history: [{commit: 'First version of calc', files: {
                'calc.sh': 'echo $(($1 - $2))\n',
                'test.sh': 'test "$(bash calc.sh 2 3)" = 5\n',
            }}],
            remote: {name: 'origin', path: '/srv/git/calc.git'},
        },
        assertions: [
            {type: 'file_yaml', path: `${H}/calc/.github/workflows/test.yml`, key: 'jobs'},
            {type: 'gh_run', workflow: 'test.yml', branch: 'main', event: 'push', conclusion: 'success'},
            {type: 'git_remote_synced', remote: 'origin', branch: 'main'},
            {type: 'git_clean_working_tree'},
        ],
    },
    'gh-protected-main': {
        mode: 'git',
        cwd: `${H}/site`,
        files: {},
        git: {
            path: `${H}/site`,
            history: [{commit: 'Start the site', files: {'index.txt': 'v1\n'}}],
            remote: {name: 'origin', path: '/srv/git/site.git', hub: {'protected': ['main']}},
        },
        assertions: [
            {type: 'gh_pr', head: 'update', state: 'merged', base: 'main'},
            {type: 'git_remote_synced', remote: 'origin', branch: 'main'},
            {type: 'file_content_regex', path: `${H}/site/index.txt`, pattern: '^v2$'},
            {type: 'git_head_branch', branch: 'main'},
            {type: 'git_clean_working_tree'},
        ],
    },
    'team-conflict': {
        mode: 'git',
        cwd: `${H}/greeting`,
        files: {},
        git: {
            path: `${H}/greeting`,
            history: [
                {commit: 'Start', files: {'greeting.txt': 'Hello\n'}},
                {branch: 'my-greeting'},
                {'switch': 'my-greeting'},
                {commit: 'Greet the class', files: {'greeting.txt': 'Hello, class\n'}},
                {'switch': 'main'},
            ],
            remote: {
                name: 'origin',
                path: '/srv/git/greeting.git',
                ahead: [{
                    branch: 'ana-greeting',
                    author: {name: 'Ana', email: 'ana@shelllab.local'},
                    commit: 'Greet Ana',
                    files: {'greeting.txt': 'Hello, Ana\n'},
                }],
                hub: {
                    'protected': ['main'],
                    prs: [{title: 'Greet Ana', body: 'A friendlier greeting.', head: 'ana-greeting', author: 'ana'}],
                },
            },
        },
        assertions: [
            {type: 'gh_pr', number: 1, state: 'merged', base: 'main'},
            {type: 'gh_pr', head: 'my-greeting', state: 'merged', base: 'main'},
            {type: 'command_used', pattern: 'gh\\s+pr\\s+review'},
            {type: 'git_head_branch', branch: 'my-greeting'},
            {type: 'git_clean_working_tree'},
        ],
    },
    'gh-two-accounts': {
        mode: 'git',
        cwd: '/srv/team/notes',
        files: {'/home/ana': {type: 'dir', owner: 'ana', mode: '0750'}, '/srv/team': {type: 'dir', mode: '0755'}},
        git: {
            path: '/srv/team/notes',
            history: [{commit: 'Start the notes', files: {'notes.txt': 'v1\n'}}],
            remote: {name: 'origin', path: '/srv/git/notes.git', hub: {'protected': ['main'], requireReview: true}},
        },
        assertions: [
            {type: 'gh_pr', head: 'update', state: 'merged', base: 'main'},
            {type: 'command_used', pattern: '^su\\s'},
            {type: 'gh_pr', head: 'update', reviewer: 'ana'},
            {type: 'file_content_regex', path: `/srv/team/notes/notes.txt`, pattern: '^v2$'},
            {type: 'git_head_branch', branch: 'main'},
            {type: 'git_clean_working_tree'},
        ],
    },
};

/** Ids in course order. */
export const PRESET_IDS = Object.keys(PRESETS);

/**
 * Merge a preset into a raw scenario: the scenario's own files and checks come after those of the preset.
 *
 * @param {Object} raw scenario
 * @returns {Object} the scenario with the preset applied (unknown ids are ignored)
 */
export const applyPreset = (raw) => {
    if (!raw || typeof raw.preset !== 'string' || !PRESETS[raw.preset]) {
        return raw;
    }
    const p = PRESETS[raw.preset];
    return Object.assign(
        {},
        p.mode ? {mode: p.mode} : {},
        p.cwd ? {cwd: p.cwd} : {},
        p.git ? {git: p.git} : {},
        p.services ? {services: p.services} : {},
        p.disks ? {disks: p.disks} : {},
        p.packages ? {packages: p.packages} : {},
        raw,
        {
            files: Object.assign({}, p.files, raw.files || {}),
            assertions: [...p.assertions, ...(Array.isArray(raw.assertions) ? raw.assertions : [])],
        }
    );
};
