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
 * Differential cases of openssl 3.0.13. The keys and certificates were made by the real program for these cases only.
 *
 * @copyright  2026 Boban Blagojević
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

const KEY = `cat > k.pem <<'EOF'
-----BEGIN PRIVATE KEY-----
MIICeQIBADANBgkqhkiG9w0BAQEFAASCAmMwggJfAgEAAoGBAN11ib/q+UDGuf8f
RO98Ydo42zomZtxJV56LB4cxu8/6l41i6wpEY3kbA8//7eAtI8qcBE2SEJk99271
duxwPUjMBfFdOHp+8lrtDYK595mCHl28hor3GrRizFOItcH+SF7JNGj+ds0QAm6x
PIiHMZfuZmaJ7amA+1j270vt8So9AgMBAAECgYEA24vpyvycrA4XWIfcZHtv2tJg
6+4kLSD8ny1/ghTY95+b3UwCbYRNBUO17N/xKDw37mXrkidLE1CuWy83/cBrz0Ya
LZlHf7qA1PgHMzGN4zZPHPyKDu6IBQYHJ4EqoQNxUmXsfA4o4UgY2tJZSo/sE1cL
RLogjGnhOd/JOVjA+6ECQQD3XK2VGKYpAVnxbKu/rAfRt9KXWny4TWKHctsU37TI
tQkE306SCkCg9PqGb+QZs1VUFXd8RWIkwDS59ZOzSA/lAkEA5TFMT319CUQ4K5F5
2QABJjM0i2ObYLIsY5wFzXrDjfII7oJONRFw6ldrfnQoOipXIH51wpBE1DdQCJ8T
ChqbeQJBAM8W3RAM4ddElVtkwmkmiilOf1VNYUsfJlUFmFriasT5o0Jb/biQMslO
L4trk4jctZw+mJkGsYLZE4t4CJ64vu0CQQCJpOy+hI/WQ9k0GT9DWqRWC8SPvfdv
wDG2dNprSEIvel9w1mMfreTRaEUPgbUzEYCX7DrO6ZPcm4d+VgK6O7aJAkEA3Byh
wb0A4O9UJL0YBEIl4B885TC6RadkC44b49vzER96n8U3df8N++WZ/hkDy/DRA/2Z
bo0H4LD3QxkZ7uP+OA==
-----END PRIVATE KEY-----
EOF`;
const KEY2 = `cat > k2.pem <<'EOF'
-----BEGIN PRIVATE KEY-----
MIICdwIBADANBgkqhkiG9w0BAQEFAASCAmEwggJdAgEAAoGBANJKcXf8tujfxi05
c5DwxS4OORieIMg3zJhlndC8xnC19KHxqO7FmqtxiSyj1SdJhXi0AmkTUiIIWVVH
ZHbelgqaT/R4no/MiySMNK1J0z3m6FfDjc+fItjfE153N5krYzNatZJdteRfBOjo
KYPHgIchPVwaFnLLoDG6jnXSonfhAgMBAAECgYEArbBS/Bm9MabyVpQnQcW79whE
XHLu/LApyo3TxX7GIH4JKmEheOW5lHVYKYjAG4z8Mu/rNcKBih5/OpKXBh9eqK90
4/7L3SAFYBqLJsWtVAtPUc/mcxp8AWRk0fIQm8qgE2DYcFDh970fhIJNMQu9uqwW
gEBLNQPUHoDeqQU+SgECQQD0Uii4EkJggPSbAr5S3cqWal7DqGumTMz0Lftl8OGU
zqp/sIrL5nD4Wi6rswAfYwCuLvm/kOYV5zFXWTKIDjKRAkEA3FfYbaSj2zSllwnD
+vpvvtck4dqcv4yGSt9hDHCyEWSKhBN3r9clsUy1qyGbRUvopCQvVsm9ooaMFBvb
dqj4UQJBAM+8B6kyxUNeghxGweKdeEJaYQbFbfpxNJatfiLYJEWtTuTRC8KAxi80
JpiQ0xrcx9hSUsHiBvA6qgZV7hQm1jECQDg895FsfyHYuxbkuC+bsd+8m75FhNJi
9Hexsdxx+xDzX2M8cMThnc417PxDtJSoPjV+wtJc5VjRDHmpbodHszECQBw8B7BS
dYwH2TjXNLYTQfNDH03CtKxA9jut9WBKvkBg4IJCuNsdFyV3Lf+sMnKedEFHhWQv
mYc3/sVrJxxJ9HY=
-----END PRIVATE KEY-----
EOF`;
const LOCKED = `cat > e.pem <<'EOF'
-----BEGIN ENCRYPTED PRIVATE KEY-----
MIIC3TBXBgkqhkiG9w0BBQ0wSjApBgkqhkiG9w0BBQwwHAQISl3ycdxur5cCAggA
MAwGCCqGSIb3DQIJBQAwHQYJYIZIAWUDBAEqBBBhsK19OI4hRsMIczoMiobJBIIC
gIYEEqoES1JYD8D2t9sU8ct1R8foelKdtiCnnQnZHEgj+1FrxqHLhfbGi9849a1y
3tf4buVELWDnWlZoA49sUsYNQCnPEaH60/YW0AZAtA31YmtuD1XOuR+jbsn0Eqtp
ldbOpMHhe9+4aCZET2q+svtRcu4mbR6SNhPmZvMO078m1fqruisCdJabgNQPzBZ5
nO9vdKNVV1RGIZJkDosc0gx8B+6RaiIYcTn8GAVHUIrFMZq8NAS43OWp+C5IpAW/
ty/oRID1ON82XQZei1ETiICSD5o3EeUmSEyVNFKbgwUh0uHpK1117z4P5wrzzS7k
sZOe8mTQbF8TOwKDkAJZJVll/S6mqc4hKUW5DLG3KCT/y99tH+viNEWucsh/3K0X
9L14MPaNm4sx508Z7QAf8KCgF1SWMVzexOFU3GRGpi/8/5168bBYlqk3xQJ7jBKF
dioJS+kkSG2rA1/w+r6ZYEpguDwfoTnGAJTnWIwUPfLHOY4ZAzWSn3Y2DuLT1CZ3
7KJbOeKZleZVuw0kTCWW8HS19TZRIpqnjYHRULFmiDyT7k3U25+Igco89hy579ft
LCZ7HNhY16eRwQ5hu9awjgWZhRg8MpTUzM1gWb8BDh88YYBRJa1t5fDM7YcJxeMe
cA31IoLJeMhYWGpK4fSzrz0P0fb0Pro+T3An2i6qhWYckmgF6u+/PI99rrEzWCod
jXZW4Gsvy8PfA5bkIfN/8MmTJKpZUFvhYTHXOYTZYkn744eSSqQ3ATVPgyM/Lgko
rC2zdNJ31jwrM2SFXesiUpRsRhkWds6AZBU75/FWBXFmXgGfEaaWmkV7ZpBM7iOC
5YhFahREMXJuhtQ0HdLqKhw=
-----END ENCRYPTED PRIVATE KEY-----
EOF`;
const CA = `cat > ca.crt <<'EOF'
-----BEGIN CERTIFICATE-----
MIICaDCCAdGgAwIBAgIUGTnnCMN0hZharH9ZQMuFmQ7kWJ8wDQYJKoZIhvcNAQEL
BQAwRjELMAkGA1UEBhMCUlMxDzANBgNVBAcMBk5pw4XCoTEVMBMGA1UECgwMw4XC
oGtvbGEsIElUMQ8wDQYDVQQDDAZMYWIgQ0EwHhcNMjYxMjA0MjMxMzAwWhcNMzYx
MjAxMjMxMzAwWjBGMQswCQYDVQQGEwJSUzEPMA0GA1UEBwwGTmnDhcKhMRUwEwYD
VQQKDAzDhcKga29sYSwgSVQxDzANBgNVBAMMBkxhYiBDQTCBnzANBgkqhkiG9w0B
AQEFAAOBjQAwgYkCgYEA3XWJv+r5QMa5/x9E73xh2jjbOiZm3ElXnosHhzG7z/qX
jWLrCkRjeRsDz//t4C0jypwETZIQmT33bvV27HA9SMwF8V04en7yWu0Ngrn3mYIe
XbyGivcatGLMU4i1wf5IXsk0aP52zRACbrE8iIcxl+5mZontqYD7WPbvS+3xKj0C
AwEAAaNTMFEwHQYDVR0OBBYEFC74RLTYuSumrq5bZyVVKXeeXbJgMB8GA1UdIwQY
MBaAFC74RLTYuSumrq5bZyVVKXeeXbJgMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZI
hvcNAQELBQADgYEApWF1/qKmyDx8828bgJ8WYQFbLQSms95ZJqI5epHE0zfhSgab
RcejKFNzHf/ZgOoFVmicJWCZoSrVy6eK8Jnik86nm+7rWMLhcnabkWQuoNLSkXhy
zYuT/vMKJP1uDRFgm9O1IsuzekJBVnDq8j7wK8SRqQlMOWc1gmvLiYQF/Dg=
-----END CERTIFICATE-----
EOF`;
const CSR = `cat > web.csr <<'EOF'
-----BEGIN CERTIFICATE REQUEST-----
MIIBlzCCAQACAQAwJjEWMBQGA1UEAwwNd3d3LmxhYi5sb2NhbDEMMAoGA1UECgwD
V2ViMIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDSSnF3/Lbo38YtOXOQ8MUu
DjkYniDIN8yYZZ3QvMZwtfSh8ajuxZqrcYkso9UnSYV4tAJpE1IiCFlVR2R23pYK
mk/0eJ6PzIskjDStSdM95uhXw43PnyLY3xNedzeZK2MzWrWSXbXkXwTo6CmDx4CH
IT1cGhZyy6Axuo510qJ34QIDAQABoDEwLwYJKoZIhvcNAQkOMSIwIDAeBgNVHREE
FzAVgg13d3cubGFiLmxvY2FshwQKAAAFMA0GCSqGSIb3DQEBCwUAA4GBAJEHkBfT
R3RQcF4gPc4XhdcfUqWTqUVjg6OyDLyekqN7F9+6nxffJRXRajjmVF/6dSR6T9ML
d3P8prMzceGefvOkEqx8xfCZS3Ia1OtsQ6/NRSkPQxxqT+aLSQ55hVrmg+eRSgL6
WhEgrBjvVjvWMrX4h9X08gYZ/9hCbUU7eO0m
-----END CERTIFICATE REQUEST-----
EOF`;
const WEB = `cat > web.crt <<'EOF'
-----BEGIN CERTIFICATE-----
MIICWjCCAcOgAwIBAgICEAEwDQYJKoZIhvcNAQELBQAwRjELMAkGA1UEBhMCUlMx
DzANBgNVBAcMBk5pw4XCoTEVMBMGA1UECgwMw4XCoGtvbGEsIElUMQ8wDQYDVQQD
DAZMYWIgQ0EwHhcNMjYxMjA0MjMxMzAwWhcNMzUwMjIwMjMxMzAwWjAmMRYwFAYD
VQQDDA13d3cubGFiLmxvY2FsMQwwCgYDVQQKDANXZWIwgZ8wDQYJKoZIhvcNAQEB
BQADgY0AMIGJAoGBANJKcXf8tujfxi05c5DwxS4OORieIMg3zJhlndC8xnC19KHx
qO7FmqtxiSyj1SdJhXi0AmkTUiIIWVVHZHbelgqaT/R4no/MiySMNK1J0z3m6FfD
jc+fItjfE153N5krYzNatZJdteRfBOjoKYPHgIchPVwaFnLLoDG6jnXSonfhAgMB
AAGjdzB1MBgGA1UdEQQRMA+CDXd3dy5sYWIubG9jYWwwCQYDVR0TBAIwADAOBgNV
HQ8BAf8EBAMCBaAwHQYDVR0OBBYEFIPR4FUjw/QxgkbSQUEGdh/Pv17kMB8GA1Ud
IwQYMBaAFC74RLTYuSumrq5bZyVVKXeeXbJgMA0GCSqGSIb3DQEBCwUAA4GBACiJ
Z+Sbk4wlOU950k52nhvayzh20zu+rfU/xFUsUMQ5Sh4Gplezvhw2tVYBJCpX0pDw
XFgqnyvg47cBztf2TwSweiXht3s1uP+kK/DqR49fiFeXMzeDTvx2stuM3saOlcau
xNlLXmKbC8u6y5xy9n/37jN07S2rMpHG8a7J46HB
-----END CERTIFICATE-----
EOF`;

