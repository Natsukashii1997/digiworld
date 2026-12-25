/// 收到退出指令时是真退出，还是只收起窗口（#245）。
public enum QuitRules {
    /// 从程序坞退出（右键图标选「退出」、⌘Tab 选中后按 Q）只收起窗口：整个退掉的话，轮盘、划词、剪贴板历史会一起停，界面上又看不出来。
    /// sender 是发来退出指令的应用编号。菜单里的「退出数码世界」、⌘Q、授权后的自动重启不经过这种指令，传 nil；关机和注销是 loginwindow 发的。这些都照常退出。
    public static func tucks(sender: String?) -> Bool { sender == "com.apple.dock" }
}
