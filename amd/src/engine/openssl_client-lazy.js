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
 * openssl s_client against the simulated services of the machine. The certificates and their verification are real;
 * the TLS session itself is not simulated, so the lines about it are fixed and no data can be exchanged.
 *
 * @module     filter_shelllab/engine/openssl_client-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {Failure, options} from './openssl_io-lazy';
import {readCertificates, certificatePem, nameText, sameName, signedBy, timeText, EXT, isCa} from './x509-lazy';
import {checkChain, PROBLEMS} from './openssl_pki-lazy';
import {parse} from './asn1-lazy';
import {bitLength} from './rsa-lazy';

const ID = '40E7B1A2D47F0000';
const SIGNATURE_NAMES = {md5: 'RSA-MD5', sha1: 'RSA-SHA1', sha256: 'RSA-SHA256'};
const EXTRA = {'21': 'unable to verify the first certificate', '62': 'hostname mismatch'};
const reason = (code) => EXTRA[code] || PROBLEMS[code];

const TAIL = 'Secure Renegotiation IS NOT supported\nCompression: NONE\nExpansion: NONE\nNo ALPN negotiated\n' +
    'Early data was not sent\n';

/**
 * The certificates from the one of the server up to its issuers, as far as they are known.
 *
 * @param {Object} leaf
 * @param {Object[]} known
 * @returns {Object[]}
 */
const path = (leaf, known) => {
    const chain = [leaf];
    let current = leaf;
    while (!sameName(current.subject, current.issuer)) {
        const child = current;
        current = known.find((c) => sameName(c.subject, child.issuer) && !chain.includes(c) && signedBy(child, c.key));
        if (!current) {
            break;
        }
        chain.push(current);
    }
    return chain;
};

const names = (cert) => {
    const alternative = cert.extensions.find((e) => e.id === EXT.san);
    if (alternative) {
        return parse(alternative.value).children.filter((n) => n.tag === 0x82).map((n) => new TextDecoder().decode(n.body));
    }
    return cert.subject.filter(([name]) => name === 'CN').map(([, value]) => value);
};

// Does a certificate stand for a host name? A wildcard covers one label.
const covers = (cert, host) => names(cert).some((n) => {
    const name = n.toLowerCase();
    const wanted = host.toLowerCase();
    return name === wanted || (name.startsWith('*.') && wanted.slice(wanted.indexOf('.')) === name.slice(1));
});

/**
 * Verify what the server sent.
 *
 * @param {Object[]} sent chain of the server
 * @param {Object[]} trusted
 * @param {string|undefined} host of -verify_hostname
 * @param {number} now
 * @returns {{path: Object[], early: Array, late: Array, code: number}} early errors are reported before the walk
 * through the chain, late ones (dates) at their certificate
 */
const verification = (sent, trusted, host, now) => {
    const chain = path(sent[0], trusted.concat(sent.slice(1)));
    const found = checkChain(sent[0], trusted, sent.slice(1), now);
    const dated = (p) => p.error === 9 || p.error === 10;
    const early = found.filter((p) => !dated(p)).map((p) => ({code: p.error, depth: p.depth}));
    if (early.length && early[0].code === 20 && early[0].depth === 0) {
        early.push({code: 21, depth: 0});
    }
    if (host !== undefined && !covers(sent[0], host)) {
        early.push({code: 62, depth: 0});
    }
    const late = found.filter(dated).map((p) => ({code: p.error, depth: p.depth}));
    // Errors of the issuers do not stop a check of the dates.
    if (early.length && !isCa(chain[chain.length - 1]) && sent[0].notAfter < now) {
        late.push({code: 10, depth: 0});
    }
    const all = early.concat(late);
    return {path: chain, early, late, code: all.length ? all[all.length - 1].code : 0};
};

const depthLine = (check, depth) => `depth=${depth} ${nameText(check.path[depth].subject)}\n`;

const dateLine = (cert, code) => (code === 9 ? `notBefore=${timeText(cert.notBefore)}\n` : `notAfter=${timeText(cert.notAfter)}\n`);

