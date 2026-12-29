#!/usr/bin/env bash
# Run under Git Bash or Linux from a checkout. No SSH, GitHub or release artifacts needed.
set -euo pipefail
project=$(cd "$(dirname "$0")/../.." && pwd -P)
temp=$(cd "${TMPDIR:-/tmp}" && pwd -P)
scratch=$(mktemp -d "$temp/xizhou-site.XXXXXXXX")
[[ "$scratch" == "$temp"/xizhou-site.???????? ]] || exit 1
trap 'rm -rf -- "$scratch"' EXIT
cd "$scratch"
mkdir -p host/public source/v1 source/v2
printf 'old release' > source/v1/installer
printf 'new release' > source/v2/installer

publish() {
  local tag=$1
  (cd source && tar -cf - index.html "$tag/installer") |
    bash "$project/site/publish.sh" "$scratch/host" "$tag" "$checks"
}

for tag in v1 v2; do
  printf '%s' "$tag" > source/index.html
  checks=$(cd source && sha256sum index.html "$tag/installer")
  if [[ "$tag" == v2 ]]; then
    if bash "$project/site/publish.sh" "$scratch/host" "$tag" "$checks" </dev/null 2>error; then exit 1; fi
    printf 'truncated' > source/v2/installer
    if publish v2 >error 2>&1; then exit 1; fi
    [[ $(cat host/public/index.html) == v1 && ! -e host/public/v2 ]]
    printf 'new release' > source/v2/installer
  fi
  publish "$tag"
  [[ $(cat host/public/index.html) == "$tag" ]]
done
publish v2
[[ $(cat host/previous.html) == v1 && $(cat host/public/v1/installer) == 'old release' ]]
printf 'conflicting release' > source/v2/installer
printf 'changed' > source/index.html
checks=$(cd source && sha256sum index.html v2/installer)
if publish v2 >error 2>&1; then exit 1; fi
[[ $(cat host/public/index.html) == v2 && $(cat host/public/v2/installer) == 'new release' ]]
[[ $(cat host/previous.html) == v1 && -z $(find host -maxdepth 1 -name 'incoming.*' -print -quit) ]]
# A new homepage may use new demo files while keeping the same verified installer.
printf 'new release' > source/v2/installer
for id in 11111111111111111111 22222222222222222222; do
  dir="demo-$id"
  mkdir "source/$dir"
  printf '%s' "$id" > "source/$dir/demo.js"
  printf '%s' "$dir" > source/index.html
  checks=$(cd source && sha256sum index.html v2/installer "$dir/demo.js")
  (cd source && tar -cf - index.html v2/installer "$dir/demo.js") |
    bash "$project/site/publish.sh" "$scratch/host" v2 "$checks"
done
[[ $(cat host/previous.html) == demo-11111111111111111111 ]]
[[ -f host/public/$(cat host/previous.html)/demo.js ]]
printf 'wrong bytes' > "source/$dir/demo.js"
printf 'do not publish' > source/index.html
checks=$(cd source && sha256sum index.html v2/installer "$dir/demo.js")
if (cd source && tar -cf - index.html v2/installer "$dir/demo.js") |
   bash "$project/site/publish.sh" "$scratch/host" v2 "$checks" >error 2>&1; then exit 1; fi
[[ $(cat host/public/index.html) == "$dir" && $(cat host/public/"$dir"/demo.js) == "$id" ]]
echo 'PASS: publish, repeat, partial upload, mismatch, retained downloads, demo files and rollback page'
