#!/bin/sh
# Starts the built image rmc-relay on http://127.0.0.1:4330 for the end-to-end tests. Needs SETUP_KEY.
# Stop it with: docker rm -f rmc-relay
set -eu
: "${SETUP_KEY:?Set SETUP_KEY to a key of 32 characters or more}"
docker run -d --name rmc-relay --read-only --tmpfs /tmp -p 127.0.0.1:4330:3000 -v rmc-data:/data \
  -e ORIGIN=http://127.0.0.1:4330 -e ADDRESS_HEADER=x-forwarded-for -e DATA_DIR=/data -e SETUP_KEY rmc-relay
