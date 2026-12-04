# 本地 macOS 安装包

本地测试包放在仓库的 `misc/macos-packages/`，命名为 `EasyCLIProxyAPI-<应用版本>-<8位提交号>-macOS-<架构>.dmg`。`arm64` 表示 Apple Silicon，`x86_64` 表示 Intel；不要把单架构包标成通用包。保留已有包，不覆盖同名文件。`misc/` 已被 Git 忽略，推送源码和文档即可，不提交 DMG，也不用打发布标签。

## 从指定提交构建

需要 macOS、Xcode 命令行工具、Bun、Node.js、Rust/Cargo 和 Python 3；首次构建需要联网下载锁定的依赖和内核。工具版本可参考 [release 工作流](../.github/workflows/release.yml)。下面是 Apple Silicon 示例，从仓库根目录用 Bash 执行。整个构建使用指定提交的干净源码，不使用旧的 `.app`、`dist/`、Cargo `target/` 或本机运行数据。

```bash
set -euo pipefail
repo=$(git rev-parse --show-toplevel)
commit=$(git rev-parse HEAD)  # 也可指定要打包的完整提交号
short=$(git rev-parse --short=8 "$commit")
arch=arm64
target=aarch64-apple-darwin
test "$(uname -m)" = "$arch"
out="$repo/misc/macos-packages"
mkdir -p "$out"
work=$(mktemp -d "${TMPDIR:-/tmp}/ecpa-dmg.XXXXXX")
mkdir "$work/source" "$work/staging" "$work/mount"
git -C "$repo" archive "$commit" | tar -xf - -C "$work/source"
cd -P "$work/source"
version=$(node scripts/version.mjs)
name="EasyCLIProxyAPI-$version-$short-macOS-$arch.dmg"
test ! -e "$out/$name"
export CARGO_TARGET_DIR="$PWD/src-tauri/target"
release="$CARGO_TARGET_DIR/$target/release"

bun install --frozen-lockfile
bun run tauri build --ci --no-bundle --target "$target"
# 按 core-version.txt 下载当前架构的内核，校验上游 SHA-256，并生成应用清单。
bun scripts/portable.mjs --variant desktop --os darwin --arch aarch64 \
  --binary "$release/cpa-gui" --output "$work/portable" --download true
cp "$work/portable/portable-app.json" ./portable-app.json
APPLE_SIGNING_IDENTITY=- bun run tauri bundle --ci --bundles app \
  --target "$target" --config src-tauri/tauri.dmg.conf.json
ditto "$release/bundle/macos/EasyCLIProxyAPI.app" "$work/staging/EasyCLIProxyAPI.app"
ln -s /Applications "$work/staging/Applications"
bash scripts/create-macos-dmg.sh "$work/staging" "$work/$name"

# 验证实际镜像，而非只检查构建目录；不安装或启动应用。
hdiutil verify "$work/$name"
hdiutil attach -readonly -nobrowse -mountpoint "$work/mount" "$work/$name"
trap 'hdiutil detach "$work/mount"' EXIT
app="$work/mount/EasyCLIProxyAPI.app"
res="$app/Contents/Resources"
test "$(readlink "$work/mount/Applications")" = /Applications
codesign --verify --deep --strict "$app"
test "$(lipo -archs "$app/Contents/MacOS/cpa-gui")" = "$arch"
test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist")" = "$version"
cmp core-version.txt "$res/core-version.txt"
cmp portable-app.json "$res/portable-app.json"
core="CLIProxyAPI_$(tr -d '\r\n' < core-version.txt)_darwin_aarch64.tar.gz"
cmp "cpa-core/$core" "$res/cpa-core/$core"
hdiutil detach "$work/mount"
trap - EXIT

# 使用输出目录内的临时文件；只有验包成功且最终文件名未被占用才交付。
tmp=$(mktemp "$out/.dmg.XXXXXX")
trap 'rm -f "$tmp"' EXIT
cp "$work/$name" "$tmp"
ln "$tmp" "$out/$name"
rm -f "$tmp"
trap - EXIT
shasum -a 256 "$out/$name"
```

本地流程对应用使用 **ad-hoc 签名**，不上传 Apple 公证。`codesign --verify` 只验证签名完整性，不代表 Gatekeeper 已批准分发。对外发布请使用正式工作流中的 Developer ID 签名和公证步骤。
