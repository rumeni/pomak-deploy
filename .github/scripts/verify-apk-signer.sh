#!/usr/bin/env bash
# Checks that an APK is signed by exactly one, expected certificate and, when a Digital Asset
# Links URL is given, that the site trusts that certificate for App Links (/povezi/...).
#   verify-apk-signer.sh APK EXPECTED_SHA256 [ASSETLINKS_URL]
# EXPECTED_SHA256 is "AA:BB:..." (case and colons optional).
set -euo pipefail

apk=$1
expected=$(printf '%s' "${2:-}" | tr -d ' :' | tr 'a-f' 'A-F')
assetlinks=${3:-}

if [ -z "$expected" ]; then
  echo '::error::The expected release certificate (ANDROID_RELEASE_CERT_SHA256) is not configured.'
  exit 1
fi

apksigner=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)/apksigner
certs=$("$apksigner" verify --print-certs "$apk")
# apksigner names the signer as "Signer #1", "V2 Signer" or "Signer (minSdkVersion=..)" depending
# on the version and the signature schemes, and may list one key per scheme or SDK range. The
# optional source stamp is not an app signer.
digests=$(printf '%s\n' "$certs" | grep -v '^Source Stamp' \
  | sed -nE 's/^.*Signer.*certificate SHA-256 digest: ([0-9a-fA-F]{64})$/\1/p' | tr 'a-f' 'A-F' | sort -u)
count=$(printf '%s\n' "$digests" | grep -c . || true)
if [ "$count" -ne 1 ]; then
  printf '%s\n' "$certs"
  echo "::error::Expected exactly one APK signing certificate, found $count."
  exit 1
fi
colons() { printf '%s' "$1" | sed 's/../&:/g; s/:$//'; }
pretty=$(colons "$expected")
if [ "$digests" != "$expected" ]; then
  echo "::error::The APK is signed by $(colons "$digests"), not by the expected release certificate $pretty."
  exit 1
fi
echo "APK signer matches the expected release certificate $pretty"

if [ -n "$assetlinks" ]; then
  if ! curl -fsSL --max-time 20 "$assetlinks" | python3 -c '
import json, sys
want = sys.argv[1]
links = json.load(sys.stdin)
found = any(
    entry.get("target", {}).get("package_name") == "rs.pomak.app"
    and want in [f.upper() for f in entry.get("target", {}).get("sha256_cert_fingerprints", [])]
    for entry in links
)
sys.exit(0 if found else 1)
' "$pretty"; then
    echo "::error::$assetlinks does not list $pretty for rs.pomak.app. Set ANDROID_CERT_SHA256 in the Vercel production environment to include it and redeploy before publishing, or /povezi/ links will not open the app."
    exit 1
  fi
  echo "App Links: $assetlinks trusts this certificate"
fi
