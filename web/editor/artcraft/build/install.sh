set -euo pipefail
target=$1/out/vs/artcraft
test -d "$1/out/vs"
checksum=2b2858e49a96ac6d98c829a3fb99b787d712f1f6956186ac2f9a41370e9f952d
archive=${ARTCRAFT_ARCHIVE:-.build/artcraft-$checksum.tar.gz}
if [[ ${2:-} == --dev && -f "$target/.$checksum" ]]; then
	exit 0
fi
download=
if [[ ! -s "$archive" ]]; then
	mkdir -p "$(dirname "$archive")"
	download=$(mktemp "$archive.XXXXXXXX")
	trap 'rm -f "$download"' EXIT
	curl -fsSL --retry 4 https://github.com/xLongLink/vswork/releases/download/artcraft-1/artcraft.tar.gz -o "$download"
fi
hash=$(bun -e 'const hash = new Bun.CryptoHasher("sha256"); for await (const chunk of Bun.stdin.stream()) hash.update(chunk); console.log(hash.digest("hex"))' < "${download:-$archive}")
test "$hash" = "$checksum"
if [[ -n "${download:-}" ]]; then
	mv "$download" "$archive"
fi
mkdir -p "$target"
tar -xzf "$archive" -C "$target"
test -s "$target/wordcraft/wordcraft_bg.wasm"
if [[ ${2:-} == --dev ]]; then
	touch "$target/.$checksum"
fi
