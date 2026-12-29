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
chmod 644 "$stage/index.html"

# Check existing directories before publishing either one. Old pages may still use both.
shopt -s nullglob
dirs=("$stage/$tag" "$stage"/demo-*)
for dir in "${dirs[@]}"; do
  name=${dir##*/}
  [[ "$name" == "$tag" || "$name" =~ ^demo-[0-9a-f]{20}$ ]] || exit 1
  if test -e "public/$name"; then
    (cd public && awk -v prefix="$name/" 'index($2, prefix) == 1 || index($2, "*" prefix) == 1' <<< "$checks" | sha256sum --check --strict -)
  fi
done
for dir in "${dirs[@]}"; do
  target="public/${dir##*/}"
  if ! test -e "$target"; then
    chmod 755 "$dir"
    chmod 644 "$dir/"*
    mv -T "$dir" "$target"
  fi
done
if test -f public/index.html && ! cmp -s public/index.html "$stage/index.html"; then
  cp public/index.html "$stage/previous.html"
  mv -f "$stage/previous.html" previous.html
fi
mv -f "$stage/index.html" public/index.html
