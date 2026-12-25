#!/bin/bash
# 编译「数码世界.app」（原生窗口壳，加载常驻服务 cn.personal-ai-workbench.server 的本地页面；常驻菜单栏，带划词翻译）。
#   bash desktop/app-shell/build.sh                  试装到 work/app-shell/数码世界试装.app（编号也和正式版不同，见 identity.sh）
#   bash desktop/app-shell/build.sh ~/Applications   装成正式应用（用本机固定证书签名，没有证书就停下）
# 环境变量 WORKBENCH_URL 可改加载地址（默认 http://127.0.0.1:5178/）。
# 目标位置已有别的「数码世界.app」（例如 Safari 网页应用）时不覆盖，先备份移走再装。
set -euo pipefail
project_dir="$(cd "$(dirname "$0")/../.." && pwd)"
output_dir="${1:-$project_dir/work/app-shell}"
url="${WORKBENCH_URL:-http://127.0.0.1:5178/}"
. "$project_dir/desktop/app-shell/identity.sh"
mkdir -p "$output_dir"
output_dir="$(cd "$output_dir" && pwd)"
bundle_id="$(app_identity "$output_dir" | sed -n 1p)"
app_name="$(app_identity "$output_dir" | sed -n 2p)"
signer="$(app_signer "$bundle_id")"
# 目标其实是「应用程序」，只是换了写法（小写、符号链接）：会被认成试装版，和正式版混在一起，要求写标准路径
if [ "$bundle_id" != "$OFFICIAL_ID" ]; then
  for apps in /Applications "$HOME/Applications"; do
    [ ! "$output_dir" -ef "$apps" ] || { echo "$output_dir 就是 $apps，请直接写 $apps" >&2; exit 2; }
  done
fi
app_dir="$output_dir/$app_name.app"
if [ -e "$app_dir" ]; then
  existing="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app_dir/Contents/Info.plist" 2>/dev/null || true)"
  [ "$existing" = "$bundle_id" ] || { echo "$app_dir 已存在且不是本外壳（$existing），先备份移走再装" >&2; exit 2; }
fi
# 没有证书就在编译前停下，不退回临时签名：那样装一次，辅助功能和屏幕录制的授权就作废一次
if [ "$signer" != - ] && ! /usr/bin/security find-identity -p codesigning 2>/dev/null | grep -F "\"$signer\"" >/dev/null; then
  echo "没找到签名证书「$signer」，没有打包，已装的那份没动。先按驿窗项目的说明装好证书再来" >&2; exit 2
fi
work="$project_dir/work/app-shell/build"
rm -rf "$work"
mkdir -p "$work/数码世界.app/Contents/MacOS" "$work/数码世界.app/Contents/Resources" "$work/AppIcon.iconset"
# SwiftPM 构建：划词逻辑在 DigitalWorldCore（swift test 覆盖），取字与替换直接用系统辅助功能，无第三方依赖。中间产物放 work/，不进仓库。
/usr/bin/xcrun swift build -c release --package-path "$project_dir/desktop/app-shell" --scratch-path "$project_dir/work/app-shell/spm"
cp "$project_dir/work/app-shell/spm/release/DigitalWorld" "$work/数码世界.app/Contents/MacOS/DigitalWorld"
for size in 16 32 128 256 512; do
  /usr/bin/sips -z "$size" "$size" "$project_dir/desktop/app-icon/source-1024.png" --out "$work/AppIcon.iconset/icon_${size}x${size}.png" >/dev/null
  /usr/bin/sips -z $((size * 2)) $((size * 2)) "$project_dir/desktop/app-icon/source-1024.png" --out "$work/AppIcon.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
/usr/bin/iconutil -c icns "$work/AppIcon.iconset" -o "$work/数码世界.app/Contents/Resources/AppIcon.icns"
cat > "$work/数码世界.app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleName</key><string>$app_name</string><key>CFBundleDisplayName</key><string>$app_name</string><key>CFBundleIdentifier</key><string>$bundle_id</string><key>CFBundleExecutable</key><string>DigitalWorld</string><key>CFBundleIconFile</key><string>AppIcon</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleShortVersionString</key><string>1.0</string><key>CFBundleVersion</key><string>$(git -C "$project_dir" rev-parse --short HEAD)</string><key>LSMinimumSystemVersion</key><string>14.0</string><key>NSAccessibilityUsageDescription</key><string>划词翻译要读取你在其他应用里选中的文字，并在你点「替换」时把译文写回输入框。</string><key>NSHighResolutionCapable</key><true/><key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict><key>WorkbenchURL</key><string>$url</string></dict></plist>
PLIST
/usr/bin/codesign --force --sign "$signer" "$work/数码世界.app"
/usr/bin/codesign --verify --strict "$work/数码世界.app"
rm -rf "$app_dir"
mv "$work/数码世界.app" "$app_dir"
touch "$app_dir"   # 让访达和程序坞刷新图标
# 旧脚本编的试装版叫「数码世界.app」，编号和正式版一样，打开一次系统就会再登记一份
old_dir="$output_dir/数码世界.app"
if [ "$bundle_id" != "$OFFICIAL_ID" ] && [ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$old_dir/Contents/Info.plist" 2>/dev/null || true)" = "$OFFICIAL_ID" ]; then
  echo "提示：$old_dir 的编号和正式版相同，试装请打开「$app_name.app」（#238）" >&2
fi
printf '%s\n' "$app_dir"
