/**
 * Creates a local HTTPS certificate for the Vite dev server.
 *
 * ZERO npm dependencies, and ZERO required external tools. If `openssl` is found
 * it is used (battle-tested path); otherwise this script mints the certificate
 * itself with only Node's built-in `crypto`. Node is already installed because
 * this is a Node project, so there is nothing left for you to install.
 *
 *   node scripts/dev-cert.mjs
 *   node scripts/dev-cert.mjs app.sanonode.test api.sanonode.test
 *
 * Writes:  certs/localhost-key.pem  (private key — NEVER commit)
 *          certs/localhost.pem      (certificate)
 *
 * ⚠️ DEV ONLY. Self-signed. Never use it for anything but `npm run dev` on your
 * own machine, and keep `certs/` git-ignored. Production TLS terminates at your
 * host / reverse proxy.
 */
import { execFileSync } from 'node:child_process';
import {
  generateKeyPairSync,
  randomBytes,
  sign as cryptoSign,
  X509Certificate
} from 'node:crypto';
import { mkdirSync, existsSync, writeFileSync, rmSync, readFileSync, chmodSync } from 'node:fs';
import { resolve, join } from 'node:path';

/* ────────────────────────────── configuration ───────────────────────────── */

const certDir = resolve(process.cwd(), 'certs');
const keyPath = resolve(certDir, 'localhost-key.pem');
const certPath = resolve(certDir, 'localhost.pem');
const cnfPath = resolve(certDir, 'openssl.cnf');

/** Loopback names every dev setup needs, plus any extra hosts you pass in. */
const extra = process.argv.slice(2).filter(Boolean);
const dnsNames = Array.from(new Set(['localhost', ...extra]));
const ipAddresses = ['127.0.0.1', '::1'];

/** Browsers reject leaf certs older than 825 days. Stay just under. */
const VALID_DAYS = 824;

function fail(message) {
  process.stderr.write(`\n✖ ${message}\n\n`);
  process.exit(1);
}

/* ─────────────────────────── openssl, if available ──────────────────────── */

/**
 * Looks for openssl on PATH, then in the places it is normally installed on
 * Windows. Git for Windows genuinely ships openssl — it is just not on PATH, and
 * "run this from Git Bash" is a bad instruction for a script you invoke with
 * `node`. If none of these exist we fall back to pure Node, so this is only ever
 * an optimisation.
 */
function findOpenssl() {
  const candidates = ['openssl'];

  if (process.platform === 'win32') {
    const roots = [
      process.env.ProgramFiles,
      process.env['ProgramFiles(x86)'],
      process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs')
    ].filter(Boolean);

    for (const root of roots) {
      candidates.push(
        join(root, 'Git', 'usr', 'bin', 'openssl.exe'),
        join(root, 'Git', 'mingw64', 'bin', 'openssl.exe'),
        join(root, 'OpenSSL-Win64', 'bin', 'openssl.exe'),
        join(root, 'OpenSSL', 'bin', 'openssl.exe')
      );
    }

    candidates.push(
      'C:\\ProgramData\\chocolatey\\bin\\openssl.exe',
      process.env.USERPROFILE && join(process.env.USERPROFILE, 'scoop', 'shims', 'openssl.exe')
    );
  }

  for (const candidate of candidates.filter(Boolean)) {
    try {
      execFileSync(candidate, ['version'], { stdio: 'ignore' });
      return candidate;
    } catch {
      /* keep looking */
    }
  }
  return null;
}

function generateWithOpenssl(openssl) {
  /* Browsers ignore CN for host matching and require subjectAltName. */
  const altNames = [
    ...dnsNames.map((d, i) => `DNS.${i + 1} = ${d}`),
    ...ipAddresses.map((ip, i) => `IP.${i + 1} = ${ip}`)
  ].join('\n');

  writeFileSync(
    cnfPath,
    `[req]
default_bits       = 2048
prompt             = no
default_md         = sha256
distinguished_name = dn
x509_extensions    = v3_req

[dn]
CN = ${dnsNames[0]}

[v3_req]
basicConstraints = critical, CA:TRUE
keyUsage         = critical, digitalSignature, keyEncipherment, keyCertSign, cRLSign
extendedKeyUsage = serverAuth
subjectAltName   = @alt_names

[alt_names]
${altNames}
`,
    'utf8'
  );

  try {
    execFileSync(
      openssl,
      [
        'req', '-x509', '-nodes',
        '-newkey', 'rsa:2048',
        '-keyout', keyPath,
        '-out', certPath,
        '-days', String(VALID_DAYS),
        '-sha256',
        '-config', cnfPath
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] }
    );
  } catch (error) {
    fail(`openssl failed:\n${error.stderr ? error.stderr.toString() : error.message}`);
  } finally {
    rmSync(cnfPath, { force: true });
  }
}

