#!/usr/bin/env bash
# Checks how release builds are signed, with a throwaway key: without the key's file and password the
# build stops and names what is missing, and with them the app is signed with that key and no other.
# Needs ANDROID_HOME. Never uses the real key.
set -euo pipefail
cd "$(dirname "$0")/.."
unset RMC_KEYSTORE_FILE RMC_KEYSTORE_PASSWORD

folder=$(mktemp -d)
trap 'rm -rf "$folder"' EXIT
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

refuses 'Not set: RMC_KEYSTORE_FILE, RMC_KEYSTORE_PASSWORD'
refuses 'Not set: RMC_KEYSTORE_FILE' RMC_KEYSTORE_FILE= RMC_KEYSTORE_PASSWORD="$password"
refuses 'Not set: RMC_KEYSTORE_PASSWORD' RMC_KEYSTORE_FILE="$key"
refuses "RMC_KEYSTORE_FILE is not a file: $folder/missing.p12" \
  RMC_KEYSTORE_FILE="$folder/missing.p12" RMC_KEYSTORE_PASSWORD="$password"

RMC_KEYSTORE_FILE=$key RMC_KEYSTORE_PASSWORD=$password ./gradlew --no-configuration-cache :app:assembleRelease

expected=$(PASSWORD=$password keytool -exportcert -keystore "$key" -storepass:env PASSWORD -alias rmc | sha256sum | cut -d' ' -f1)
"$ANDROID_HOME/build-tools/37.0.0/apksigner" verify --print-certs app/build/outputs/apk/release/app-release.apk > "$folder/certificates"
signers=$(sed -n 's/.*certificate SHA-256 digest: //p' "$folder/certificates" | sort -u)
if [ "$signers" != "$expected" ]; then
  echo "The app is signed with: $signers. Expected only: $expected" >&2
  exit 1
fi
echo 'The release app is signed with the given key and no other.'
