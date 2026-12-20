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
 * The key and certificate commands of OpenSSL 3.0: genrsa, genpkey, rsa, pkey, req, x509 and verify.
 *
 * @module     filter_shelllab/engine/openssl_pki-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable no-bitwise */

import {Failure, options, passArgument, newSecret, privateKey} from './openssl_io-lazy';
import {generateKey, randomBytes, privatePem, publicPem, findPublic, bitLength, inverse} from './rsa-lazy';
import {toBig} from './asn1-lazy';
import {utf8} from './sha1-lazy';
import {EXT, parseSubject, nameText, nameRfc2253, sameName, timeText, createCertificate, createRequest,
    readCertificates, readRequest, certificatePem, requestPem, certificateText, requestText, extensionsText, signedBy,
    fingerprint, isCa, subjectKey, authorityKey, caConstraint, parseExtension, serialHex, numberLines,
    exponentText} from './x509-lazy';
import {plainLines} from './builtins_text2-lazy';

const DAY = 86400;
const MIN_BITS = 512;
const MAX_BITS = 4096;
const HASHES = ['md5', 'sha1', 'sha256'];

const hashOf = (o) => HASHES.find((h) => o[h]) || 'sha256';

const modulusLine = (key) => `Modulus=${key.n.toString(16).toUpperCase()}\n`;

const sizeOf = (cmd, text) => {
    const size = Number(text);
    if (!/^\d+$/.test(text) || size < MIN_BITS || size > MAX_BITS) {
        throw new Failure(`${cmd}: ShellLab makes RSA keys of ${MIN_BITS} to ${MAX_BITS} bits, not ${text}\n`);
    }
    return size;
};

/**
 * The pass phrase that protects a new key, or null.
 *
 * @param {Object} io
 * @param {boolean} wanted is the key encrypted?
 * @param {string|undefined} passout
 * @returns {string|null}
 */
function* phraseFor(io, wanted, passout) {
    if (!wanted) {
        return null;
    }
    return passout === undefined ? yield* newSecret(io, 'Enter PEM pass phrase:', 4) : passArgument(io, passout);
}

/**
 * The genrsa command.
 *
 * @param {Object} io
 * @param {string[]} args
 * @returns {number} exit status
 */
function* genrsa(io, args) {
    const {o, operands} = options('genrsa', args, 'aes128 aes192 aes256', 'out passout');
    const size = sizeOf('genrsa', operands[0] || '2048');
    const key = generateKey(io.sh, size);
    const phrase = yield* phraseFor(io, o.aes128 || o.aes192 || o.aes256, o.passout);
    io.write(o.out, privatePem(io.sh, key, phrase), true);
    return 0;
}

/**
 * The genpkey command (RSA only).
 *
 * @param {Object} io
 * @param {string[]} args
 * @returns {number} exit status
 */
function* genpkey(io, args) {
    const {o, list} = options('genpkey', args, 'aes256', 'algorithm out pkeyopt passout pass');
    if (String(o.algorithm).toUpperCase() !== 'RSA') {
        throw new Failure('genpkey: ShellLab supports -algorithm RSA only\n');
    }
    let size = '2048';
    for (const [name, value] of list) {
        const m = name === 'pkeyopt' && /^rsa_keygen_bits:(.*)$/.exec(value);
        size = m ? m[1] : size;
    }
    const key = generateKey(io.sh, sizeOf('genpkey', size));
    const phrase = yield* phraseFor(io, o.aes256, o.pass || o.passout);
    io.write(o.out, privatePem(io.sh, key, phrase), true);
    return 0;
}

const keyDetails = (key) => {
    const part = (name, value) => `${name}:\n${numberLines(value, 4)}`;
    if (!key.d) {
        return `Public-Key: (${bitLength(key.n)} bit)\n${part('Modulus', key.n)}Exponent: ${exponentText(key.e)}\n`;
    }
    const one = BigInt(1);
    return `Private-Key: (${bitLength(key.n)} bit, 2 primes)\n${part('modulus', key.n)}` +
        `publicExponent: ${exponentText(key.e)}\n${part('privateExponent', key.d)}${part('prime1', key.p)}` +
        `${part('prime2', key.q)}${part('exponent1', key.d % (key.p - one))}${part('exponent2', key.d % (key.q - one))}` +
        part('coefficient', inverse(key.q, key.p));
};

/**
 * The rsa and pkey commands.
 *
 * @param {string} cmd
 * @param {Object} io
 * @param {string[]} args
 * @returns {number}
 */
