#!/bin/sh
# Refuses customer names, other products' names and the owner's private identifiers (account ids, addresses and
# hosts) in Kanati LMS. The terms themselves are private: locally they come
# from the gitignored *-terms.local.md and private-identifiers.local.md files, on GitHub from the PROTECTED_TERMS
# secret. One term per line; whole words, ignoring case.
#   check-terms.sh staged          the changes about to be committed
#   check-terms.sh message FILE    a commit message
#   check-terms.sh all             every file in the repository
set -eu
root="$(git rev-parse --show-toplevel)"
# The private lists live in the main checkout; another checkout of the same repository reads them from there.
main="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"
terms="$( { printf '%s\n' "${PROTECTED_TERMS:-}"; for d in "$root" "$main"; do cat "$d"/customer-terms.local.md "$d"/other-products-terms.local.md "$d"/private-identifiers.local.md 2>/dev/null || true; done; } \
  | grep -v '^#' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//' | grep -v '^$' || true)"
if [ -z "$terms" ]; then
  # A pull request from someone else's copy of the repository, or from the update reminder (Dependabot), is never
  # given the secret. Its check passes with a notice, and the full check runs on main once it is merged, before any release.
  if [ -n "${CI:-}" ] && [ "${TERMS_FROM_FORK:-}" = "true" ]; then
    echo "::notice title=Private names list not checked::This pull request comes from a fork or from Dependabot, and GitHub gives neither the private list of names. The full check runs on main after merging, and a release needs it to pass."
    exit 0
  fi
  if [ -n "${CI:-}" ]; then echo "No protected terms available: set the PROTECTED_TERMS secret."; exit 1; fi
  exit 0
fi
pattern="$(printf '%s\n' "$terms" | sed 's/[][\.*^$+?(){}|/]/\\&/g' | paste -sd '|' -)"
pattern="(^|[^[:alnum:]])($pattern)([^[:alnum:]]|$)"
refuse() { echo "Refused: $1 Kanati LMS must not name customers, other products or private accounts and addresses."; exit 1; }
case "${1:-}" in
  staged)
    hits="$(git diff --cached -U0 --no-color | grep '^+' | grep -v '^+++' | grep -iE "$pattern" | head -5 || true)"
    [ -z "$hits" ] || { printf '%s\n' "$hits"; refuse "these changes name a protected term."; } ;;
  message)
    ! grep -v '^#' "$2" | grep -qiE "$pattern" || refuse "the commit message names a protected term." ;;
  all)
    hits="$(git ls-files -z | xargs -0 grep -IinE "$pattern" -- 2>/dev/null | head -20 || true)"
    [ -z "$hits" ] || { printf '%s\n' "$hits" | cut -c1-200; refuse "these files name a protected term."; } ;;
  *) echo "Usage: check-terms.sh staged | message FILE | all"; exit 2 ;;
esac
