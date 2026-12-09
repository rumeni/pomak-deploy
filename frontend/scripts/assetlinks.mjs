// Android App Links: lets https://<web>/povezi/CODE open the installed app without a chooser.
// Android only trusts it for the certificate that signs the APK, so the fingerprint comes from
// the build environment (ANDROID_CERT_SHA256, "AA:BB:..."; several separated by commas). Without
// it nothing is written and links open the web app, which offers "Open in the POMAK app".
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const target = resolve(dirname(fileURLToPath(import.meta.url)), '../public/.well-known/assetlinks.json')
const fingerprints = (process.env.ANDROID_CERT_SHA256 ?? '')
  .split(',')
  .map((value) => value.trim().toUpperCase())
  .filter(Boolean)

const valid = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/
const bad = fingerprints.filter((value) => !valid.test(value))
if (bad.length) {
  console.error(`ANDROID_CERT_SHA256 is not a SHA-256 certificate fingerprint: ${bad.join(', ')}`)
  process.exit(1)
}

if (!fingerprints.length) {
  rmSync(target, { force: true })
  console.log('assetlinks: ANDROID_CERT_SHA256 not set, App Links stay unverified')
} else {
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, `${JSON.stringify([{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: 'rs.pomak.app', sha256_cert_fingerprints: fingerprints },
  }], null, 2)}\n`)
  console.log(`assetlinks: written for ${fingerprints.length} certificate(s)`)
}
