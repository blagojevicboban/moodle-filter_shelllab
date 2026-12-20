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
 * X.509 certificates and certificate requests as OpenSSL 3.0 writes and prints them (RSA only).
 *
 * @module     filter_shelllab/engine/x509-lazy
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* eslint-disable no-bitwise */

import {concatBytes, utf8, hexToBytes} from './sha1-lazy';
import {digestBytes} from './digest-lazy';
import {TAG, tlv, seq, set, nul, octets, bits, integer, text, oid, oidText, parse, pem, pemBlocks, bigBytes,
    toBig} from './asn1-lazy';
import {publicDer, publicBits, publicFromNode, bitLength, sign, verify} from './rsa-lazy';

const ATTRIBUTES = [
    ['C', '2.5.4.6', TAG.PRINTABLE], ['ST', '2.5.4.8'], ['L', '2.5.4.7'], ['street', '2.5.4.9'], ['O', '2.5.4.10'],
    ['OU', '2.5.4.11'], ['CN', '2.5.4.3'], ['SN', '2.5.4.4'], ['GN', '2.5.4.42'], ['title', '2.5.4.12'],
    ['serialNumber', '2.5.4.5', TAG.PRINTABLE], ['emailAddress', '1.2.840.113549.1.9.1', TAG.IA5],
];
const LONG_NAMES = {countryName: 'C', stateOrProvinceName: 'ST', localityName: 'L', organizationName: 'O',
    organizationalUnitName: 'OU', commonName: 'CN', surname: 'SN', givenName: 'GN'};

const SIGNATURES = {md5: '1.2.840.113549.1.1.4', sha1: '1.2.840.113549.1.1.5', sha256: '1.2.840.113549.1.1.11'};
const SIGNATURE_NAMES = {md5: 'md5WithRSAEncryption', sha1: 'sha1WithRSAEncryption', sha256: 'sha256WithRSAEncryption'};
const OID_EXTENSION_REQUEST = '1.2.840.113549.1.9.14';

export const EXT = {ski: '2.5.29.14', usage: '2.5.29.15', san: '2.5.29.17', basic: '2.5.29.19', aki: '2.5.29.35'};
const EXT_TITLES = {
    [EXT.ski]: 'X509v3 Subject Key Identifier', [EXT.usage]: 'X509v3 Key Usage',
    [EXT.san]: 'X509v3 Subject Alternative Name', [EXT.basic]: 'X509v3 Basic Constraints',
    [EXT.aki]: 'X509v3 Authority Key Identifier',
};
const USAGES = [['digitalSignature', 'Digital Signature'], ['nonRepudiation', 'Non Repudiation'],
    ['keyEncipherment', 'Key Encipherment'], ['dataEncipherment', 'Data Encipherment'], ['keyAgreement', 'Key Agreement'],
    ['keyCertSign', 'Certificate Sign'], ['cRLSign', 'CRL Sign']];

/**
 * The entries of a "/C=RS/CN=name" subject, or null when it is not in that form.
 *
 * @param {string} subject
 * @returns {Array|null} [short name, value] pairs
 */
export const parseSubject = (subject) => {
    if (!subject.startsWith('/')) {
        return null;
    }
    const entries = [];
    for (const part of subject.slice(1).match(/(?:\\.|[^/\\])+/g) || []) {
        const m = /^([^=]+)=(.*)$/.exec(part);
        if (!m) {
            return null;
        }
        const name = LONG_NAMES[m[1]] || m[1];
        if (m[2] !== '' && ATTRIBUTES.some((a) => a[0] === name)) {
            entries.push([name, m[2].replace(/\\(.)/g, '$1')]);
        }
    }
    return entries;
};

const nameDer = (entries) => seq(...entries.map(([name, value]) => {
    const [, id, tag = TAG.UTF8] = ATTRIBUTES.find((a) => a[0] === name);
    return set(seq(oid(id), text(tag, value)));
}));

const decode = (bytes) => new TextDecoder().decode(bytes);

const readName = (node) => node.children.map((rdn) => {
    const [id, value] = rdn.children[0].children;
    const dotted = oidText(id.body);
    const known = ATTRIBUTES.find((a) => a[1] === dotted);
    return [known ? known[0] : dotted, decode(value.body)];
});