function* keyCommand(cmd, io, args) {
    const {o} = options(cmd, args, 'pubin pubout noout text modulus check aes128 aes192 aes256 traditional',
        'in out passin passout');
    let key;
    if (o.pubin) {
        key = findPublic(io.read(o.in));
        if (!key) {
            throw new Failure(`Could not read public key from ${o.in || '<stdin>'}\n`);
        }
    } else {
        key = yield* privateKey(io, o.in, o.passin);
    }
    let out = '';
    if (o.text) {
        out += keyDetails(key);
    }
    if (o.modulus && cmd === 'rsa') {
        out += modulusLine(key);
    }
    if (o.check) {
        out += cmd === 'rsa' ? 'RSA key ok\n' : 'Key is valid\n';
    }
    if (!o.noout) {
        if (cmd === 'rsa') {
            io.err('writing RSA key\n');
        }
        const publicOnly = o.pubout || o.pubin;
        const phrase = yield* phraseFor(io, !publicOnly && (o.aes128 || o.aes192 || o.aes256), o.passout);
        out += publicOnly ? publicPem(key) : privatePem(io.sh, key, phrase);
    }
    if (o.out === undefined) {
        io.out(out);
    } else {
        io.write(o.out, out, !(o.pubout || o.pubin) && !o.noout);
    }
    return 0;
}

const QUESTIONS = [['C', 'Country Name (2 letter code) [AU]:', 'AU'],
    ['ST', 'State or Province Name (full name) [Some-State]:', 'Some-State'], ['L', 'Locality Name (eg, city) []:', ''],
    ['O', 'Organization Name (eg, company) [Internet Widgits Pty Ltd]:', 'Internet Widgits Pty Ltd'],
    ['OU', 'Organizational Unit Name (eg, section) []:', ''],
    ['CN', 'Common Name (e.g. server FQDN or YOUR name) []:', ''], ['emailAddress', 'Email Address []:', '']];

/**
 * Ask for the subject of a request, as req does without -subj.
 *
 * @param {Object} io
 * @param {boolean} request ask for the extra attributes of a request too
 * @returns {Array}
 */
function* askSubject(io, request) {
    io.err('You are about to be asked to enter information that will be incorporated\ninto your certificate request.\n' +
        'What you are about to enter is what is called a Distinguished Name or a DN.\n' +
        'There are quite a few fields but you can leave some blank\nFor some fields there will be a default value,\n' +
        'If you enter \'.\', the field will be left blank.\n-----\n');
    const subject = [];
    for (const [name, prompt, fallback] of QUESTIONS) {
        const answer = yield {prompt};
        const value = answer === '' ? fallback : answer;
        if (value !== '' && value !== '.') {
            subject.push([name, value]);
        }
    }
    if (request) {
        io.err('\nPlease enter the following \'extra\' attributes\nto be sent with your certificate request\n');
        yield {prompt: 'A challenge password []:'};
        yield {prompt: 'An optional company name []:'};
    }
    return subject;
}

// Without -utf8 req takes every byte of a value as one character, as the real program does.
const asBytes = (subject, unicode) => (unicode ? subject
    : subject.map(([name, value]) => [name, String.fromCharCode(...utf8(value))]));

const subjectOption = (value) => {
    const subject = parseSubject(value);
    if (!subject) {
        throw new Failure('req: subject name is expected to be in the format /type0=value0/type1=value1/type2=... ' +
            `where characters may be escaped by \\. This name is not in that format: '${value}'\n`);
    }
    return subject;
};

const extensionOption = (cmd, setting) => {
    const found = parseExtension(setting);
    if (!found) {
        throw new Failure(`${cmd}: ShellLab does not support the extension "${setting}"\n`);
    }
    return found;
};

const daysOption = (cmd, value, fallback) => {
    if (value === undefined) {
        return fallback;
    }
    if (!/^\d+$/.test(value) || Number(value) > 100000) {
        throw new Failure(`${cmd}: Non-positive number "${value}" for option -days\n`);
    }
    return Number(value);
};

const newSerial = (sh) => {
    const bytes = randomBytes(sh, 20);
    bytes[0] = (bytes[0] & 0x7f) | 0x40;
    return toBig(bytes);
};

const selfSigned = (sh, key, subject, days, extensions, hash) => {
    const defaults = [subjectKey(key), authorityKey(key), caConstraint(true)]
        .filter((d) => !extensions.some((e) => e.id === d.id));
    return createCertificate({serial: newSerial(sh), issuer: subject, subject, notBefore: sh.clock,
        notAfter: sh.clock + days * DAY, key, extensions: defaults.concat(extensions), signer: key, hash});
};