/* ─────────────────── pure-Node X.509 generation (no tools) ──────────────── */
/*
 * A minimal DER encoder. X.509 is just nested TLV records, so ~90 lines is
 * enough to mint a self-signed RSA certificate with the four extensions a
 * browser actually checks. These are the same bytes `openssl req -x509` emits,
 * minus the optional decoration.
 *
 *   Certificate ::= SEQUENCE { tbsCertificate, algorithmIdentifier, BIT STRING }
 */

/** Length-prefixed TLV. Short form under 128 bytes, long form above. */
function tlv(tag, ...parts) {
  const value = Buffer.concat(parts);
  const n = value.length;

  let header;
  if (n < 0x80) {
    header = Buffer.from([tag, n]);
  } else if (n < 0x100) {
    header = Buffer.from([tag, 0x81, n]);
  } else if (n < 0x10000) {
    header = Buffer.from([tag, 0x82, n >> 8, n & 0xff]);
  } else {
    header = Buffer.from([tag, 0x83, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);
  }

  return Buffer.concat([header, value]);
}

const seq = (...parts) => tlv(0x30, ...parts);
const setOf = (...parts) => tlv(0x31, ...parts);
const explicit = (n, inner) => tlv(0xa0 | n, inner);
const utf8String = (s) => tlv(0x0c, Buffer.from(s, 'utf8'));
const octetString = (b) => tlv(0x04, b);
const boolean = (v) => tlv(0x01, Buffer.from([v ? 0xff : 0x00]));
const nullValue = () => tlv(0x05);

/** DER INTEGER from a non-negative buffer, minimal two's complement. */
function integer(buf) {
  let i = 0;
  while (i < buf.length - 1 && buf[i] === 0x00) i += 1;
  let body = buf.subarray(i);
  if (body[0] & 0x80) body = Buffer.concat([Buffer.from([0x00]), body]);
  return tlv(0x02, body);
}

const integerFromNumber = (n) => integer(Buffer.from([n]));

/** BIT STRING with `unused` trailing pad bits. */
const bitString = (buf, unused = 0) => tlv(0x03, Buffer.from([unused]), buf);

/** OBJECT IDENTIFIER from a dotted string. */
function oid(dotted) {
  const parts = dotted.split('.').map(Number);
  const bytes = [40 * parts[0] + parts[1]];

  for (const part of parts.slice(2)) {
    const chunk = [];
    let value = part;
    do {
      chunk.unshift(value & 0x7f);
      value = Math.floor(value / 128);
    } while (value > 0);
    for (let i = 0; i < chunk.length - 1; i += 1) chunk[i] |= 0x80;
    bytes.push(...chunk);
  }

  return tlv(0x06, Buffer.from(bytes));
}

/** UTCTime, e.g. 261028120000Z. Correct for years 1950–2049, which covers us. */
function utcTime(date) {
  const p = (n) => String(n).padStart(2, '0');
  const body =
    p(date.getUTCFullYear() % 100) +
    p(date.getUTCMonth() + 1) +
    p(date.getUTCDate()) +
    p(date.getUTCHours()) +
    p(date.getUTCMinutes()) +
    p(date.getUTCSeconds());
  return tlv(0x17, Buffer.from(`${body}Z`, 'ascii'));
}

const OID = {
  sha256WithRsa: '1.2.840.113549.1.1.11',
  commonName: '2.5.4.3',
  basicConstraints: '2.5.29.19',
  keyUsage: '2.5.29.15',
  extKeyUsage: '2.5.29.37',
  subjectAltName: '2.5.29.17',
  serverAuth: '1.3.6.1.5.5.7.3.1'
};

const algorithmIdentifier = () => seq(oid(OID.sha256WithRsa), nullValue());

/** One RelativeDistinguishedName: SET OF AttributeTypeAndValue. */
const rdn = (oidString, value) => setOf(seq(oid(oidString), utf8String(value)));

/** GeneralNames: [2] dNSName and [7] iPAddress, implicitly tagged. */
function generalNames(names, ips) {
  const entries = names.map((name) => tlv(0x82, Buffer.from(name, 'ascii')));

  for (const ip of ips) {
    if (ip.includes(':')) {
      /* IPv6 → 16 raw bytes. Only ::1 is needed, so expand that directly. */
      const bytes = Buffer.alloc(16, 0);
      bytes[15] = 1;
      entries.push(tlv(0x87, bytes));
    } else {
      entries.push(tlv(0x87, Buffer.from(ip.split('.').map(Number))));
    }
  }

  return seq(...entries);
}

/** Extension ::= SEQUENCE { extnID, critical DEFAULT FALSE, extnValue OCTET STRING } */
function extension(oidString, critical, value) {
  return seq(oid(oidString), ...(critical ? [boolean(true)] : []), octetString(value));
}

function toPem(label, der) {
  const body = der.toString('base64').replace(/(.{64})/g, '$1\n').replace(/\n$/, '');
  return `-----BEGIN ${label}-----\n${body}\n-----END ${label}-----\n`;
}

function generateWithNode() {
  /* 2048-bit RSA: accepted by every browser, ~1s to generate. */
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });

  /* Node hands us the SubjectPublicKeyInfo DER — no ASN.1 work needed there. */
  const spki = publicKey.export({ type: 'spki', format: 'der' });
  const keyPem = privateKey.export({ type: 'pkcs8', format: 'pem' });

  const now = Date.now();
  const notBefore = utcTime(new Date(now - 24 * 60 * 60 * 1000)); // 1 day of clock-skew slack
  const notAfter = utcTime(new Date(now + VALID_DAYS * 24 * 60 * 60 * 1000));

  const serial = randomBytes(16);
  serial[0] = (serial[0] & 0x7f) | 0x01; // positive, non-zero

  const name = seq(rdn(OID.commonName, dnsNames[0]));

  /* keyUsage bits set: digitalSignature(0), keyEncipherment(2),
     keyCertSign(5), cRLSign(6) → 0b10100110 = 0xA6, with 1 padding bit.
     CA:TRUE + keyCertSign is what lets a self-signed cert be installed as a
     trusted root — without it, Windows silently refuses to treat it as one. */
  const keyUsage = bitString(Buffer.from([0xa6]), 1);

  const extensions = seq(
    extension(OID.basicConstraints, true, seq(boolean(true))),
    extension(OID.keyUsage, true, keyUsage),
    extension(OID.extKeyUsage, false, seq(oid(OID.serverAuth))),
    extension(OID.subjectAltName, false, generalNames(dnsNames, ipAddresses))
  );

  const tbsCertificate = seq(
    explicit(0, integerFromNumber(2)), // version: v3
    integer(serial),
    algorithmIdentifier(),
    name, // issuer  (self-signed → same as subject)
    seq(notBefore, notAfter), // validity
    name, // subject
    spki,
    explicit(3, extensions)
  );

  const signature = cryptoSign('sha256', tbsCertificate, privateKey);
  const certificate = seq(tbsCertificate, algorithmIdentifier(), bitString(signature, 0));

  writeFileSync(keyPath, keyPem, { mode: 0o600 });
  writeFileSync(certPath, toPem('CERTIFICATE', certificate), 'utf8');
}

