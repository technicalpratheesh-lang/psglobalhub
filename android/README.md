# PSGlobalHub Android app

A Trusted Web Activity: the app opens `https://<twaHost>/app` full screen in Chrome's engine. Everything shown is the live
dashboard, so the app never needs updating for new features — only for a new icon, name or domain.

* Build: GitHub → Actions → **Build Android app** → Run workflow (or push a change under `android/`).
  Download the `psglobalhub-android` artifact: `.apk` installs on phones, `.aab` is for the Play Store.
* Signing: repository secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`.
  Without them the workflow builds a debug APK for testing only.
* Full screen (no browser bar) needs the signing key's SHA-256 on the dashboard: Organisation → **Android app**
  (served as `/.well-known/assetlinks.json`).
* Domain change: edit `twaHost` in `gradle.properties`.
