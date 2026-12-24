#!/usr/bin/env bash
# Checks how release builds are signed, with a throwaway key: without the key's file and password the
# build stops and names what is missing, and with them the app is signed with that key and no other.
# Debug builds are signed with this computer's debug key only. Needs ANDROID_HOME. Never uses the
# real key, and deletes the release app it built, which could never be updated on a phone.
set -euo pipefail
cd "$(dirname "$0")/.."
unset RMC_KEYSTORE_FILE RMC_KEYSTORE_PASSWORD
: "${ANDROID_HOME:?Set it to the Android SDK folder}"

folder=$(mktemp -d)
trap 'rm -rf "$folder" app/build/outputs/apk/release' EXIT
key="$folder/throwaway.p12"
password=$(openssl rand -hex 16)
PASSWORD=$password keytool -genkeypair -keystore "$key" -storetype PKCS12 -storepass:env PASSWORD \
  -alias rmc -keyalg RSA -keysize 2048 -validity 1 -dname 'CN=Throwaway'

# refuses <expected text> [variable=value ...]
refuses() {
  local expected=$1
  shift
  if env "$@" ./gradlew :app:assembleRelease > "$folder/log" 2>&1; then
    echo "A release build passed, but should have stopped with: $expected" >&2
    exit 1
  fi
  if ! grep -qF "$expected" "$folder/log"; then
    cat "$folder/log" >&2
    echo "The release build did not stop with: $expected" >&2
    exit 1
  fi
  echo "Refused as expected: $expected"
}

refuses 'Not set: RMC_KEYSTORE_FILE, RMC_KEYSTORE_PASSWORD.'
refuses 'Not set: RMC_KEYSTORE_FILE.' RMC_KEYSTORE_FILE= RMC_KEYSTORE_PASSWORD="$password"
refuses 'Not set: RMC_KEYSTORE_PASSWORD.' RMC_KEYSTORE_FILE="$key" RMC_KEYSTORE_PASSWORD=
refuses 'RMC_KEYSTORE_FILE is not a full path: throwaway.p12' \
  RMC_KEYSTORE_FILE=throwaway.p12 RMC_KEYSTORE_PASSWORD="$password"
refuses "RMC_KEYSTORE_FILE is not a file: $folder/missing.p12" \
  RMC_KEYSTORE_FILE="$folder/missing.p12" RMC_KEYSTORE_PASSWORD="$password"

# signed_only_by <app> <key file> <password> <alias>
signed_only_by() {
  local app=$1 keystore=$2 store_password=$3 alias=$4 expected signers
  expected=$(PASSWORD=$store_password keytool -exportcert -keystore "$keystore" -storepass:env PASSWORD -alias "$alias" | shasum -a 256 | cut -d' ' -f1)
  "$ANDROID_HOME/build-tools/37.0.0/apksigner" verify --print-certs "$app" > "$folder/certificates"
  signers=$(sed -n 's/.*certificate SHA-256 digest: //p' "$folder/certificates" | sort -u)
  if [[ "$signers" != "$expected" ]]; then
    echo "$app is signed with: $signers. Expected only: $expected" >&2
    exit 1
  fi
  echo "$app is signed with the expected key and no other."
}

RMC_KEYSTORE_FILE=$key RMC_KEYSTORE_PASSWORD=$password \
  ./gradlew --no-configuration-cache :app:assembleRelease :app:assembleDebug
signed_only_by app/build/outputs/apk/release/app-release.apk "$key" "$password" rmc
signed_only_by app/build/outputs/apk/debug/app-debug.apk "$HOME/.android/debug.keystore" android androiddebugkey