/* ─────────────────────────────────── output ─────────────────────────────── */

function readBack() {
  /* X509Certificate is built into Node, so the summary never needs openssl. */
  try {
    const certificate = new X509Certificate(readFileSync(certPath));
    return {
      subject: certificate.subject.replace(/\n/g, ', '),
      from: new Date(certificate.validFrom).toISOString().slice(0, 10),
      to: new Date(certificate.validTo).toISOString().slice(0, 10),
      san: (certificate.subjectAltName || '(none)').replace(/\n/g, ', ')
    };
  } catch (error) {
    return { subject: '?', from: '?', to: '?', san: '(unreadable)', warning: error.message };
  }
}

function main() {
  mkdirSync(certDir, { recursive: true });

  const openssl = findOpenssl();
  if (openssl) {
    generateWithOpenssl(openssl);
  } else {
    generateWithNode();
  }

  if (!existsSync(keyPath) || !existsSync(certPath)) fail('Certificate files were not created.');

  /* Private key readable by you only. Best-effort — Windows ACLs are separate. */
  try {
    chmodSync(keyPath, 0o600);
  } catch {
    /* non-POSIX filesystem, ignore */
  }

  const info = readBack();
  const tool = openssl ? `openssl (${openssl})` : 'node:crypto — no external tools needed';

  const lines = [
    '',
    '✔ Certificate created',
    '',
    `  tool : ${tool}`,
    '  key  : certs/localhost-key.pem   (private — never commit)',
    '  cert : certs/localhost.pem',
    `  for  : ${dnsNames.join(', ')}, ${ipAddresses.join(', ')}`,
    `  valid: ${info.from} → ${info.to}`,
    `  SANs : ${info.san}`,
    info.warning ? `  ⚠ ${info.warning}` : null,
    '',
    'Next:',
    '  1. Add to .gitignore:  certs/',
    '  2. Restart:            npm run dev',
    '  3. Open:               https://localhost:5173',
    '',
    'Your browser will still warn ("not secure") until you trust the certificate:',
    '',
    '  Windows  double-click certs/localhost.pem → Install Certificate →',
    '           Current User → Place all certificates in: Trusted Root',
    '           Certification Authorities → Finish. Restart Chrome.',
    '  macOS    Keychain Access → login → drag localhost.pem in →',
    '           double-click it → Trust → Always Trust.',
    '  Linux    sudo cp certs/localhost.pem /usr/local/share/ca-certificates/ &&',
    '           sudo update-ca-certificates',
    '',
    'Want the warning gone with no manual steps? mkcert handles the install:',
    '  mkcert -install && mkcert -key-file certs/localhost-key.pem \\',
    '         -cert-file certs/localhost.pem localhost 127.0.0.1 ::1',
    ''
  ].filter((line) => line !== null);

  process.stdout.write(`${lines.join('\n')}\n`);
}

main();