// The lines of the verification callback; -brief shows the errors only.
const callbackLines = (check, brief) => {
    const done = brief ? '' : 'verify return:1\n';
    let text = '';
    for (const e of check.early) {
        text += `${depthLine(check, e.depth)}verify error:num=${e.code}:${reason(e.code)}\n${done}`;
    }
    for (let depth = check.path.length - 1; depth >= 0; depth--) {
        const late = check.late.find((e) => e.depth === depth);
        if (late) {
            const when = dateLine(check.path[depth], late.code);
            text += `${depthLine(check, depth)}verify error:num=${late.code}:${reason(late.code)}\n${when}${done}`;
            text += brief ? when : `${depthLine(check, depth)}${when}${done}`;
        } else if (!brief) {
            text += `${depthLine(check, depth)}${done}`;
        }
    }
    return text;
};

const chainText = (sent, show) => `---\nCertificate chain\n${sent.map((c, i) => ` ${i} s:${nameText(c.subject)}\n` +
    `   i:${nameText(c.issuer)}\n   a:PKEY: rsaEncryption, ${bitLength(c.key.n)} (bit); sigalg: ${SIGNATURE_NAMES[c.hash]}\n` +
    `   v:NotBefore: ${timeText(c.notBefore)}; NotAfter: ${timeText(c.notAfter)}\n` +
    `${show ? certificatePem(c.der) : ''}`).join('')}---\n`;

const result = (check) => (check.code ? `Verification error: ${reason(check.code)}\n` : 'Verification: OK\n');

const returnCode = (check) => `Verify return code: ${check.code} (${check.code ? reason(check.code) : 'ok'})\n`;

const volume = (sent) => sent.reduce((n, c) => n + c.der.length, 545);

/**
 * The report of a finished handshake.
 *
 * @param {Object[]} sent
 * @param {Object} check
 * @param {Object} o options
 * @returns {string}
 */
const report = (sent, check, o) => {
    const leaf = sent[0];
    const peer = check.code === 0 && o.verify_hostname !== undefined ? `Verified peername: ${o.verify_hostname}\n` : '';
    return `CONNECTED(00000003)\n${chainText(sent, o.showcerts)}Server certificate\n${certificatePem(leaf.der)}` +
        `subject=${nameText(leaf.subject)}\nissuer=${nameText(leaf.issuer)}\n---\nNo client certificate CA names sent\n` +
        'Peer signing digest: SHA256\nPeer signature type: RSA-PSS\nServer Temp Key: X25519, 253 bits\n---\n' +
        `SSL handshake has read ${volume(sent)} bytes and written 373 bytes\n${result(check)}${peer}---\n` +
        `New, TLSv1.3, Cipher is TLS_AES_256_GCM_SHA384\nServer public key is ${bitLength(leaf.key.n)} bit\n${TAIL}` +
        `${returnCode(check)}---\n`;
};

const briefReport = (sent, check, o) => 'CONNECTION ESTABLISHED\nProtocol version: TLSv1.3\n' +
    `Ciphersuite: TLS_AES_256_GCM_SHA384\nPeer certificate: ${nameText(sent[0].subject)}\nHash used: SHA256\n` +
    `Signature type: RSA-PSS\n${result(check)}` +
    `${check.code === 0 && o.verify_hostname !== undefined ? `Verified peername: ${o.verify_hostname}\n` : ''}` +
    'Server Temp Key: X25519, 253 bits\n';

// The report of -verify_return_error: the handshake stops at the first error.
const refused = (sent, check) => `CONNECTED(00000003)\n${chainText(sent, false)}no peer certificate available\n---\n` +
    'No client certificate CA names sent\nServer Temp Key: X25519, 253 bits\n---\n' +
    `SSL handshake has read ${volume(sent) - 360} bytes and written 300 bytes\n${result(check)}---\n` +
    `New, TLSv1.3, Cipher is TLS_AES_256_GCM_SHA384\n${TAIL}${returnCode(check)}---\n`;

