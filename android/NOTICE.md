# Notice

This folder is a modified copy of [OwnDroid](https://github.com/BinTianqi/OwnDroid) by BinTianqi and its contributors, taken at commit `5f945cc78ca7ce3aaa355a4429429d71c649541f` (Nov 2, 2026). OwnDroid is licensed under the GNU General Public License version 3, kept in [LICENSE.md](LICENSE.md). This folder, as modified, is distributed under the same license.

Changes from OwnDroid, starting Dec 21, 2026, by Advanced Digital Marketing LTDA:

- Package and application id changed from `com.bintianqi.owndroid` to `br.com.roubarammeucelular`, the Gradle project renamed, and the version reset to 0.1.0 (code 1).
- OwnDroid's GitHub workflows, issue templates, store listing (`fastlane`) and readmes removed.
- `core` module added, with the error report used to log uncaught errors, and its unit, property and PIT mutation tests.
- `CrashLogger` added to the app, and app unit tests no longer switched off.
- `ApiReceiver` now needs a signature permission, so only apps signed with this app's key can call it.
- The dialer secret code receiver (`*#*#240113#*#*`) and the "hide app" menu that relied on it removed.
- The Shizuku provider declares separate read and write permissions; cleartext traffic switched off.
- Gradle dependency locking turned on, with lock files, and SHA-256 dependency verification in `gradle/verification-metadata.xml`.
- Pairing with the relay added: a "Pair" screen in the settings (with Brazilian Portuguese texts), a signing key in Android's Keystore, and in `core` the QR code reading, request signing, request numbers, relay client and the steps from scanning to paired. The app now asks for the internet permission.
- The QR code scanner moved from the settings import screen to `QrScanner`, which both screens use. It logs and shows a camera that cannot be opened, opens the app's settings when the camera permission was refused for good, and tells about each different wrong QR code.
- Clearing the app's storage also deletes the pairing, and fails when it cannot.
- OwnDroid's public test key removed. Release builds need the project's private key, from `RMC_KEYSTORE_FILE` and `RMC_KEYSTORE_PASSWORD`, and debug builds use the debug key Android's tools make. `scripts/check-release-signing.sh` checks this.