/**
 * The key of a new request: -key, or -newkey rsa:BITS, which also writes it.
 *
 * @param {Object} io
 * @param {Object} o options of req
 * @returns {Object}
 */
function* requestKey(io, o) {
    if (o.key !== undefined) {
        return yield* privateKey(io, o.key, o.passin);
    }
    const m = /^(?:rsa(?::(.*))?|(\d+))$/.exec(o.newkey || 'rsa');
    if (!m) {
        throw new Failure(`req: ShellLab supports -newkey rsa:BITS only, not ${o.newkey}\n`);
    }
    const key = generateKey(io.sh, sizeOf('req', m[1] || m[2] || '2048'));
    const phrase = yield* phraseFor(io, !(o.nodes || o.noenc), o.passout);
    const path = o.keyout === undefined ? 'privkey.pem' : o.keyout;
    io.write(path, privatePem(io.sh, key, phrase), true);
    io.err('-----\n');
    return key;
}

const showRequest = (io, o, list) => {
    const request = readRequest(io.read(o.in));
    if (!request) {
        throw new Failure(`Could not read certificate request from ${o.in || '<stdin>'}\nUnable to load X509 request\n`);
    }
    let out = '';
    if (o.verify) {
        if (!signedBy(request, request.key)) {
            io.err('Certificate request self-signature verify failure\n');
            return 1;
        }
        io.err('Certificate request self-signature verify OK\n');
    }
    for (const [name] of list) {
        if (name === 'text') {
            out += requestText(request);
        } else if (name === 'subject') {
            out += `subject=${nameText(request.subject)}\n`;
        } else if (name === 'pubkey') {
            out += publicPem(request.key);
        } else if (name === 'modulus') {
            out += modulusLine(request.key);
        }
    }
    io.write(o.out, o.noout ? out : out + requestPem(request.der));
    return 0;
};

/**
 * The req command.
 *
 * @param {Object} io
 * @param {string[]} args
 * @returns {number} exit status
 */
function* req(io, args) {
    const {o, list} = options('req', args, 'new x509 nodes noenc noout text subject verify pubkey modulus batch utf8 ' +
        HASHES.join(' '), 'in out key keyout newkey subj days passin passout addext');
    if (!o.new && !o.x509 && o.newkey === undefined) {
        return showRequest(io, o, list);
    }
    const extensions = list.filter(([name]) => name === 'addext').map(([, value]) => extensionOption('req', value));
    const key = o.x509 && o.in !== undefined ? null : yield* requestKey(io, o);
    if (!key) {
        throw new Failure('req: ShellLab signs a request with "openssl x509 -req"\n');
    }
    const typed = o.subj === undefined ? yield* askSubject(io, !o.x509) : subjectOption(o.subj);
    const subject = asBytes(typed, o.utf8);
    const hash = hashOf(o);
    const days = daysOption('req', o.days, 30);
    const der = o.x509 ? selfSigned(io.sh, key, subject, days, extensions, hash) : createRequest(key, subject, extensions, hash);
    const output = o.x509 ? certificatePem(der) : requestPem(der);
    let printed = '';
    if (o.text) {
        printed = o.x509 ? certificateText(readCertificates(output)[0]) : requestText(readRequest(output));
    }
    io.write(o.out, o.noout ? printed : printed + output);
    return 0;
}

const loadCertificate = (io, path) => {
    const found = readCertificates(io.read(path))[0];
    if (!found) {
        throw new Failure(`Could not read certificate from ${path || '<stdin>'}\nUnable to load certificate\n`);
    }
    return found;
};

const serialNumber = (io, o) => {
    if (o.set_serial !== undefined) {
        if (!/^(0x[0-9a-fA-F]+|\d+)$/.test(o.set_serial)) {
            throw new Failure(`x509: Bad serial number "${o.set_serial}"\n`);
        }
        return BigInt(o.set_serial);
    }
    const path = o.CAserial !== undefined ? o.CAserial : `${o.CA.replace(/\.[^./]*$/, '')}.srl`;
    let serial;
    if (io.sh.vfs.exists(path, io.sh.cwd)) {
        const text = (plainLines(io.read(path))[0] || '').trim();
        if (!/^[0-9a-fA-F]+$/.test(text)) {
            throw new Failure(`x509: Unable to read the serial number from ${path}\n`);
        }
        serial = BigInt(`0x${text}`) + BigInt(1);
    } else if (o.CAcreateserial) {
        serial = newSerial(io.sh);
    } else if (o.CAserial === undefined) {
        return newSerial(io.sh);
    } else {
        throw new Failure(`x509: Cannot open serial number file ${path}\n`);
    }
    io.write(path, `${serialHex(serial)}\n`);
    return serial;
};