// OpenSSL prints control characters and every byte of a non-ASCII character as \XX, and escapes some characters.
const printed = (value, special) => Array.from(utf8(value), (b) => {
    if (b < 32 || b > 126) {
        return `\\${b.toString(16).toUpperCase().padStart(2, '0')}`;
    }
    const c = String.fromCharCode(b);
    return special.includes(c) ? `\\${c}` : c;
}).join('');

const quoted = (value) => {
    const text = printed(value, '"\\');
    return /[,+"<>;]|^[ #]| $/.test(value) ? `"${text}"` : text;
};

export const nameText = (entries) => entries.map(([n, v]) => `${n} = ${quoted(v)}`).join(', ');

export const nameRfc2253 = (entries) => entries.slice().reverse()
    .map(([n, v]) => `${n}=${printed(v, ',+"\\<>;')}`).join(',');

export const sameName = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const two = (n) => String(n).padStart(2, '0');

const timeDer = (seconds) => {
    const d = new Date(seconds * 1000);
    const year = d.getUTCFullYear();
    const rest = [d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()].map(two).join('');
    return year < 2050 ? text(TAG.UTCTIME, `${two(year % 100)}${rest}Z`) : text(TAG.TIME, `${year}${rest}Z`);
};

const readTime = (node) => {
    const s = decode(node.body);
    const digits = node.tag === TAG.UTCTIME ? `${Number(s.slice(0, 2)) < 50 ? 20 : 19}${s}` : s;
    const [, y, mo, d, h, mi, se] = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)/.exec(digits).map(Number);
    return Date.UTC(y, mo - 1, d, h, mi, se) / 1000;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const timeText = (seconds) => {
    const d = new Date(seconds * 1000);
    const clock = [d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()].map(two).join(':');
    return `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, ' ')} ${clock} ${d.getUTCFullYear()} GMT`;
};

const keyIdentifier = (key) => digestBytes('sha1', publicBits(key));

const extension = (id, value, critical = false) => ({id, critical, value});

const extensionDer = (e) => seq(oid(e.id), ...(e.critical ? [tlv(TAG.BOOLEAN, new Uint8Array([255]))] : []), octets(e.value));

const readExtension = (node) => {
    const parts = node.children;
    return {id: oidText(parts[0].body), critical: parts.length === 3 && parts[1].body[0] !== 0,
        value: parts[parts.length - 1].body};
};

export const subjectKey = (key) => extension(EXT.ski, octets(keyIdentifier(key)));

export const authorityKey = (key) => extension(EXT.aki, seq(tlv(0x80, keyIdentifier(key))));

export const caConstraint = (ca) => extension(EXT.basic, ca ? seq(tlv(TAG.BOOLEAN, new Uint8Array([255]))) : seq(), true);

const ipBytes = (value) => {
    const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(value);
    const parts = m ? m.slice(1).map(Number) : [];
    return parts.length && parts.every((n) => n < 256) ? new Uint8Array(parts) : null;
};

const altName = (item) => {
    const m = /^(DNS|IP|email|URI)(?:\.\d+)?\s*:\s*(.+)$/.exec(item);
    if (!m) {
        return null;
    }
    if (m[1] === 'IP') {
        const address = ipBytes(m[2]);
        return address ? tlv(0x87, address) : null;
    }
    return tlv({DNS: 0x82, email: 0x81, URI: 0x86}[m[1]], utf8(m[2]));
};

/**
 * An extension from a "name = value" setting of -addext or of an extension file, or null when it is not supported.
 *
 * @param {string} setting
 * @returns {Object|null}
 */
export const parseExtension = (setting) => {
    const m = /^\s*([A-Za-z0-9]+)\s*=\s*(.*?)\s*$/.exec(setting);
    if (!m) {
        return null;
    }
    const items = m[2].split(',').map((s) => s.trim()).filter((s) => s !== '');
    const critical = items[0] === 'critical';
    if (critical) {
        items.shift();
    }
    if (m[1] === 'subjectAltName') {
        const names = items.map(altName);
        return names.length && names.every((n) => n) ? extension(EXT.san, seq(...names), critical) : null;
    }
    if (m[1] === 'basicConstraints') {
        const ca = /^CA\s*:\s*(true|false)$/i.exec(items[0] || '');
        return ca ? Object.assign(caConstraint(ca[1].toLowerCase() === 'true'), {critical}) : null;
    }
    if (m[1] === 'keyUsage') {
        let flags = 0;
        let last = -1;
        for (const item of items) {
            const at = [0, 1, 2, 3, 4, 5, 6].find((i) => USAGES[i][0] === item);
            if (at === undefined) {
                return null;
            }
            flags |= 0x80 >> at;
            last = Math.max(last, at);
        }
        return last < 0 ? null : extension(EXT.usage, tlv(TAG.BITS, new Uint8Array([7 - last, flags])), critical);
    }
    return null;
};

const signed = (body, key, hash) => seq(body, seq(oid(SIGNATURES[hash]), nul()), bits(sign(key, hash, body)));

/**
 * The DER of a new certificate; it is version 3 when it has extensions.
 *
 * @param {Object} c serial, issuer, subject, notBefore, notAfter, key (public), extensions, signer (private), hash
 * @returns {Uint8Array}
 */
export const createCertificate = (c) => {
    const version = c.extensions.length ? [tlv(0xa0, integer(2))] : [];
    const extensions = c.extensions.length ? [tlv(0xa3, seq(...c.extensions.map(extensionDer)))] : [];
    const body = seq(...version, integer(c.serial), seq(oid(SIGNATURES[c.hash]), nul()), nameDer(c.issuer),
        seq(timeDer(c.notBefore), timeDer(c.notAfter)), nameDer(c.subject), publicDer(c.key), ...extensions);
    return signed(body, c.signer, c.hash);
};

/**
 * The DER of a new certificate request.
 *
 * @param {Object} key private
 * @param {Array} subject
 * @param {Object[]} extensions
 * @param {string} hash
 * @returns {Uint8Array}
 */
export const createRequest = (key, subject, extensions, hash) => {
    const attributes = extensions.length
        ? [seq(oid(OID_EXTENSION_REQUEST), set(seq(...extensions.map(extensionDer))))] : [];
    return signed(seq(integer(0), nameDer(subject), publicDer(key), tlv(0xa0, ...attributes)), key, hash);
};

const readSigned = (der) => {
    const [body, algorithm, signature] = parse(der).children;
    const id = oidText(algorithm.children[0].body);
    return {der, body, hash: Object.keys(SIGNATURES).find((h) => SIGNATURES[h] === id), signature: signature.body.subarray(1)};
};

const certificateOf = (der) => {
    const s = readSigned(der);
    const parts = s.body.children.slice();
    const version = parts[0].tag === 0xa0 ? Number(toBig(parts.shift().children[0].body)) + 1 : 1;
    const [serial, , issuer, validity, subject, spki, ...rest] = parts;
    const list = rest.find((p) => p.tag === 0xa3);
    return Object.assign(s, {
        version, serial: toBig(serial.body), issuer: readName(issuer), subject: readName(subject),
        notBefore: readTime(validity.children[0]), notAfter: readTime(validity.children[1]),
        key: publicFromNode(spki), extensions: list ? list.children[0].children.map(readExtension) : [],
    });
};

const requestOf = (der) => {
    const s = readSigned(der);
    const [, subject, spki, attributes] = s.body.children;
    const wanted = (attributes ? attributes.children : []).find((a) => oidText(a.children[0].body) === OID_EXTENSION_REQUEST);
    return Object.assign(s, {
        subject: readName(subject), key: publicFromNode(spki),
        extensions: wanted ? wanted.children[1].children[0].children.map(readExtension) : [],
    });
};

const blocksOf = (source, labels, read) => {
    const found = [];
    for (const block of pemBlocks(source)) {
        if (labels.includes(block.label)) {
            try {
                found.push(read(block.der));
            } catch (e) {
                return [];
            }
        }
    }
    return found;
};

export const readCertificates = (source) => blocksOf(source, ['CERTIFICATE'], certificateOf);

export const readRequest = (source) => blocksOf(source, ['CERTIFICATE REQUEST', 'NEW CERTIFICATE REQUEST'], requestOf)[0];

export const certificatePem = (der) => pem('CERTIFICATE', der);

export const requestPem = (der) => pem('CERTIFICATE REQUEST', der);

/**
 * Was the certificate or request signed with the private key of this public key?
 *
 * @param {Object} item certificate or request
 * @param {Object} key public
 * @returns {boolean}
 */
export const signedBy = (item, key) => !!item.hash && verify(key, item.hash, item.body.raw, item.signature);

const colons = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(':');

export const fingerprint = (der, hash) => colons(digestBytes(hash, der)).toUpperCase();

export const isCa = (cert) => {
    const basic = cert.extensions.find((e) => e.id === EXT.basic);
    return !!basic && parse(basic.value).children.some((c) => c.tag === TAG.BOOLEAN && c.body[0] !== 0);
};

const altText = (node) => {
    if (node.tag === 0x87) {
        return `IP Address:${Array.from(node.body).join('.')}`;
    }
    return `${{'130': 'DNS', '129': 'email', '134': 'URI'}[node.tag] || 'other'}:${decode(node.body)}`;
};

const extensionValue = (e) => {
    const node = parse(e.value);
    switch (e.id) {
        case EXT.ski:
            return colons(node.body).toUpperCase();
        case EXT.aki:
            return colons(node.children[0].body).toUpperCase();
        case EXT.basic:
            return `CA:${node.children.some((c) => c.tag === TAG.BOOLEAN && c.body[0] !== 0) ? 'TRUE' : 'FALSE'}`;
        case EXT.san:
            return node.children.map(altText).join(', ');
        case EXT.usage:
            return USAGES.filter((u, i) => (node.body[1] || 0) & (0x80 >> i)).map((u) => u[1]).join(', ');
        default:
            return colons(e.value);
    }
};

/**
 * The lines of extensions.
 *
 * @param {Object[]} extensions
 * @param {number} indent
 * @returns {string}
 */
export const extensionsText = (extensions, indent) => extensions.map((e) => `${' '.repeat(indent)}` +
    `${EXT_TITLES[e.id] || e.id}: ${e.critical ? 'critical' : ''}\n${' '.repeat(indent + 4)}${extensionValue(e)}\n`).join('');

/**
 * Bytes as lines of "aa:bb:", as OpenSSL prints numbers and signatures.
 *
 * @param {Uint8Array} bytes
 * @param {number} perLine
 * @param {number} indent
 * @returns {string}
 */
const hexLines = (bytes, perLine, indent) => {
    const all = colons(bytes);
    let out = '';
    for (let at = 0; at < all.length; at += perLine * 3) {
        out += `${' '.repeat(indent)}${all.slice(at, at + perLine * 3)}\n`;
    }
    return out;
};

export const numberLines = (n, indent) => {
    const bytes = bigBytes(n);
    return hexLines(bytes[0] & 0x80 ? concatBytes([hexToBytes('00'), bytes]) : bytes, 15, indent);
};

export const exponentText = (e) => `${e} (0x${e.toString(16)})`;

const keyText = (key) => '        Subject Public Key Info:\n            Public Key Algorithm: rsaEncryption\n' +
    `                Public-Key: (${bitLength(key.n)} bit)\n                Modulus:\n${numberLines(key.n, 20)}` +
    `                Exponent: ${exponentText(key.e)}\n`;

const signatureText = (item) => `    Signature Algorithm: ${SIGNATURE_NAMES[item.hash]}\n    Signature Value:\n` +
    hexLines(item.signature, 18, 8);

export const serialHex = (serial) => {
    const hex = serial.toString(16);
    return (hex.length % 2 ? `0${hex}` : hex).toUpperCase();
};

const serialText = (serial) => (serial < BigInt('0x8000000000000000') ? ` ${exponentText(serial)}\n`
    : `\n            ${colons(bigBytes(serial))}\n`);

export const certificateText = (c) => 'Certificate:\n    Data:\n' +
    `        Version: ${c.version} (0x${c.version - 1})\n        Serial Number:${serialText(c.serial)}` +
    `        Signature Algorithm: ${SIGNATURE_NAMES[c.hash]}\n        Issuer: ${nameText(c.issuer)}\n` +
    `        Validity\n            Not Before: ${timeText(c.notBefore)}\n            Not After : ${timeText(c.notAfter)}\n` +
    `        Subject: ${nameText(c.subject)}\n${keyText(c.key)}` +
    (c.extensions.length ? `        X509v3 extensions:\n${extensionsText(c.extensions, 12)}` : '') + signatureText(c);

export const requestText = (r) => 'Certificate Request:\n    Data:\n        Version: 1 (0x0)\n' +
    `        Subject: ${nameText(r.subject)}\n${keyText(r.key)}        Attributes:\n` +
    (r.extensions.length ? `            Requested Extensions:\n${extensionsText(r.extensions, 16)}`
        : '            (none)\n            Requested Extensions:\n') + signatureText(r);
