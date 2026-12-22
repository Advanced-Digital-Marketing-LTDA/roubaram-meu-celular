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

Builds are signed with OwnDroid's `app/testkey.jks` unless `StoreFile`, `StorePassword`, `KeyPassword` and `KeyAlias` are passed as Gradle properties.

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
