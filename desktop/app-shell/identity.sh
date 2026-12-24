# 编到哪里，决定这一份是正式版还是试装版。只定义函数，由 build.sh 和测试引用。
# 两种要用不同的编号：系统设置的「退出并重新打开」按编号找应用，几份同号时会拉起别的那份（#238）。
# 正式版的位置和外壳里 Resident.installed 认的一致，编号和 server/desktop-app.mjs 的 BUNDLE_ID 一致。
OFFICIAL_ID=cn.personal-ai-workbench.app

# app_identity <目标目录，绝对路径>：输出两行，编号和名字
app_identity() {
  case "$1/" in
    /Applications/*|"$HOME"/Applications/*) printf '%s\n' "$OFFICIAL_ID" 数码世界 ;;
    *) printf '%s\n' "$OFFICIAL_ID.trial" 数码世界试装 ;;
  esac
}

# app_replaceable <这次的编号> <已有那份的编号>：能不能直接覆盖。试装目录里旧脚本编的那份用的是正式版编号，也能覆盖
app_replaceable() {
  [ "$2" = "$1" ] || { [ "$1" = "$OFFICIAL_ID.trial" ] && [ "$2" = "$OFFICIAL_ID" ]; }
}