const PLAIN = 'CONNECTED(00000003)\n---\nno peer certificate available\n---\nNo client certificate CA names sent\n---\n' +
    `SSL handshake has read 5 bytes and written 293 bytes\nVerification: OK\n---\nNew, (NONE), Cipher is (NONE)\n${TAIL}` +
    'Verify return code: 0 (ok)\n---\n';

const connectError = (code, lines) => new Failure(`${lines.map((l) => `${ID}:error:${l}\n`).join('')}connect:errno=${code}\n`);

/**
 * What listens at an address of this machine.
 *
 * @param {Object} sh
 * @param {string} target host:port
 * @returns {{port: number, chain: Array|null}}
 */
const connection = (sh, target) => {
    const m = /^(.*):(\d+)$/.exec(target);
    const host = m ? m[1].replace(/^\[(.*)\]$/, '$1') : target;
    const port = m ? Number(m[2]) : 4433;
    const local = ['', 'localhost', '127.0.0.1', '127.0.1.1', '::1', sh.hostname].includes(host);
    if (!local && !/^[\d.]+$/.test(host)) {
        throw connectError(2, ['10080002:BIO routines:BIO_lookup_ex:system lib:../crypto/bio/bio_addr.c:738:' +
            'Name or service not known']);
    }
    const found = local ? sh.services.listener(port) : null;
    if (!found) {
        throw connectError(111, [
            '8000006F:system library:BIO_connect:Connection refused:../crypto/bio/bio_sock2.c:114:calling connect()',
            '10000067:BIO routines:BIO_connect:connect error:../crypto/bio/bio_sock2.c:116:']);
    }
    return found;
};

const authorities = (io, file) => (file === undefined ? [] : readCertificates(io.read(file, (p) => [
    `80000002:system library:BIO_new_file:No such file or directory:../crypto/bio/bss_file.c:67:calling fopen(${p}, r)`,
    '10000080:BIO routines:BIO_new_file:no such file:../crypto/bio/bss_file.c:75:',
    '05880002:x509 certificate routines:X509_load_cert_crl_file_ex:system lib:../crypto/x509/by_file.c:228:',
].map((l) => `${ID}:error:${l}\n`).join(''))));

/**
 * The s_client command.
 *
 * @param {Object} io
 * @param {string[]} args
 * @returns {number} exit status
 */
export function* sClient(io, args) {
    const {o, operands} = options('s_client', args, 'showcerts brief quiet verify_return_error noservername',
        'connect servername CAfile verify_hostname');
    const trusted = authorities(io, o.CAfile);
    const server = connection(io.sh, o.connect === undefined ? operands[0] || 'localhost:4433' : o.connect);
    yield* [];
    if (!server.chain) {
        io.err(`${ID}:error:0A00010B:SSL routines:ssl3_get_record:wrong version number:../ssl/record/ssl3_record.c:354:\n`);
        io.out(o.brief || o.quiet ? '' : PLAIN);
        return 1;
    }
    const check = verification(server.chain, trusted, o.verify_hostname, io.sh.clock);
    const silent = o.brief || o.quiet;
    if (o.servername === undefined) {
        io.err('Can\'t use SSL_get_servername\n');
    }
    if (o.verify_return_error && check.code) {
        const first = Object.assign({}, check, {early: check.early.slice(0, 1), late: [], path: check.path});
        first.code = check.early.length ? check.early[0].code : check.code;
        const at = check.early[0] || check.late[0];
        io.err(`${depthLine(check, at.depth)}verify error:num=${first.code}:${reason(first.code)}\n` +
            `${ID}:error:0A000086:SSL routines:tls_post_process_server_certificate:certificate verify failed:` +
            '../ssl/statem/statem_clnt.c:1889:\n');
        io.out(silent ? '' : refused(server.chain, first));
        return 1;
    }
    io.err(callbackLines(check, o.brief));
    if (o.brief) {
        io.err(briefReport(server.chain, check, o));
    } else if (!o.quiet) {
        io.out(report(server.chain, check, o));
    }
    if (!o.quiet) {
        io.err('DONE\n');
    }
    return 0;
}
