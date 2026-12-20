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
 * What the simulated nginx listens on: its server blocks, and the certificates and keys of the HTTPS ones.
 *
 * @module     filter_shelllab/engine/tls-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {readCertificates} from './x509-lazy';
import {findPrivate} from './rsa-lazy';

const TOKENS = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|#.*|[{};]|[^\s{};"'#]+/g;

/**
 * The server blocks of a configuration that passed the syntax check.
 *
 * @param {string} text
 * @returns {Array<{listen: Array<{port: number, ssl: boolean, line: number}>, certificate: string|null, key: string|null}>}
 */
export const serverBlocks = (text) => {
    const servers = [];
    const open = [];
    let words = [];
    let server = null;
    const directive = (line) => {
        if (!server) {
            return;
        }
        const [name, ...args] = words;
        if (name === 'listen' && args.length) {
            const port = /(?:^|:)(\d+)$/.exec(args[0]);
            server.listen.push({port: port ? Number(port[1]) : 80, ssl: args.includes('ssl'), line});
        } else if (name === 'ssl_certificate') {
            server.certificate = args[0] || null;
        } else if (name === 'ssl_certificate_key') {
            server.key = args[0] || null;
        }
    };
    String(text).split('\n').forEach((content, i) => {
        for (const token of content.match(TOKENS) || []) {
            if (token[0] === '#') {
                return;
            }
            if (token === '{') {
                open.push(words[0]);
                if (words[0] === 'server') {
                    server = {listen: [], certificate: null, key: null};
                    servers.push(server);
                }
                words = [];
            } else if (token === '}') {
                if (open.pop() === 'server') {
                    server = null;
                }
            } else if (token === ';') {
                directive(i + 1);
                words = [];
            } else {
                words.push(token.replace(/^(["'])(.*)\1$/, '$2'));
            }
        }
    });
    return servers;
};

const missing = (path) => `BIO_new_file() failed (SSL: error:80000002:system library::No such file or directory:` +
    `calling fopen(${path}, r) error:10000080:BIO routines::no such file)`;

// The certificate chain and key of a server block, or the reason nginx gives.
const credentials = (read, server) => {
    const full = (path) => (path.startsWith('/') ? path : `/etc/nginx/${path}`);
    const certificate = full(server.certificate);
    const key = full(server.key);
    const pem = read(certificate);
    if (pem === null) {
        return {error: `cannot load certificate "${certificate}": ${missing(certificate)}`};
    }
    const chain = readCertificates(pem);
    if (!chain.length) {
        return {error: `cannot load certificate "${certificate}": PEM_read_bio_X509_AUX() failed ` +
            '(SSL: error:0480006C:PEM routines::no start line:Expecting: TRUSTED CERTIFICATE)'};
    }
    const secret = read(key);
    if (secret === null) {
        return {error: `cannot load certificate key "${key}": ${missing(key)}`};
    }
    const found = findPrivate(secret).key;
    if (!found) {
        return {error: `cannot load certificate key "${key}": PEM_read_bio_PrivateKey() failed ` +
            '(SSL: error:1E08010C:DECODER routines::unsupported)'};
    }
    if (found.n !== chain[0].key.n) {
        return {error: `SSL_CTX_use_PrivateKey("${key}") failed ` +
            '(SSL: error:05800074:x509 certificate routines::key values mismatch)'};
    }
    return {chain};
};

/**
 * The ports of a configuration with the certificate chains of the HTTPS ones, or why nginx refuses it.
 *
 * @param {string} text of the configuration
 * @param {Function} read (path) => content of a file, or null
 * @returns {{listeners: Array<{port: number, chain: Array|null}>}|{error: {message: string, line: number|null}}}
 */
export const listeners = (text, read) => {
    const found = [];
    for (const server of serverBlocks(text)) {
        const secure = server.listen.find((l) => l.ssl);
        let chain = null;
        if (secure) {
            if (server.certificate === null || server.key === null) {
                const name = server.certificate === null ? 'ssl_certificate' : 'ssl_certificate_key';
                return {error: {message: `no "${name}" is defined for the "listen ... ssl" directive`, line: secure.line}};
            }
            const loaded = credentials(read, server);
            if (loaded.error) {
                return {error: {message: loaded.error, line: null}};
            }
            chain = loaded.chain;
        }
        server.listen.forEach((l) => found.push({port: l.port, chain: l.ssl ? chain : null}));
    }
    return {listeners: found};
};
