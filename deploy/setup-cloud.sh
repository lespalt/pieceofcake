#!/usr/bin/env bash
# Prepare the Ubuntu or Debian workspace for offline tests and builds without hosting credentials.
set -eo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

node_ready() {
  command -v npm >/dev/null && node -e '
    const [major, minor] = process.versions.node.split(".").map(Number)
    process.exit(major > 22 || (major === 22 && minor >= 16) ? 0 : 1)
  '
}

if ! node_ready; then
  nvm_script="${NVM_DIR:-$HOME/.nvm}/nvm.sh"
  if [[ -s "$nvm_script" ]]; then source "$nvm_script" --no-use; fi
  if command -v nvm >/dev/null; then nvm use 24 || nvm install 24; fi
  node_ready || { echo 'Install Node.js 22.16+ (preferably 24) with npm.' >&2; exit 1; }
fi

php_ready() {
  command -v php >/dev/null && php -r '
    if (PHP_VERSION_ID < 80200) exit(1);
    foreach (["curl", "dom", "xml", "mbstring", "session"] as $ext)
        if (!extension_loaded($ext)) exit(1);
  '
}

if ! php_ready; then
  elevate=()
  if (( EUID != 0 )); then elevate=(sudo -n); fi
  apt=("${elevate[@]}" env DEBIAN_FRONTEND=noninteractive apt-get)
  "${apt[@]}" update
  package=php
  if command -v php >/dev/null; then
    package=$(php -r 'echo PHP_VERSION_ID >= 80200 ? "php" . PHP_MAJOR_VERSION . "." . PHP_MINOR_VERSION : "php";')
  fi
  "${apt[@]}" install -y --no-install-recommends "$package"-{cli,curl,mbstring,xml}
  php_ready || { echo 'PHP 8.2+ with cURL, DOM, XML, mbstring and sessions is required.' >&2; exit 1; }
fi

npm ci --ignore-scripts --no-audit --no-fund
