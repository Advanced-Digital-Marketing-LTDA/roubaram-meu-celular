# Notice

This folder is a modified copy of [OwnDroid](https://github.com/BinTianqi/OwnDroid) by BinTianqi and its contributors, taken at commit `5f945cc78ca7ce3aaa355a4429429d71c649541f` (Nov 2, 2026). OwnDroid is licensed under the GNU General Public License version 3, kept in [LICENSE.md](LICENSE.md). This folder, as modified, is distributed under the same license.

Changes from OwnDroid, starting Dec 21, 2026, by Advanced Digital Marketing LTDA:

- Package and application id changed from `com.bintianqi.owndroid` to `br.com.roubarammeucelular`, the Gradle project renamed, and the version reset to 0.1.0 (code 1).
- OwnDroid's GitHub workflows, issue templates, store listing (`fastlane`) and readmes removed.
- `core` module added, with the error report used to log uncaught errors, and its unit, property and PIT mutation tests.
- `CrashLogger` added to the app, and app unit tests no longer switched off.
