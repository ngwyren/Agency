#!/usr/bin/env bash
# SessionStart hook for cloud sessions (Claude Code on the web sets CLAUDE_CODE_REMOTE=true there).
#
# On the PC and the Mac, ~/.claude/skills is the Skills repo (github.com/ngwyren/Skills), so every
# session there has its skills. A cloud session starts in a fresh VM without them. This hook:
#   1. clones that repo to ~/.claude/skills in the VM, or updates the clone when a session resumes;
#   2. links each of its skills into this repo's .claude/skills, which Claude Code watches, so they
#      load in this session beside Agency's own skills. A skill of the same name here keeps its place;
#   3. lists the links in .git/info/exclude, a file git never commits, so git status stays clean.
# Anywhere else it does nothing. SKILLS_REPO_URL can point it at another copy of the repo.

[ "$CLAUDE_CODE_REMOTE" = "true" ] || exit 0

URL=${SKILLS_REPO_URL:-https://github.com/ngwyren/Skills.git}
PROJECT=${CLAUDE_PROJECT_DIR:-$PWD}
DEST=$PROJECT/.claude/skills
SRC=$HOME/.claude/skills
OTHER=$HOME/.cache/ngwyren/skills # used when ~/.claude/skills already holds something else
BEGIN='# >>> skills from github.com/ngwyren/Skills, added by .claude/hooks/skills-repo.sh'
END='# <<< skills from github.com/ngwyren/Skills'
export GIT_TERMINAL_PROMPT=0
command -v timeout >/dev/null || timeout() { shift; "$@"; }

if [ ! -d "$SRC/.git" ] && [ -n "$(ls -A "$SRC" 2>/dev/null)" ]; then SRC=$OTHER; fi

if [ -d "$SRC/.git" ]; then
  timeout 60 git -C "$SRC" pull -q --ff-only >/dev/null 2>&1 # if this fails, the copy from before still works
else
  mkdir -p "${SRC%/*}"
  err=$(timeout 90 git clone -q --depth 1 --single-branch "$URL" "$SRC" 2>&1)
  rc=$?
  if [ $rc -ne 0 ]; then
    err=${err#*fatal: }
    [ $rc -eq 124 ] && err='no answer within 90 s'
    echo "The skills of github.com/ngwyren/Skills are not in this session: cloning the repo failed (${err%%$'\n'*}). To add them, attach that repository to the session, then run: bash .claude/hooks/skills-repo.sh"
    exit 0
  fi
fi

ours() { case $(readlink "$1") in "$HOME/.claude/skills/"* | "$OTHER/"*) return 0 ;; esac; return 1; }

mkdir -p "$DEST"
for t in "$DEST"/*; do # links to skills the repo no longer has
  if [ -L "$t" ] && [ ! -e "$t" ] && ours "$t"; then rm -f "$t"; fi
done
names=()
new=()
for f in "$SRC"/*/SKILL.md; do
  [ -f "$f" ] || continue
  d=${f%/SKILL.md}
  n=${d##*/}
  t=$DEST/$n
  if [ -L "$t" ] && [ "$t" -ef "$d" ]; then # linked already
    names+=("$n")
  elif { [ -L "$t" ] && ours "$t"; } || { [ ! -e "$t" ] && [ ! -L "$t" ]; }; then
    [ -L "$t" ] && rm -f "$t"
    new+=("$d")
    names+=("$n")
  fi
done
[ ${#new[@]} -eq 0 ] || (cd "$DEST" && ln -s "${new[@]}" .)

cd "$PROJECT" || exit 0
if EX=$(git rev-parse --git-path info/exclude 2>/dev/null); then
  pre=$(git rev-parse --show-prefix)
  mkdir -p "${EX%/*}" && touch "$EX"
  {
    awk -v b="$BEGIN" -v e="$END" '$0 == b { s = 1; next } $0 == e { s = 0; next } !s' "$EX"
    echo "$BEGIN"
    for n in "${names[@]}"; do printf '/%s.claude/skills/%s\n' "$pre" "$n"; done
    echo "$END"
  } >"$EX.tmp" && mv -f "$EX.tmp" "$EX"
fi

echo "${#names[@]} skills from github.com/ngwyren/Skills ($(git -C "$SRC" log -1 --format=%h 2>/dev/null)) are linked into .claude/skills for this session; .git/info/exclude keeps the links out of git."
exit 0
