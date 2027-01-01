#!/bin/sh
# Starts the built image rmc-relay on http://127.0.0.1:4330 for the end-to-end tests, with a stand-in mail server beside it.
# Needs SETUP_KEY. Stop both with: docker rm -f rmc-relay fake-smtp && docker network rm rmc-e2e
set -eu
: "${SETUP_KEY:?Set SETUP_KEY to a key of 32 characters or more}"
here=$(cd "$(dirname "$0")" && pwd)
certs=$(mktemp -d)
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=fake-smtp -addext subjectAltName=DNS:fake-smtp \
  -keyout "$certs/key.pem" -out "$certs/cert.pem"
chmod 755 "$certs"
chmod 644 "$certs/key.pem" "$certs/cert.pem"
export SMTP_HOST=fake-smtp SMTP_PORT=587 SMTP_TLS=starttls SMTP_USER=e2e-user SMTP_PASSWORD=e2e-password SMTP_FROM=relay@example.com

docker network create rmc-e2e
docker run -d --name fake-smtp --no-healthcheck --network rmc-e2e --user root -p 127.0.0.1:4331:8080 \
  -v "$certs:/certs:ro" -v "$here/fake-smtp.ts:/fake/e2e/fake-smtp.ts:ro" -v "$here/../test/smtp-server.ts:/fake/test/smtp-server.ts:ro" \
  -e SMTP_PORT -e SMTP_TLS -e SMTP_USER -e SMTP_PASSWORD --entrypoint node rmc-relay /fake/e2e/fake-smtp.ts
docker run -d --name rmc-relay --network rmc-e2e --read-only --tmpfs /tmp -p 127.0.0.1:4330:3000 \
  -v rmc-data:/data -v "$certs/cert.pem:/fake-smtp.pem:ro" -e NODE_EXTRA_CA_CERTS=/fake-smtp.pem \
  -e ORIGIN=http://127.0.0.1:4330 -e ADDRESS_HEADER=x-forwarded-for -e DATA_DIR=/data -e SETUP_KEY \
  -e SMTP_HOST -e SMTP_PORT -e SMTP_TLS -e SMTP_USER -e SMTP_PASSWORD -e SMTP_FROM rmc-relay
