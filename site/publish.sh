# Executed over SSH with a tar stream on stdin. Only public/ is served by Caddy.
set -euo pipefail
root=$1
tag=$2
checks=$3
cd "$root"
root=$(pwd -P)
test -d public && test -w public || { echo "Missing writable public/ site directory" >&2; exit 1; }
umask 022
stage=$(mktemp -d "$root/incoming.XXXXXXXX")
[[ "$stage" == "$root"/incoming.???????? ]] || exit 1
trap 'rm -rf -- "$stage"' EXIT
tar -xf - -C "$stage"
(cd "$stage" && sha256sum --check --strict - <<< "$checks")
chmod 755 "$stage/$tag"
chmod 644 "$stage/index.html" "$stage/$tag/"*

# Do not replace a running installer's bytes or break old download URLs.
if test -e "public/$tag"; then
  (cd public && tail -n +2 <<< "$checks" | sha256sum --check --strict -)
else
  mv -T "$stage/$tag" "public/$tag"
fi
if test -f public/index.html && ! cmp -s public/index.html "$stage/index.html"; then
  cp public/index.html "$stage/previous.html"
  mv -f "$stage/previous.html" previous.html
fi
mv -f "$stage/index.html" public/index.html
