#!/bin/bash
# Moves the Lithium dev environment to another Mac (CONTRIBUTING.md, "Moving to a new computer").
#   dev-env.sh pack [--with-offline] [out-dir]     old Mac: pack what git doesn't hold, encrypted
#   dev-env.sh setup                               any Mac: check the tools, install what's missing
#   dev-env.sh restore [--files-only] <archive>    new Mac: setup, put the files back, check the build
# Keep the lists below current (AGENTS.md, "Dev environment migration").
# shellcheck disable=SC2088,SC2016 # "~/" paths are expanded by src_of; step code runs through eval
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
REPO_URL="https://github.com/Element-3-Labs/lithium.git"
OPENSSL=/usr/bin/openssl # LibreSSL ships with every Mac; Homebrew's OpenSSL reads the same archives
ENC=(-aes-256-cbc -pbkdf2 -iter 200000)
PASS=() # the passphrase is asked for, unless DEV_ENV_PASS is set (tests)
if [[ -n ${DEV_ENV_PASS:-} ]]; then PASS=(-pass env:DEV_ENV_PASS); fi

# Files outside git that the dev setup needs: "~/" is under $HOME, anything else is in the repo.
# Ignored .env* and .dev.vars files in the repo are found on their own (env_files).
SECRETS=( # restored readable by you only
  "~/.config/lithium"
  "~/.lithium-signing"
  "~/.tauri/lithium-updater.key"
  "~/.tauri/lithium-updater.key.password"
  "~/.appstoreconnect"
  "~/.lithium-demo-credentials"
  "~/.ssh/lithium-demo" # the App Review demo server (docs/RELEASING.md)
  "~/.android/debug.keystore"
  "~/.android/adbkey"
)
FILES=(
  "~/.tauri/lithium-updater.key.pub"
  "~/.android/adbkey.pub"
  "~/Library/Application Support/computer.lithium.server/settings.json"
  "~/lithium-before-rewrite.bundle"
  .claude/settings.local.json
  .git/info/exclude # local ignore rules (impeccable caches)
  .impeccable/hook.cache.json
  .impeccable/mocks
  .impeccable/questions
  .impeccable/review
  apps/web/.impeccable
  apps/site/.impeccable
)
DATA_DIRS=( # server data folders: their databases are copied safely while a server runs
  "~/data/lithium-test"
  "~/data/lithium-server"
)
DATA_EXCLUDES=(transcode backups-tmp '*.db-wal' '*.db-shm' .DS_Store)
MEDIA=("~/_temp/Lithium")                                          # test libraries; --no-media skips them (tests)
OFFLINE=("~/Library/Application Support/computer.lithium.desktop") # only with --with-offline

# Tools and SDKs.
APPS=("Android Studio:android-studio" "Google Chrome:google-chrome" "OrbStack:orbstack") # app name:cask
XCODE_APP_ID=497799835
ANDROID_PKGS=("cmdline-tools;latest" platform-tools emulator "platforms;android-36" "build-tools;36.0.0"
  "ndk;27.1.12297006" "system-images;android-34;android-tv;arm64-v8a"
  "system-images;android-36;google_apis_playstore;arm64-v8a")
AVDS=("Lithium_TV:system-images;android-34;android-tv;arm64-v8a:tv_1080p"
  "Medium_Phone_API_36.0:system-images;android-36;google_apis_playstore;arm64-v8a:medium_phone") # name:image:device
NPM_GLOBALS=("@fission-ai/openspec:openspec" "@webos-tools/cli:ares-package") # package:command

REPORT=()
say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
warn() { printf '\033[33m! %s\033[0m\n' "$*" >&2; }
die() {
  printf '\033[31m✗ %s\033[0m\n' "$*" >&2
  exit 1
}
ask() {
  local a=
  read -r -p "$1 [y/N] " a || true
  [[ $a == [yY]* ]]
}
src_of() { case $1 in "~/"*) echo "$HOME/${1#\~/}" ;; *) echo "$REPO/$1" ;; esac }
key_of() { case $1 in "~/"*) echo "home/${1#\~/}" ;; *) echo "repo/$1" ;; esac }
# Claude Code keeps a project's memory under its path, with every other character turned into "-".
memory_dir() { echo "$HOME/.claude/projects/$(printf %s "$REPO" | sed 's/[^A-Za-z0-9]/-/g')/memory"; }
env_files() {
  git -C "$REPO" ls-files -o -i --exclude-standard --directory |
    grep -E '(^|/)(\.env[^/]*|\.dev\.vars)$' | grep -v node_modules || true
}