const fileExtensions = (io, o) => {
    if (o.extfile === undefined) {
        return [];
    }
    let section = '';
    const wanted = o.extensions || '';
    const found = [];
    for (const raw of plainLines(io.read(o.extfile))) {
        const line = raw.replace(/#.*/, '').trim();
        const head = /^\[\s*(.*?)\s*\]$/.exec(line);
        if (head) {
            section = head[1];
        } else if (line !== '' && section === wanted) {
            found.push(extensionOption('x509', line));
        }
    }
    return found;
};

/**
 * Sign a request (x509 -req).
 *
 * @param {Object} io
 * @param {Object} o options of x509
 * @returns {Object} the new certificate
 */
function* signRequest(io, o) {
    const request = readRequest(io.read(o.in));
    if (!request) {
        throw new Failure(`Could not read certificate request from ${o.in || '<stdin>'}\n`);
    }
    if (!signedBy(request, request.key)) {
        throw new Failure('Certificate request self-signature did not match the contents\n');
    }
    io.err(`Certificate request self-signature ok\nsubject=${nameText(request.subject)}\n`);
    const own = o.signkey !== undefined ? o.signkey : o.key;
    if (o.CA === undefined && own === undefined) {
        throw new Failure('x509: We need a private key to sign with\n');
    }
    const ca = o.CA === undefined ? null : loadCertificate(io, o.CA);
    const signer = ca ? yield* privateKey(io, o.CAkey !== undefined ? o.CAkey : o.CA, o.passin)
        : yield* privateKey(io, own, o.passin);
    if (ca && ca.key.n !== signer.n) {
        throw new Failure('CA certificate and CA private key do not match\n');
    }
    const extensions = fileExtensions(io, o);
    if (extensions.length) {
        extensions.push(subjectKey(request.key));
        if (signer.n !== request.key.n) {
            extensions.push(authorityKey(signer));
        }
    }
    const der = createCertificate({
        serial: ca || o.set_serial !== undefined ? serialNumber(io, o) : newSerial(io.sh),
        issuer: ca ? ca.subject : request.subject, subject: request.subject, notBefore: io.sh.clock,
        notAfter: io.sh.clock + daysOption('x509', o.days, 30) * DAY, key: request.key, extensions, signer, hash: hashOf(o),
    });
    return readCertificates(certificatePem(der))[0];
}

const namedExtensions = (cert, names) => {
    const ids = {subjectAltName: EXT.san, basicConstraints: EXT.basic, keyUsage: EXT.usage,
        subjectKeyIdentifier: EXT.ski, authorityKeyIdentifier: EXT.aki};
    const wanted = names.split(',').map((n) => ids[n.trim()]);
    const found = cert.extensions.filter((e) => wanted.includes(e.id));
    return found.length ? extensionsText(found, 0) : 'No extensions in certificate\n';
};

const certificateItem = (cert, name, value, o) => {
    const rfc = String(o.nameopt || '').toLowerCase() === 'rfc2253';
    const named = (entries) => (rfc ? nameRfc2253(entries) : nameText(entries));
    switch (name) {
        case 'text': return certificateText(cert);
        case 'subject': return `subject=${named(cert.subject)}\n`;
        case 'issuer': return `issuer=${named(cert.issuer)}\n`;
        case 'startdate': return `notBefore=${timeText(cert.notBefore)}\n`;
        case 'enddate': return `notAfter=${timeText(cert.notAfter)}\n`;
        case 'dates': return `notBefore=${timeText(cert.notBefore)}\nnotAfter=${timeText(cert.notAfter)}\n`;
        case 'serial': return `serial=${serialHex(cert.serial)}\n`;
        case 'pubkey': return publicPem(cert.key);
        case 'modulus': return modulusLine(cert.key);
        case 'ext': return namedExtensions(cert, value);
        case 'fingerprint': {
            const hash = hashOf(o) === 'sha256' && !o.sha256 ? 'sha1' : hashOf(o);
            const label = o[hash] ? hash : 'SHA1';
            return `${label} Fingerprint=${fingerprint(cert.der, hash)}\n`;
        }
        default: return '';
    }
};

/**
 * The x509 command.
 *
 * @param {Object} io
 * @param {string[]} args
 * @returns {number} exit status
 */
function* x509(io, args) {
    const {o, list} = options('x509', args, 'req noout text subject issuer startdate enddate dates serial pubkey modulus ' +
        'fingerprint CAcreateserial ' + HASHES.join(' '), 'in out CA CAkey CAserial set_serial days extfile extensions ' +
        'signkey key passin checkend nameopt ext inform outform');
    const cert = o.req ? yield* signRequest(io, o) : loadCertificate(io, o.in);
    let out = '';
    let status = 0;
    for (const [name, value] of list) {
        out += certificateItem(cert, name, value, o);
        if (name === 'checkend') {
            const expires = io.sh.clock + Number(value) > cert.notAfter;
            out += `Certificate will ${expires ? '' : 'not '}expire\n`;
            status = expires ? 1 : 0;
        }
    }
    io.write(o.out, o.noout || o.checkend !== undefined ? out : out + certificatePem(cert.der));
    return status;
}

export const PROBLEMS = {'7': 'certificate signature failure', '9': 'certificate is not yet valid', '10': 'certificate has expired',
    '18': 'self-signed certificate', '19': 'self-signed certificate in certificate chain',
    '20': 'unable to get local issuer certificate', '79': 'invalid CA certificate'};

/**
 * Follow the chain of a certificate to a trusted self-signed one.
 *
 * @param {Object} cert
 * @param {Object[]} trusted
 * @param {Object[]} others
 * @param {number} now
 * @returns {{error: number, depth: number, subject: Array}[]} the problems; only expiry does not end the check
 */
export const checkChain = (cert, trusted, others, now) => {
    const known = trusted.concat(others);
    const chain = [cert];
    const problem = (error, depth) => ({error, depth, subject: chain[depth].subject});
    let current = cert;
    const issuers = (child) => known.filter((c) => sameName(c.subject, child.issuer) && !chain.includes(c));
    const signerOf = (child, candidates) => candidates.find((c) => signedBy(child, c.key));
    while (!(sameName(current.subject, current.issuer) && signedBy(current, current.key))) {
        const depth = chain.length - 1;
        const named = issuers(current);
        const issuer = signerOf(current, named);
        if (!issuer) {
            return [problem(named.length ? 7 : 20, depth)];
        }
        chain.push(issuer);
        current = issuer;
    }
    const top = chain.length - 1;
    if (!trusted.some((c) => c.body.raw.join() === current.body.raw.join())) {
        return [problem(top ? 19 : 18, top)];
    }
    const found = [];
    for (let depth = top; depth >= 0; depth--) {
        const c = chain[depth];
        if (depth > 0 && !isCa(c) && !(depth === top && c.version === 1)) {
            return found.concat(problem(79, depth));
        }
        if (now !== null && now < c.notBefore) {
            return found.concat(problem(9, depth));
        }
        if (now !== null && now > c.notAfter) {
            found.push(problem(10, depth));
        }
    }
    return found;
};

/**
 * The verify command.
 *
 * @param {Object} io
 * @param {string[]} args
 * @returns {number} exit status
 */
function* verifyCommand(io, args) {
    const {o, list, operands} = options('verify', args, 'no_check_time', 'CAfile untrusted attime');
    const bundle = (path) => readCertificates(io.read(path, (p, reason) => `Error loading file ${p}\n${reason}\n`));
    const trusted = o.CAfile === undefined ? [] : bundle(o.CAfile);
    const others = [].concat(...list.filter(([name]) => name === 'untrusted').map(([, path]) => bundle(path)));
    const now = o.attime === undefined ? io.sh.clock : Number(o.attime);
    let status = 0;
    for (const path of operands.length ? operands : [undefined]) {
        const name = path === undefined ? 'stdin' : path;
        const cert = loadCertificate(io, path);
        const found = checkChain(cert, trusted, others, o.no_check_time ? null : now);
        if (found.length) {
            const lines = found.map((p) => `${nameText(p.subject)}\nerror ${p.error} at ${p.depth} depth lookup: ` +
                `${PROBLEMS[p.error]}\n`);
            io.err(`${lines.join('')}error ${name}: verification failed\n`);
            status = 2;
        } else {
            io.out(`${name}: OK\n`);
        }
    }
    yield* [];
    return status;
}

export const pkiCommands = {
    genrsa, genpkey, req, x509, verify: verifyCommand,
    rsa: (io, args) => keyCommand('rsa', io, args),
    pkey: (io, args) => keyCommand('pkey', io, args),
};
