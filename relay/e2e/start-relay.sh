#!/bin/sh
# Starts the built image rmc-relay on http://127.0.0.1:4330 for the end-to-end tests, with a stand-in for Twilio beside it.
# Needs SETUP_KEY. Stop both with: docker rm -f rmc-relay fake-twilio && docker network rm rmc-e2e
set -eu
: "${SETUP_KEY:?Set SETUP_KEY to a key of 32 characters or more}"
here=$(cd "$(dirname "$0")" && pwd)
certs=$(mktemp -d)
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=api.twilio.com -addext subjectAltName=DNS:api.twilio.com \
  -keyout "$certs/key.pem" -out "$certs/cert.pem"
chmod 755 "$certs"
chmod 644 "$certs/key.pem" "$certs/cert.pem"
export TWILIO_ACCOUNT_SID=e2e-account TWILIO_AUTH_TOKEN=e2e-token TWILIO_FROM_NUMBER=+15550000000

docker network create rmc-e2e
docker run -d --name fake-twilio --no-healthcheck --network rmc-e2e --network-alias api.twilio.com --user root -p 127.0.0.1:4331:8080 \
  -v "$certs:/certs:ro" -v "$here/fake-twilio.mjs:/fake-twilio.mjs:ro" \
  -e TWILIO_ACCOUNT_SID -e TWILIO_AUTH_TOKEN -e TWILIO_FROM_NUMBER --entrypoint node rmc-relay /fake-twilio.mjs
docker run -d --name rmc-relay --network rmc-e2e --read-only --tmpfs /tmp -p 127.0.0.1:4330:3000 \
  -v rmc-data:/data -v "$certs/cert.pem:/fake-twilio.pem:ro" -e NODE_EXTRA_CA_CERTS=/fake-twilio.pem \
  -e ORIGIN=http://127.0.0.1:4330 -e ADDRESS_HEADER=x-forwarded-for -e DATA_DIR=/data -e SETUP_KEY \
  -e TWILIO_ACCOUNT_SID -e TWILIO_AUTH_TOKEN -e TWILIO_FROM_NUMBER rmc-relay
