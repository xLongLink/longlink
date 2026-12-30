#!/usr/bin/env bash
set -eo pipefail

app=$1
pkg=$app-web
binary=$pkg
bindgen=wasm-bindgen
case $app in
	anicraft) pkg=$app; binary=$app ;;
	effectcraft|filmcraft|lightcraft) binary=${app}_web ;;
	materialcraft|photocraft) bindgen=/bindgen130/wasm-bindgen ;;
esac

mkdir "$app"
cd "$app"
tar xzf "/tmp/$app.tar.gz" --strip-components=1
git apply "/patches/$app/editor-only.patch"
if [[ -f /patches/$app/document.rs ]]; then
	cp "/patches/$app/document.rs" .
fi
# Build scripts can embed the source path from an earlier checkout in the shared Cargo cache.
find . -name build.rs -exec touch {} +
for input in fonts i18n; do
	archive=/tmp/$app-$input.tar.gz
	if [[ -f $archive ]]; then
		export "CRAFT_${input^^}_DIR=$PWD/release-$input"
		mkdir "release-$input"
		tar xzf "$archive" --strip-components=1 -C "release-$input"
	fi
done
export CARGO_TARGET_DIR=/src/target RUSTUP_TOOLCHAIN="$RUST_VERSION"
cargo build --locked --release --target wasm32-unknown-unknown -p "$pkg" -j 4
out=/editors/$app
"$bindgen" --target web --no-typescript --remove-name-section --out-dir "$out" --out-name "$app" \
	"$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/$binary.wasm"
if [[ $app == materialcraft ]]; then cp -r assets/sbs "$out/"; fi
if [[ -f packaging/env.sh ]]; then source packaging/env.sh; else source packaging/common.sh; fi
copy_docs "$out"
