#!/usr/bin/env bash
# Creates the two demo accounts listed in README.md in a Handuty Gen 3 backend, or puts their
# published passwords back when they already exist (anyone can change a demo password from the
# app; SPECS D13). Needs the AWS CLI with `aws amplifygen3` and credentials (`aws login`).
# Run it from the repository root, where amplify.jsonc names the app:
#   bash scripts/create-demo-users.sh [environment]     # default: production
set -euo pipefail

env_name="${1:-production}"

demo_user() {
  local email="$1" name="$2" password="$3"
  # `user create` refuses an email that is already taken; then only the password is reset.
  if printf %s "$password" |
    aws amplifygen3 backend user create --env "$env_name" --email "$email" --name "$name" \
      --email-verified >/dev/null 2>&1; then
    echo "created $email"
  else
    printf %s "$password" |
      aws amplifygen3 backend user edit --env "$env_name" --email "$email" --password >/dev/null
    echo "reset the password of $email"
  fi
}

demo_user worker@handuty.test Worker 'Handuty-Worker-2026!'
demo_user client@handuty.test Customer 'Handuty-Client-2026!'
