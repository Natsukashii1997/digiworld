/// 正在跑的是正式版还是试装版：build.sh 给试装版的编号多加 .trial（见 identity.sh，#238）。
public enum AppCopy {
    public static func trial(_ id: String?) -> Bool { id?.hasSuffix(".trial") == true }
    /// 剪贴板历史库在「应用程序支持」里的位置。试装版的偏好设置是另一份，不知道正式版暂停了记录、排除了哪些应用，所以不往正式的库里写。
    public static func clipboardStore(_ id: String?) -> String {
        trial(id) ? "digiworld/clipboard-trial/history.sqlite" : "digiworld/clipboard/history.sqlite"
    }
}