const TEXT = 'echo hello > a.txt; seq 1 40 > n.txt; printf "čćž ✓\\n" > u.txt';
const KDF = '-pbkdf2 -pass pass:abc -S 0102030405060708';
const PUB = 'openssl rsa -in k.pem -pubout -out p.pem 2>/dev/null';

export const OPENSSL_CASES = [
    {name: 'openssl-dgst', lines: [TEXT, 'openssl version', 'openssl dgst a.txt', 'openssl dgst -sha1 a.txt u.txt',
        'openssl dgst -md5 < a.txt', 'openssl sha256 -r a.txt n.txt', 'openssl md5 a.txt', 'openssl sha1 -out s.txt a.txt',
        'openssl dgst -sha256 -hmac key a.txt', 'openssl dgst -sha1 -hmac "a long key" u.txt',
        'openssl dgst -md5 -hmac $(printf "%070d" 1) a.txt', 'openssl dgst -binary -sha256 a.txt | xxd -p',
        'openssl dgst nope 2>/dev/null; echo $?', 'openssl nosuch; echo $?']},
    {name: 'openssl-base64', lines: [TEXT, 'openssl base64 -in n.txt', 'openssl base64 -in n.txt -A; echo',
        'openssl base64 -in n.txt | openssl base64 -d | md5sum; md5sum n.txt', 'echo aGVsbG8K | openssl enc -base64 -d',
        'openssl enc -base64 -in u.txt -out u.b64; cat u.b64', 'openssl base64 -d -in u.b64']},
    {name: 'openssl-enc', lines: [TEXT, `openssl enc -aes-256-cbc ${KDF} -in a.txt -a`,
        `openssl enc -aes-256-cbc ${KDF} -in n.txt -out n.enc; wc -c n.enc; sha256sum n.enc`,
        `openssl enc -d -aes-256-cbc ${KDF} -in n.enc | md5sum`, `openssl aes-128-cbc ${KDF} -a -A -in u.txt; echo`,
        `openssl aes-192-cbc ${KDF} -in u.txt | xxd`, `openssl enc -aes-256-cbc ${KDF} -iter 5 -md sha1 -P`,
        `openssl enc -aes-256-cbc ${KDF} -in n.txt -a | openssl enc -d -aes-256-cbc ${KDF} -a | tail -n 2`,
        'openssl enc -aes-256-cbc -k abc -S 0011223344556677 -a -in a.txt', 'echo pw > pwf',
        'openssl enc -aes-256-cbc -pbkdf2 -pass file:pwf -S 0102030405060708 -a -in a.txt',
        'openssl enc -aes-128-cbc -K 000102030405060708090a0b0c0d0e0f -iv 0f0e0d0c0b0a09080706050403020100 -a -in a.txt',
        'openssl enc -aes-128-cbc -K 0001 -iv 02 -a -in a.txt']},
    {name: 'openssl-enc-salted', lines: [TEXT, 'openssl enc -aes-256-cbc -pbkdf2 -k abc -in n.txt -out n.enc',
        'wc -c n.enc; head -c 8 n.enc; echo', 'openssl enc -d -aes-256-cbc -pbkdf2 -k abc -in n.enc | tail -n 1',
        'openssl enc -d -aes-256-cbc -pbkdf2 -k bad -in n.enc -out bad.txt 2>/dev/null; echo $?',
        'openssl enc -d -aes-256-cbc -pbkdf2 -k abc -in a.txt 2>&1 | head -n 1',
        'openssl enc -d -aes-256-cbc -pbkdf2 -k abc -in n.txt 2>&1 | head -n 1',
        'openssl enc -aes-256-cbc -pbkdf2 -k abc -in n.txt -a | openssl enc -d -aes-256-cbc -pbkdf2 -k abc -a | md5sum',
        'rm n.enc bad.txt']},
    {name: 'openssl-sign', lines: [KEY, PUB, TEXT, 'cat p.pem', 'openssl dgst -sha256 -sign k.pem a.txt | openssl base64',
        'openssl dgst -sha1 -sign k.pem -out s1 n.txt; openssl dgst -sha1 -verify p.pem -signature s1 n.txt',
        'openssl dgst -md5 -hex -sign k.pem a.txt', 'openssl dgst -sha256 -sign k.pem -out s2 a.txt; sha256sum s1 s2; wc -c s2',
        'openssl dgst -sha256 -verify p.pem -signature s2 a.txt', 'echo x >> a.txt',
        'openssl dgst -sha256 -verify p.pem -signature s2 a.txt 2>/dev/null; echo $?',
        'openssl dgst -sha256 -sign p.pem a.txt 2>/dev/null; echo $?',
        'openssl dgst -sha256 -verify p.pem -signature nope a.txt 2>/dev/null; echo $?']},
    {name: 'openssl-keys', lines: [KEY, 'openssl rsa -in k.pem -noout -modulus', 'openssl rsa -in k.pem -noout -text',
        'openssl rsa -in k.pem -check -noout', 'openssl pkey -in k.pem -pubout', 'openssl rsa -in k.pem -pubout -out p.pem',
        'openssl rsa -pubin -in p.pem -noout -text', 'openssl pkey -in k.pem -noout -text | head -n 3',
        'openssl rsa -in k.pem 2>/dev/null | md5sum; openssl pkey -in k.pem | md5sum', 'openssl pkey -in k.pem -out k3.pem',
        'openssl rsa -pubin -in k.pem -noout 2>/dev/null; echo $?', 'openssl rsa -in nope -noout 2>/dev/null; echo $?']},
    {name: 'openssl-locked-key', lines: [LOCKED, 'openssl rsa -in e.pem -passin pass:secret -noout -modulus',
        'openssl rsa -in e.pem -passin pass:bad -pubout 2>/dev/null; echo $?',
        'openssl pkey -in e.pem -passin pass:secret -pubout']},
    {name: 'openssl-new-keys', lines: ['openssl genrsa -out k.pem 1024 2>/dev/null; echo $?',
        'head -n 1 k.pem; openssl rsa -in k.pem -check -noout',
        'openssl genrsa -aes256 -passout pass:secret -out e.pem 1024 2>/dev/null; head -n 1 e.pem; stat -c %a k.pem e.pem',
        'openssl rsa -in e.pem -passin pass:secret -check -noout',
        'openssl req -x509 -newkey rsa:1024 -nodes -keyout s.key -out s.crt -subj /CN=x 2>/dev/null; stat -c %a s.key s.crt',
        'openssl verify -CAfile s.crt s.crt', 'openssl req -x509 -newkey rsa:1024 -keyout n.key -out n.crt -subj /CN=x ' +
        '-passout pass:abcd 2>/dev/null; head -n 1 n.key', 'rm k.pem e.pem s.key s.crt n.key n.crt']},
    {name: 'openssl-certificate', lines: [CA, WEB, 'openssl x509 -in ca.crt -noout -text', 'openssl x509 -in web.crt -noout -text',
        'openssl x509 -in ca.crt -noout -subject -issuer -dates -serial', 'openssl x509 -in ca.crt -noout -subject -nameopt RFC2253',
        'openssl x509 -in web.crt -noout -enddate -startdate -serial', 'openssl x509 -in web.crt -noout -fingerprint',
        'openssl x509 -in web.crt -noout -sha256 -fingerprint', 'openssl x509 -in web.crt -noout -pubkey -modulus',
        'openssl x509 -in web.crt -noout -ext subjectAltName', 'openssl x509 -in web.crt -noout -ext keyUsage,basicConstraints',
        'openssl x509 -in web.crt | md5sum', 'openssl x509 -in web.crt -noout -checkend 1000; echo $?',
        'openssl x509 -in web.crt -noout -checkend 999999999; echo $?', 'echo no > a.txt; openssl x509 -in a.txt -noout 2>/dev/null; echo $?']},
    {name: 'openssl-verify', lines: [CA, WEB, 'openssl verify -CAfile ca.crt -attime 1900000000 web.crt ca.crt', 'openssl verify web.crt; echo $?',
        'openssl verify ca.crt; echo $?', 'openssl verify -CAfile web.crt web.crt; echo $?',
        'openssl verify -CAfile ca.crt -attime 4000000000 web.crt; echo $?',
        'openssl verify -CAfile ca.crt -attime 1000 web.crt; echo $?', 'openssl verify -untrusted ca.crt web.crt; echo $?',
        'cat ca.crt web.crt > both.crt; openssl verify -CAfile both.crt -attime 1900000000 web.crt']},
    {name: 'openssl-request', lines: [KEY, KEY2, CSR, 'openssl req -in web.csr -noout -text',
        'openssl req -in web.csr -noout -subject -verify', 'openssl req -new -key k2.pem -subj "/CN=web/C=RS" -out r.csr',
        'cat r.csr', 'openssl req -in r.csr -noout -text', 'openssl req -new -key k2.pem -subj "CN=web" 2>/dev/null; echo $?',
        'openssl req -new -key k.pem -subj "/CN=a" -addext "subjectAltName=DNS:a,DNS:b" | openssl req -noout -text | head -n 30']},
    {name: 'openssl-sign-request', lines: [KEY, KEY2, CSR, CA,
        'openssl x509 -req -in web.csr -CA ca.crt -CAkey k.pem -CAcreateserial -out w.crt -days 3000',
        'wc -l < ca.srl; openssl x509 -in w.crt -noout -subject -issuer', 'openssl x509 -in w.crt -noout -text | grep -c X509v3',
        'openssl verify -CAfile ca.crt -attime 1900000000 w.crt', 'echo 0A > ca.srl',
        'openssl x509 -req -in web.csr -CA ca.crt -CAkey k.pem -CAserial ca.srl -out w.crt 2>/dev/null; cat ca.srl',
        'openssl x509 -in w.crt -noout -serial', 'printf "subjectAltName=DNS:web\\n" > ext',
        'openssl x509 -req -in web.csr -CA ca.crt -CAkey k.pem -set_serial 5 -extfile ext -out v3.crt 2>/dev/null',
        'openssl x509 -in v3.crt -noout -text | grep -v -e Not -e "^        [ 0-9a-f]"',
        'openssl x509 -req -in web.csr -signkey k2.pem -out self.crt 2>/dev/null; openssl verify -no_check_time -CAfile self.crt self.crt',
        'openssl x509 -req -in web.csr -CA ca.crt -CAkey k2.pem -set_serial 1 2>/dev/null; echo $?',
        'rm w.crt v3.crt self.crt ca.srl']},
    {name: 'openssl-questions', lines: [KEY, 'printf "\\n\\n\\n\\n\\nlab\\n\\n" | openssl req -x509 -key k.pem -out i.crt 2>/dev/null',
        'openssl x509 -in i.crt -noout -subject', 'printf "RS\\n.\\nNis\\n\\n\\nlab\\n\\n\\n\\n" | openssl req -new -key k.pem -out i.csr',
        'openssl req -in i.csr -noout -subject', 'rm i.crt']},
];
