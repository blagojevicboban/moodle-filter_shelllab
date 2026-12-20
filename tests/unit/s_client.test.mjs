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
 * openssl s_client against the simulated nginx.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {Shell} from '../../amd/src/engine/shell-lazy.js';
import {serverBlocks} from '../../amd/src/engine/tls-lazy.js';

const run = (sh, ...lines) => lines.map((l) => sh.run(l)).pop();
const CONF = 'events {\\n}\\nhttp {\\n  server {\\n    listen 443 ssl;\\n    ssl_certificate s.crt;\\n' +
    '    ssl_certificate_key s.key;\\n  }\\n  server {\\n    listen 80;\\n  }\\n}\\n';
const QUIET = 'openssl s_client -connect localhost:443 < /dev/null';

const machine = (days = 90) => {
    const sh = new Shell();
    const r = run(sh, 'openssl req -x509 -newkey rsa:2048 -nodes -keyout ca.key -out ca.crt -days 365 -subj "/CN=Lab CA"',
        'openssl req -new -newkey rsa:2048 -nodes -keyout s.key -out s.csr -subj "/CN=lab01"',
        'echo "subjectAltName=DNS:lab01,DNS:*.lab.local" > ext',
        `openssl x509 -req -in s.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out s.crt -days ${days} -extfile ext`,
        'sudo mkdir -p /etc/nginx', 'sudo cp s.crt s.key /etc/nginx/', `printf '${CONF}' | sudo tee /etc/nginx/nginx.conf`,
        'sudo systemctl start nginx');
    assert.equal(r.code, 0, r.err);
    return sh;
};

test('nginx configuration: server blocks, ports and certificates', () => {
    const [first] = serverBlocks('http { server { listen [::]:8443 ssl; # no\n ssl_certificate "a b"; } }');
    assert.deepEqual([first.listen[0].port, first.listen[0].ssl, first.certificate], [8443, true, 'a b']);
});

test('s_client: the chain is verified against -CAfile and the host name', () => {
    const sh = machine();
    assert.match(run(sh, QUIET).out, /Verify return code: 21 /);
    assert.match(run(sh, `${QUIET} -CAfile ca.crt`).out, /Verify return code: 0 \(ok\)/);
    assert.match(run(sh, `${QUIET} -CAfile ca.crt -verify_hostname web.lab.local`).out, /Verified peername: web.lab.local/);
    assert.match(run(sh, `${QUIET} -CAfile ca.crt -verify_hostname lab.local`).out, /hostname mismatch/);
    const refused = run(sh, `${QUIET} -verify_return_error`);
    assert.equal(refused.code, 1);
    assert.match(refused.out, /no peer certificate available/);
});

test('s_client: the full chain of an unknown authority and an expired certificate', () => {
    const sh = machine(0);
    assert.match(run(sh, `${QUIET} -CAfile ca.crt`).err, /num=10:certificate has expired\nnotAfter=/);
    run(sh, 'cat s.crt ca.crt | sudo tee /etc/nginx/s.crt', 'sudo systemctl reload nginx');
    assert.match(run(sh, QUIET).err, /depth=1 CN = Lab CA\nverify error:num=19:/);
});

test('s_client: refused connections, plain ports and a configuration nginx rejects', () => {
    const sh = machine();
    assert.match(run(sh, 'openssl s_client -connect localhost:8443').err, /errno=111/);
    assert.match(run(sh, 'openssl s_client -connect example.org:443').err, /errno=2/);
    assert.match(run(sh, 'openssl s_client -connect localhost:80').err, /wrong version number/);
    run(sh, 'sudo cp ca.key /etc/nginx/s.key');
    assert.match(run(sh, 'sudo nginx -t').err, /key values mismatch/);
    assert.equal(run(sh, 'sudo systemctl reload nginx').code, 1);
    // The running server keeps the configuration it has read.
    assert.match(run(sh, `${QUIET} -CAfile ca.crt`).out, /return code: 0/);
    run(sh, 'sudo systemctl restart nginx');
    assert.match(run(sh, QUIET).err, /Connection refused/);
});
