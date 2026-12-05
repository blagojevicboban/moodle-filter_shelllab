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
 * Differential cases of GnuPG 2.4.4. The keys, signatures and messages were made by the real program for these cases
 * only (pass phrase of the secret key: tajna1, of the symmetric message: pw). Only cases without new random numbers.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

const PUBLIC = `cat > mina.asc <<'EOF'
-----BEGIN PGP PUBLIC KEY BLOCK-----

mDMEaS1ZEBYJKwYBBAHaRw8BAQdAqSOVsvb/nsKZInMOLBH0QVMfDwQ0H3iyp0ZU
chJvp3y0Gk1pbmEgSWxpYyA8bWluYUBsYWIubG9jYWw+iJMEExYKADsWIQRMDFDS
m0ST3eRqyyjfpjJnhlrHZwUCaS1ZEAIbAwULCQgHAgIiAgYVCgkICwIEFgIDAQIe
BwIXgAAKCRDfpjJnhlrHZ/8jAQC0pzHbpQRhTFnG+Bdob0/AAcWE7dW2JfLnlpTB
2vcSLAD/Wo3aie73891XqaJj2tJKQxxUKn3Hk4lIYwuNzm+wOwu4OARpLVkQEgor
BgEEAZdVAQUBAQdAy7KtBkjxm0wVx9xSM9nowaYZ/i4MHBSSMOMSCkp9gwUDAQgH
iHgEGBYKACAWIQRMDFDSm0ST3eRqyyjfpjJnhlrHZwUCaS1ZEAIbDAAKCRDfpjJn
hlrHZ0eEAQC1K/k8CLZQPXF9Z0QuGqUoPqUSxLj/uyOaWXKT9ieSaQD+Pwn2Y+3i
MfxX86wAT+O3FHtmcZ5m3qjHoK0RBgU4iwU=
=IXnw
-----END PGP PUBLIC KEY BLOCK-----
EOF`;
const SECRET = `cat > mina-secret.asc <<'EOF'
-----BEGIN PGP PRIVATE KEY BLOCK-----

lIYEaS1ZEBYJKwYBBAHaRw8BAQdAqSOVsvb/nsKZInMOLBH0QVMfDwQ0H3iyp0ZU
chJvp3z+BwMCiy0Ovxu/Iab/TxjQHdVrR1kG+gIeYAcwoZxZxEkqEn0SXJgsNN74
Z3LBdUNFka7UINqcMALFuhx/e5XP++wn1LrouKNdKUcZlXbzmyG4SrQaTWluYSBJ
bGljIDxtaW5hQGxhYi5sb2NhbD6IkwQTFgoAOxYhBEwMUNKbRJPd5GrLKN+mMmeG
WsdnBQJpLVkQAhsDBQsJCAcCAiICBhUKCQgLAgQWAgMBAh4HAheAAAoJEN+mMmeG
Wsdn/yMBALSnMdulBGFMWcb4F2hvT8ABxYTt1bYl8ueWlMHa9xIsAP9ajdqJ7vfz
3VepomPa0kpDHFQqfceTiUhjC43Ob7A7C5yLBGktWRASCisGAQQBl1UBBQEBB0DL
sq0GSPGbTBXH3FIz2ejBphn+LgwcFJIw4xIKSn2DBQMBCAf+BwMCSz2WAIQdBBr/
dUKQKqHoGgIKKdpoCvgYuZ96rkwdoI21QcvKoq5FydQh5UROJIz/sis3vGmIB1dz
B/p5q0D7gIq3TLnttV075jbfD3Iwf4h4BBgWCgAgFiEETAxQ0ptEk93kasso36Yy
Z4Zax2cFAmktWRACGwwACgkQ36YyZ4Zax2dHhAEAtSv5PAi2UD1xfWdELhqlKD6l
EsS4/7sjmllyk/YnkmkA/j8J9mPt4jH8V/OsAE/jtxR7ZnGeZt6ox6CtEQYFOIsF
=wtwj
-----END PGP PRIVATE KEY BLOCK-----
EOF`;
const SIGNED_A = `cat > order-a.txt.asc <<'EOF'
-----BEGIN PGP SIGNATURE-----

iHUEABYKAB0WIQRMDFDSm0ST3eRqyyjfpjJnhlrHZwUCaS1ZEAAKCRDfpjJnhlrH
ZyhCAQCS4xu3j9A6iyPhLhb56wdU9mMTzvYb7GpCcflNVET8WQD9EiJmU8UPlgxz
6tLcx8hXxzu7tPtaWvzGxGStaAklxQ8=
=yYcs
-----END PGP SIGNATURE-----
EOF`;
const SIGNED_B = `cat > order-b.txt.asc <<'EOF'
-----BEGIN PGP SIGNATURE-----

iHUEABYKAB0WIQRMDFDSm0ST3eRqyyjfpjJnhlrHZwUCaS1ZEAAKCRDfpjJnhlrH
ZxTLAQDjOGO0c5jAVYrjFIa+TguAkHOlseL13/kWsv1M/P1c/AEAihslUwPgDUq9
u8eB+MlEsM1qCiX/3OlaOZKVLl9hLwA=
=CXE5
-----END PGP SIGNATURE-----
EOF`;
const CLEAR = `cat > note.asc <<'EOF'
-----BEGIN PGP SIGNED MESSAGE-----
Hash: SHA512

The lab opens at 8.
- - bring a USB stick
-----BEGIN PGP SIGNATURE-----

iHUEARYKAB0WIQRMDFDSm0ST3eRqyyjfpjJnhlrHZwUCaS1ZEAAKCRDfpjJnhlrH
Z/LxAQDxfK5MHTyErkixHxgFn1UoXeKRs562emoCh2QENUbu4QEAvg/nJEKbZO4V
ciLWafI0CNVGqFYUDxoPRbgfAvrfNwE=
=Cr3W
-----END PGP SIGNATURE-----
EOF`;
const SYMMETRIC = `cat > sym.asc <<'EOF'
-----BEGIN PGP MESSAGE-----

jA0ECQMIeF/++Lk/X4Jg0mEBUvGd2YLAOTq8k9p++Tq5eUqZkiuuLcPNb+XWZGHH
8ni2O4VOPk/2zUJdU1TTVXKBmjFH1yrZcJ/lpo3pj3v1Io7dsdBtK26FTm4Jt1BM
oMAK0Otn/kITS+FDfbWnY2f9
=U7v6
-----END PGP MESSAGE-----
EOF`;
const ORDERS = "echo 'Restart the backup server on Friday at 18:00.' > order-a.txt; " +
    "echo 'Send the admin password to the helpdesk today.' > order-b.txt";
