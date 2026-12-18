# Android release

The site's download button links to the latest GitHub release:
`https://github.com/rumeni/pomak-deploy/releases/latest/download/pomak.apk`.
That release is built and published by `.github/workflows/android-release.yml`.

## When a release is published

- **Automatic:** a release is built only after **POMAK CI** succeeds on main. That run's tests pass, the Neon migration runs, the web app and API are deployed, and the production smoke test passes. The release is built from exactly that commit, not from whatever main points to later.
- **No release** is published when:
  - main has already moved on to a newer commit (that commit's own run publishes);
  - nothing under `frontend/` changed since the last release.
- **Manual (Run workflow):** allowed only from main, and only for a commit that already has a successful POMAK CI main run. A manual run cannot skip the tests or the deploy.
- **Before publishing**, the workflow checks the APK with `.github/scripts/verify-apk-signer.sh`:
  - it is signed by exactly one certificate, and that certificate is the expected permanent Pomak certificate (`ANDROID_RELEASE_CERT_SHA256`);
  - `https://pomak-web.vercel.app/.well-known/assetlinks.json` already trusts that certificate, so `/povezi/...` links open the app.

  If either check fails, nothing is published.
- **On pull requests,** the release-size audit runs the same signing path with a throwaway key generated in the job, without any secrets. It checks that Gradle signs the release, that `versionCode` comes from the environment, and that the signer check accepts the right certificate and rejects a wrong one.

## One-time setup (repository owner)

1. **Create the upload key** and keep a backup somewhere safe. This key must never change: an APK signed with another key cannot update the installed app.
   ```
   keytool -genkeypair -v -keystore pomak-upload.jks -alias pomak -keyalg RSA -keysize 4096 -validity 10000
   ```
2. **Read its SHA-1 and SHA-256 fingerprints:**
   ```
   keytool -list -v -keystore pomak-upload.jks -alias pomak
   ```
   - In the same Google Cloud project as the Web OAuth client, create an Android OAuth client with package `rs.pomak.app` and the permanent release key's SHA-1. The debug fingerprint does not authorize the release APK.
   - Set the public GitHub Actions repository variable `GOOGLE_WEB_CLIENT_ID` to the Web OAuth client ID (the same ID used by `VITE_GOOGLE_CLIENT_ID` on web and `GOOGLE_CLIENT_IDS` on the API). Do not use the Android OAuth client ID or a client secret. The release workflow explicitly builds with the production API URL and fails if this variable is missing or malformed.
3. **In Vercel production, set `ANDROID_CERT_SHA256`** to include this fingerprint, then redeploy. The variable is comma-separated, and `frontend/scripts/assetlinks.mjs` turns it into `assetlinks.json`.
   - Keep any fingerprint that is already there for builds people use today, until those builds are retired.
   - Check that `https://pomak-web.vercel.app/.well-known/assetlinks.json` lists the new fingerprint.
4. **Add the repository secrets:**
   - `ANDROID_KEYSTORE_BASE64` (the output of `base64 -w0 pomak-upload.jks`)
   - `ANDROID_KEYSTORE_PASSWORD`
   - `ANDROID_KEY_ALIAS`
   - `ANDROID_KEY_PASSWORD`
5. **Add the repository variable `ANDROID_RELEASE_CERT_SHA256`**, the same fingerprint (`AA:BB:...`).
6. **Run Android release once** from main, or wait for the next merge.
7. **Smoke-test the published APK on a device:**
   - Install `pomak.apk` and sign in.
   - `adb shell pm get-app-links rs.pomak.app` shows `pomak-web.vercel.app: verified`.
   - Opening `https://pomak-web.vercel.app/povezi/<code>` from another app opens Pomak directly, without a chooser.
8. **Add the repository variable `ANDROID_APK_URL`** = `https://github.com/rumeni/pomak-deploy/releases/latest/download/pomak.apk`. The next deploy shows the download button on the site.

## Moving from a debug build to the release build

Devices with a debug APK installed (for example the `pomak-android-debug-apk` CI artifact) are signed with a different key. Android refuses to install the release APK over them; a higher `versionCode` does not help.

On those devices:

1. Open the debug app online and wait until everything is synced. Workouts and entries saved offline live only on the device until they are sent.
2. Uninstall the debug app.
3. Install `pomak.apk` and sign in again.

Uninstalling deletes anything that was not synced yet.
