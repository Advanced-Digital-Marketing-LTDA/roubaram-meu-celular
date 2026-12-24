# Android app

The stolen mode Android app for Roubaram Meu Celular. It starts from [OwnDroid](https://github.com/BinTianqi/OwnDroid) for device owner and lock task code. See [NOTICE.md](NOTICE.md) for what changed; the folder stays under OwnDroid's [GPL-3.0 license](LICENSE.md).

Application id: `br.com.roubarammeucelular`.

## Build

Use JDK 21 and the Android SDK with platform 37.0 and build tools 37.0.0. Point `local.properties` at the SDK (`sdk.dir=...`). From this folder:

```sh
./gradlew :app:assembleDebug
```

Dependencies are locked in the `gradle.lockfile` files and checked against the SHA-256 sums in `gradle/verification-metadata.xml`. After changing a dependency, rewrite both from an empty Gradle home, so every file a fresh CI run downloads is listed:

```sh
./gradlew --no-configuration-cache buildEnvironment :app:dependencies :core:dependencies --write-locks
GRADLE_USER_HOME=$(mktemp -d) ./gradlew --no-configuration-cache --write-verification-metadata sha256 buildEnvironment :app:dependencies :core:dependencies :core:test :core:pitest :app:assembleDebug
```

Debug builds are signed with the debug key Android's tools make on each computer. They are for development only: phones in use get release builds.

## Release builds

A release build is signed with the project's private key and stops without it. `./gradlew assemble` without the key builds the debug apps alone and says so. With the password set, every build needs `--no-configuration-cache`, so Gradle does not keep the password on the disk. Android only accepts an update signed with the same key as the installed app, so the key is made once and never changes. It stays off GitHub.

Make the key once, with JDK 21. `keytool` asks for a new password:

```sh
keytool -genkeypair -keystore "$HOME/rmc-release.p12" -storetype PKCS12 -alias rmc -keyalg RSA -keysize 4096 -validity 18250 -dname "CN=Roubaram Meu Celular"
```

Print its SHA-256 fingerprint:

```sh
keytool -list -v -keystore "$HOME/rmc-release.p12" -alias rmc | grep SHA256:
```

Keep the file, its password and its fingerprint in a password manager, and one more copy offline. Without the file and password, installed phones cannot be updated: the app has to be removed and installed again.

To build a release, run this first, type the password and press Enter:

```sh
read -rs RMC_KEYSTORE_PASSWORD
```

Then, from this folder, with `ANDROID_HOME` set to the SDK's folder:

```sh
export RMC_KEYSTORE_PASSWORD RMC_KEYSTORE_FILE="$HOME/rmc-release.p12"
rm -rf app/build/outputs/apk/release
./gradlew --no-daemon --no-configuration-cache :app:assembleRelease
unset RMC_KEYSTORE_PASSWORD
"$ANDROID_HOME/build-tools/37.0.0/apksigner" verify --print-certs app/build/outputs/apk/release/app-release.apk | grep "SHA-256 digest"
```

The app is in `app/build/outputs/apk/release/app-release.apk`. Install it only if the last line shows the fingerprint saved when the key was made. `apksigner` writes it in lowercase, without colons.

`scripts/check-release-signing.sh` checks all this with a throwaway key: a release build stops without the key, and with it the app is signed with that key and no other. It also checks that debug builds use the debug key, and deletes the release app it built. It does not start while a release app is in the build folder, so it never deletes yours. CI runs it.

## Tests

Only functionality, property and mutation tests. No test may call 190.

```sh
./gradlew :core:test      # JUnit 6 unit tests and jqwik property tests
./gradlew :core:pitest    # PIT mutation tests; fails below 100% mutation score
```

Code that tests can reach without a phone goes in the `core` module, a plain Kotlin library the app depends on.

## Pairing with the relay

Settings → Pair scans the QR code from the relay's `/parear` page. The app makes a P-256 key in Android's Keystore, sends the code and the public key, and keeps the relay's address and the phone id the relay gives. The [relay's README](../relay/README.md) describes the requests.

- The private key never leaves the Keystore, and signs while the phone is locked.
- Each scan makes a new key. If the relay's answer is lost, scan a new QR code.
- A paired phone does not pair again, so a thief cannot point it at another relay. To pair it again, clear the app's storage, which the app lock protects when it is on.
- The pairing and the last request number are in the app's `no_backup` folder: a copy on another phone would have no key. Each number is on the disk before it is used, so none is used twice.

Signed requests to the relay start with RMC-11.

## Error logging

`CrashLogger` logs every uncaught error to Logcat under tag `RMC` as one JSON line (time, thread, error name, message, causes, stack), then passes it to Android's own handler, which ends the process. Errors the app goes on after, such as a failed pairing, are logged the same way.