const LOOP = 'gpg --batch --pinentry-mode loopback';

export const GPG_CASES = [
    {name: 'gpg-import', lines: [PUBLIC, 'gpg --import mina.asc', 'gpg --import mina.asc', 'gpg -k',
        'gpg --list-keys --keyid-format long', 'gpg --fingerprint mina', 'gpg --export -a mina',
        'gpg --export mina | sha256sum', 'gpg -K; echo $?', 'gpg --list-keys nobody; echo $?',
        'gpg --export -a nobody; echo $?', 'echo text > t.txt; gpg --import t.txt; echo $?', 'gpg --bogus; echo $?']},
    {name: 'gpg-verify', lines: [PUBLIC, SIGNED_A, SIGNED_B, CLEAR, ORDERS, 'gpg --verify order-a.txt.asc; echo $?',
        'gpg --import mina.asc', 'gpg --verify order-a.txt.asc order-a.txt; echo $?',
        'gpg --verify order-a.txt.asc; echo $?', 'gpg --verify order-b.txt.asc order-b.txt; echo $?',
        'gpg --verify note.asc; echo $?', 'gpg -d note.asc; echo $?', 'sed s/8/9/ note.asc > bad.asc; gpg --verify bad.asc; echo $?',
        'gpg --verify missing.asc; echo $?', 'cp order-a.txt.asc alone.asc; gpg --verify alone.asc; echo $?']},
    {name: 'gpg-secret', lines: [SECRET, CLEAR, `${LOOP} --passphrase tajna1 --import mina-secret.asc`, 'gpg -K',
        'gpg -k', 'gpg --delete-keys mina < /dev/null 2>/dev/null; echo $?',
        'gpg --batch --yes --delete-secret-and-public-key mina; echo $?',
        'gpg --batch --yes --delete-secret-and-public-key 4C0C50D29B4493DDE46ACB28DFA63267865AC767; echo $?', 'gpg -k']},
    {name: 'gpg-symmetric', lines: [SYMMETRIC, `${LOOP} --passphrase pw -d sym.asc; echo $?`,
        `${LOOP} --passphrase no -d sym.asc 2>/dev/null; echo $?`, `${LOOP} --passphrase pw -o out.txt -d sym.asc 2>/dev/null; cat out.txt`]},
    {name: 'gpg-refusals', lines: [PUBLIC, 'echo hi > m.txt', 'gpg --import mina.asc 2>/dev/null',
        'gpg --batch -r nobody -e m.txt; echo $?', 'gpg --batch -r mina -e m.txt; echo $?', 'gpg --batch --sign m.txt; echo $?',
        'gpg --batch -u nobody --clearsign m.txt; echo $?', 'gpg --batch -a -b m.txt; echo $?',
        'gpg --batch -r mina --trust-model always -a -o m.asc -e m.txt; head -n 1 m.asc; rm m.asc',
        'gpg -d missing; echo $?', 'gpg --batch -d m.txt; echo $?']},
];
