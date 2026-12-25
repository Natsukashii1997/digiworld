# 编到哪里，决定这一份是正式版还是试装版。只定义函数，由 build.sh 和测试引用。
# 两种要用不同的编号：系统设置的「退出并重新打开」按编号找应用，几份同号时会拉起别的那份（#238）。
# 正式版的位置和外壳里 Resident.installed 认的一致，编号和 server/desktop-app.mjs 的 BUNDLE_ID 一致；
# 试装版的 .trial 结尾和 Sources/DigitalWorldCore/AppCopy.swift 认的一致。
OFFICIAL_ID=cn.personal-ai-workbench.app

# app_identity <目标目录，绝对路径>：输出两行，编号和名字（名字也是应用包的文件名，访达和系统设置按它显示）
app_identity() {
  case "$1/" in
    /Applications/*|"$HOME"/Applications/*) printf '%s\n' "$OFFICIAL_ID" 数码世界 ;;
    *) printf '%s\n' "$OFFICIAL_ID.trial" 数码世界试装 ;;
  esac
}

# 正式版用本机自签的固定证书（和磁盘瘦身、驿窗同一张）：系统按「编号 + 证书」认应用，重装不掉授权（#249）。
# 试装版用临时签名（-），不跟着拿到正式版的授权。
OFFICIAL_SIGNER="PostPane Local Signing"

# app_signer <编号>：输出 codesign --sign 要用的身份
app_signer() {
  case "$1" in
    "$OFFICIAL_ID") printf '%s\n' "$OFFICIAL_SIGNER" ;;
    *) printf '%s\n' - ;;
  esac
}