# ---------- pack ----------

check_git_work() { # git holds the code: warn about what isn't in it yet
  local wt b issues=0
  while IFS= read -r wt; do
    [[ -d $wt ]] || continue
    if [[ -n $(git -C "$wt" status --porcelain) ]]; then
      warn "Uncommitted changes in $wt"
      issues=1
    fi
    if [[ -z $(git -C "$wt" branch -r --contains HEAD) ]]; then
      warn "Not pushed: $wt is at $(git -C "$wt" rev-parse --short HEAD) ($(git -C "$wt" rev-parse --abbrev-ref HEAD))"
      issues=1
    fi
  done < <(git -C "$REPO" worktree list --porcelain | sed -n 's/^worktree //p')
  while IFS= read -r b; do
    if [[ -n $(git -C "$REPO" log "$b" --not --remotes -1 --format=%h) ]]; then
      warn "Branch with commits not pushed: $b"
      issues=1
    fi
  done < <(git -C "$REPO" for-each-ref refs/heads --format='%(refname:short)')
  if [[ -n $(git -C "$REPO" stash list) ]]; then
    warn "You have stashes (git stash list)"
    issues=1
  fi
  if ((issues)); then
    ask "The archive doesn't hold the work above. Pack anyway?" || die "Stopped: commit and push it first."
  fi
}

link() { # stage a path as a symlink: tar follows it, so nothing is copied twice
  mkdir -p "$(dirname "$2")"
  ln -s "$1" "$2"
}

