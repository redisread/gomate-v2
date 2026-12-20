# Sourced by generated Git hooks from the worktree root. Resolve the local
# dependency from this worktree so shared hooks never use another worktree's
# lefthook binary (worktrees share .git/hooks but have their own node_modules).
repo_top="$(git rev-parse --show-toplevel 2>/dev/null)" || repo_top=""
lefthook_bin="${repo_top:+$repo_top/node_modules/lefthook/bin/index.js}"

lf_pick() {
  for lf_candidate in "$@"; do
    if [ -f "$lf_candidate" ]; then
      lefthook_bin="$lf_candidate"
      return 0
    fi
  done
  return 1
}

case "$(uname -s 2>/dev/null)" in
  MINGW* | MSYS* | CYGWIN*)
    if [ -n "$repo_top" ]; then
      case "$(uname -m 2>/dev/null)" in
        aarch64 | arm64) lf_arch="arm64" ;;
        x86_64 | amd64) lf_arch="x64" ;;
        *) lf_arch="*" ;;
      esac
      lf_pick "$repo_top"/node_modules/lefthook-windows-"$lf_arch"/bin/lefthook.exe ||
        lf_pick "$repo_top"/node_modules/.pnpm/lefthook-windows-"$lf_arch"@*/node_modules/lefthook-windows-"$lf_arch"/bin/lefthook.exe ||
        lf_pick "$repo_top"/node_modules/lefthook-windows-*/bin/lefthook.exe ||
        lf_pick "$repo_top"/node_modules/.pnpm/lefthook-windows-*/node_modules/lefthook-windows-*/bin/lefthook.exe ||
        lf_pick "$repo_top/node_modules/.bin/lefthook.exe" ||
        true
      unset lf_arch
    fi
    ;;
esac

# pnpm layout: node_modules/lefthook is a symlink into .pnpm; the wrapper
# bin/index.js spawns the platform package resolved from that symlink.
if [ -n "$repo_top" ]; then
  lf_pick \
    "$repo_top/node_modules/lefthook/bin/index.js" \
    "$repo_top"/node_modules/.pnpm/lefthook@*/node_modules/lefthook/bin/index.js \
    "$repo_top/node_modules/.bin/lefthook" || true
fi

unset -f lf_pick
unset lf_candidate repo_top

if [ ! -f "$lefthook_bin" ]; then
  echo "lefthook is missing in this worktree; commit checks cannot run." >&2
  echo "Run pnpm install in the repository root, then retry the commit." >&2
  exit 1
fi
export LEFTHOOK_BIN="$lefthook_bin"
unset lefthook_bin