write_installer() {
  local f="$1/Install Lithium dev env.command" dest
  case $REPO in "$HOME"/*) dest="\$HOME/${REPO#"$HOME"/}" ;; *) dest=$REPO ;; esac
  cat >"$f" <<EOF
#!/bin/bash
# Double-click on the new Mac: clones Lithium, installs what it needs, puts the dev environment back.
# If macOS blocks it: right-click it > Open, or in Terminal: bash "<this file>"
set -euo pipefail
here="\$(cd "\$(dirname "\$0")" && pwd)"
dest="$dest"
other=
read -r -p "Clone Lithium into \$dest? (Enter, or type another folder) " other || true
if [[ -n \$other ]]; then dest=\${other/#\\~/\$HOME}; fi
until xcode-select -p >/dev/null 2>&1; do # git comes with the Command Line Tools
  xcode-select --install 2>/dev/null || true
  read -r -p "Install the Command Line Tools in the window that opened, then press Enter. "
done
if [[ ! -d \$dest/.git ]]; then git clone $REPO_URL "\$dest"; fi
exec "\$dest/scripts/dev-env.sh" restore "\$here/lithium-dev-env.tar.enc"
EOF
  chmod +x "$f"
}

pack() {
  local with_offline='' no_media='' out="$HOME/Lithium dev env" p src key db
  while (($#)); do
    case $1 in
    --with-offline) with_offline=1 ;;
    --no-media) no_media=1 ;;
    -*) die "Unknown option $1" ;;
    *) out=$1 ;;
    esac
    shift
  done
  check_git_work

  stage=$(mktemp -d "${TMPDIR:-/tmp}/lithium-pack.XXXXXX")
  trap 'rm -rf "$stage"' EXIT
  : >"$stage/entries"
  local list=()
  while IFS= read -r p; do list+=("$p"); done < <(env_files)
  list+=("${SECRETS[@]}" "${FILES[@]}")
  if [[ -z $no_media ]]; then list+=("${MEDIA[@]}"); fi
  if [[ -n $with_offline ]]; then list+=("${OFFLINE[@]}"); fi

  for p in "${list[@]}"; do
    src=$(src_of "$p")
    if [[ ! -e $src ]]; then
      warn "Not found, skipped: $src"
      continue
    fi
    key=$(key_of "$p")
    link "$src" "$stage/$key"
    echo "$key" >>"$stage/entries"
  done
  for p in "${DATA_DIRS[@]}"; do
    src=$(src_of "$p")
    if [[ ! -d $src ]]; then
      warn "Not found, skipped: $src"
      continue
    fi
    key=$(key_of "$p")
    mkdir -p "$stage/$key"
    rsync -a "${DATA_EXCLUDES[@]/#/--exclude=}" "$src/" "$stage/$key/"
    while IFS= read -r -d '' db; do # a copy of a live database can be torn: back it up instead
      sqlite3 "$db" ".backup '$stage/$key/${db#"$src"/}'"
    done < <(find "$src" -name '*.db' -not -path '*/transcode/*' -not -path '*/backups-tmp/*' -print0)
    echo "$key" >>"$stage/entries"
  done
  if [[ -d $(memory_dir) ]]; then
    link "$(memory_dir)" "$stage/claude-memory"
    echo claude-memory >>"$stage/entries"
  fi
  printf 'OLD_HOME=%s\nOLD_REPO=%s\n' "$HOME" "$REPO" >"$stage/manifest"
  git -C "$REPO" worktree list >"$stage/worktrees"

  mkdir -p "$out"
  local archive="$out/lithium-dev-env.tar.enc"
  if [[ -e $archive ]]; then ask "Replace $archive?" || die "Stopped."; fi
  say "Packing $(wc -l <"$stage/entries" | tr -d ' ') items. Choose a passphrase: the new Mac asks for it."
  tar -C "$stage" -cLf - . | "$OPENSSL" enc -e "${ENC[@]}" ${PASS[@]+"${PASS[@]}"} -out "$archive.part"
  mv "$archive.part" "$archive"
  write_installer "$out"
  say "Done: $out ($(du -sh "$archive" | cut -f1))"
  echo "Copy that folder to the new Mac, then double-click \"Install Lithium dev env.command\" in it."
}

# ---------- setup ----------

load_env() { # what a new login shell would have, for tools installed during this run
  local b
  for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do
    if [[ -x $b ]]; then eval "$("$b" shellenv)"; fi
  done
  # shellcheck source=/dev/null
  if [[ -f $HOME/.cargo/env ]]; then . "$HOME/.cargo/env"; fi
  export ANDROID_HOME="$HOME/Library/Android/sdk" ANDROID_SDK_ROOT="$HOME/Library/Android/sdk"
  export JAVA_HOME="${JAVA_HOME:-/Applications/Android Studio.app/Contents/jbr/Contents/Home}"
  export PATH="$HOME/.local/bin:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
}

step() { # label, check (shell code), install (shell code): installs only after a yes
  load_env
  if (eval "$2") >/dev/null 2>&1; then
    REPORT+=("✓ $1")
    return 0
  fi
  say "Missing: $1"
  echo "  It runs: $3"
  if ask "Install it?"; then
    if (eval "$3") && load_env && (eval "$2") >/dev/null 2>&1; then
      REPORT+=("✓ $1 (installed)")
    else
      REPORT+=("✗ $1: the install failed, see above")
    fi
  else
    REPORT+=("– $1: skipped")
  fi
}

android_ok() {
  local p
  for p in "${ANDROID_PKGS[@]}"; do [[ -e $ANDROID_HOME/${p//;//} ]] || return 1; done
}
android_install() {
  local s="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
  if [[ ! -x $s ]]; then
    brew install --cask android-commandlinetools
    s=sdkmanager
  fi
  yes | "$s" --sdk_root="$ANDROID_HOME" --licenses >/dev/null
  "$s" --sdk_root="$ANDROID_HOME" "${ANDROID_PKGS[@]}"
}
avds_ok() {
  local a
  for a in "${AVDS[@]}"; do grep -qx "${a%%:*}" <<<"$(emulator -list-avds)" || return 1; done
}
avds_install() {
  local a name image
  for a in "${AVDS[@]}"; do
    name=${a%%:*} image=${a#*:}
    if ! grep -qx "$name" <<<"$(emulator -list-avds)"; then
      echo no | avdmanager create avd -n "$name" -k "${image%:*}" -d "${image##*:}"
    fi
  done
}
npm_ok() {
  local g
  for g in "${NPM_GLOBALS[@]}"; do command -v "${g#*:}" || return 1; done
}
npm_install() {
  local g pkgs=()
  for g in "${NPM_GLOBALS[@]}"; do pkgs+=("${g%:*}"); done
  npm install -g "${pkgs[@]}"
}

setup_tools() {
  say "Checking the tools"
  step "Command Line Tools" 'xcode-select -p' \
    'xcode-select --install; until xcode-select -p; do sleep 10; done'
  step "Homebrew" 'command -v brew' \
    '/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"'
  step "Homebrew tools (scripts/Brewfile)" 'brew bundle check --no-upgrade --file="$REPO/scripts/Brewfile"' \
    'brew bundle --no-upgrade --file="$REPO/scripts/Brewfile"'
  local a
  for a in "${APPS[@]}"; do
    step "${a%%:*}" "[[ -d '/Applications/${a%%:*}.app' ]]" "brew install --cask ${a#*:}"
  done
  step "Shell profile (Homebrew, Android SDK, Java in ~/.zprofile)" \
    'grep -q ">>> lithium dev env" ~/.zprofile' \
    'printf "%s\n" "# >>> lithium dev env >>>" "eval \"\$($(command -v brew) shellenv)\"" "export ANDROID_HOME=\"\$HOME/Library/Android/sdk\"" "export JAVA_HOME=\"/Applications/Android Studio.app/Contents/jbr/Contents/Home\"" "# <<< lithium dev env <<<" >>~/.zprofile'
  step "Xcode (sign in to the App Store app first)" '[[ -d /Applications/Xcode.app ]]' \
    "brew install mas && mas install $XCODE_APP_ID"
  step "Xcode selected, license accepted, first launch done" \
    '[[ $(xcode-select -p) == /Applications/Xcode.app/* ]] && xcodebuild -license check && xcodebuild -checkFirstLaunchStatus' \
    'sudo xcode-select -s /Applications/Xcode.app && sudo xcodebuild -license accept && sudo xcodebuild -runFirstLaunch'
  step "iOS and tvOS simulators" 'xcrun simctl runtime list | grep -q "^iOS " && xcrun simctl runtime list | grep -q "^tvOS "' \
    'xcodebuild -downloadPlatform iOS && xcodebuild -downloadPlatform tvOS'
  step "Rust (rustup)" 'command -v rustup' \
    'curl --proto "=https" --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y'
  step "cargo-nextest, cargo-sweep and cargo-audit" 'cargo nextest --version && cargo sweep --version && cargo audit --version' \
    'cargo install cargo-nextest cargo-sweep cargo-audit --locked'
  step "Node 22 or later" 'node -e "process.exit(+(process.versions.node.split(\".\")[0] < 22))"' 'brew install node'
  step "Global npm tools (${NPM_GLOBALS[*]%%:*})" npm_ok npm_install
  step "Android SDK (accepts the Android SDK licenses)" android_ok android_install
  step "Android emulators (${AVDS[*]%%:*})" avds_ok avds_install
  step "Claude Code" 'command -v claude' 'curl -fsSL https://claude.ai/install.sh | bash'
}

setup_project() {
  say "Preparing the project"
  step "JavaScript packages" '[[ -f $REPO/node_modules/.modules.yaml ]]' 'pnpm -C "$REPO" install'
  step "Android SDK path (apps/android/android/local.properties)" \
    '[[ -f $REPO/apps/android/android/local.properties ]]' \
    'echo "sdk.dir=$ANDROID_HOME" >"$REPO/apps/android/android/local.properties"'
  step "impeccable hooks (.claude/settings.local.json)" '[[ -f $REPO/.claude/settings.local.json ]]' \
    'cd "$REPO" && npx impeccable install --project --providers=claude -y'
  step "Nightly e2e of the iPhone and Apple TV apps (LaunchAgent, 3:30)" \
    '[[ -f ~/Library/LaunchAgents/com.lithium.e2e-nightly.plist ]]' 'node "$REPO/scripts/e2e-nightly.mjs" install'
  step "GitHub login (gh)" 'gh auth status' 'gh auth login'
  step "Cloudflare login (wrangler)" 'pnpm -C "$REPO" --filter site exec wrangler whoami | grep -q "You are logged in"' \
    'pnpm -C "$REPO" --filter site exec wrangler login'
}

# ---------- restore ----------

place() { # put one restored entry where it belongs, asking before replacing what differs
  local src=$1 dst=$2
  if [[ -e $dst || -L $dst ]]; then
    if diff -rq "$src" "$dst" >/dev/null 2>&1; then return 0; fi
    if ! ask "Replace $dst with the packed one?"; then
      REPORT+=("– kept $dst")
      return 0
    fi
    rm -rf "$dst"
  fi
  mkdir -p "$(dirname "$dst")"
  mv "$src" "$dst"
}

rewrite_paths() { # db, old home, new home: paths stored under the old home move to the new one
  local db=$1 old=${2//\'/\'\'}/ new=${3//\'/\'\'}/ t c sql=
  while IFS='|' read -r t c; do
    sql+="UPDATE \"$t\" SET \"$c\" = replace(\"$c\", '$old', '$new') WHERE instr(\"$c\", '$old') > 0;"
  done < <(sqlite3 "$db" "SELECT m.name, p.name FROM sqlite_master m, pragma_table_info(m.name) p
    WHERE m.type = 'table' AND m.sql NOT LIKE 'CREATE VIRTUAL%' AND upper(p.type) = 'TEXT'")
  sqlite3 "$db" "BEGIN; $sql COMMIT;"
}

restore_files() {
  local archive=$1 key dst old_home p db
  tmp=$(mktemp -d "$HOME/.lithium-restore.XXXXXX") # same disk as the targets: moving is instant
  trap 'rm -rf "$tmp"' EXIT
  say "Unpacking $archive (asks for its passphrase)"
  "$OPENSSL" enc -d "${ENC[@]}" ${PASS[@]+"${PASS[@]}"} -in "$archive" | tar -C "$tmp" -xpf - ||
    die "Wrong passphrase or damaged archive: nothing was changed."

  say "Putting the files back"
  while IFS= read -r key <&3; do # stdin stays free for the questions
    case $key in
    *..*) warn "Skipped unsafe entry $key" && continue ;;
    home/*) dst="$HOME/${key#home/}" ;;
    repo/*) dst="$REPO/${key#repo/}" ;;
    claude-memory) dst=$(memory_dir) ;;
    *) warn "Skipped unknown entry $key" && continue ;;
    esac
    place "$tmp/$key" "$dst"
  done 3<"$tmp/entries"
  for p in "${SECRETS[@]}"; do
    if [[ -e $(src_of "$p") ]]; then chmod -R go-rwx "$(src_of "$p")"; fi
  done

  old_home=$(sed -n 's/^OLD_HOME=//p' "$tmp/manifest")
  if [[ -n $old_home && $old_home != "$HOME" ]]; then
    say "Your home moved from $old_home to $HOME: updating the paths the test servers stored"
    for p in "${DATA_DIRS[@]}"; do
      for db in "$(src_of "$p")"/*.db; do
        if [[ -f $db ]]; then rewrite_paths "$db" "$old_home" "$HOME"; fi
      done
    done
    OLD="$old_home/" NEW="$HOME/" perl -pi -e 's/\Q$ENV{OLD}\E/$ENV{NEW}/g' \
      "$HOME/Library/Application Support/computer.lithium.server/settings.json" 2>/dev/null || true
  fi
  REPORT+=("✓ Files put back")
  WORKTREES=$(sed 1d "$tmp/worktrees")
}

health() {
  say "Checking that the project builds"
  local p db
  if (cd "$REPO" && cargo build -p lithium-server); then REPORT+=("✓ Server builds"); else REPORT+=("✗ Server doesn't build"); fi
  if (cd "$REPO" && pnpm typecheck); then REPORT+=("✓ Typecheck passes"); else REPORT+=("✗ Typecheck fails"); fi
  for p in "${DATA_DIRS[@]}"; do
    for db in "$(src_of "$p")"/*.db; do
      if [[ ! -f $db ]]; then continue; fi
      if [[ $(sqlite3 "$db" 'pragma integrity_check') == ok ]]; then REPORT+=("✓ $db"); else REPORT+=("✗ $db is damaged"); fi
    done
  done
}

restore() {
  local files_only='' archive=''
  for a in "$@"; do
    case $a in --files-only) files_only=1 ;; *) archive=$a ;; esac
  done
  [[ -f $archive ]] || die "Usage: dev-env.sh restore [--files-only] <lithium-dev-env.tar.enc>"
  archive=$(cd "$(dirname "$archive")" && pwd)/$(basename "$archive")
  WORKTREES=
  if [[ -z $files_only ]]; then setup_tools; fi
  restore_files "$archive"
  if [[ -z $files_only ]]; then
    setup_project
    health
  fi
  report
  if [[ -n $WORKTREES ]]; then
    printf '\nYour other worktrees, to recreate from their pushed branches (git worktree add <path> <branch>):\n%s\n' "$WORKTREES"
  fi
  echo "Open a new Terminal so it picks up ~/.zprofile, then start the Lithium server app."
}

report() {
  say "Summary"
  printf '%s\n' ${REPORT[@]+"${REPORT[@]}"}
}

case ${1:-} in
pack) shift && pack "$@" ;;
setup) setup_tools && setup_project && report ;;
restore) shift && restore "$@" ;;
*) sed -n '2,5p' "$0" && exit 1 ;;
esac
