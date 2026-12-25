// 正式版和试装版怎么分、各用哪份剪贴板历史库（#238）。
import Testing
@testable import DigitalWorldCore

@Suite struct AppCopyTests {
    @Test func officialKeepsItsStore() {
        #expect(!AppCopy.trial("cn.personal-ai-workbench.app"))
        #expect(AppCopy.clipboardStore("cn.personal-ai-workbench.app") == "digiworld/clipboard/history.sqlite")
        #expect(AppCopy.clipboardStore(nil) == "digiworld/clipboard/history.sqlite")
    }
    @Test func trialUsesItsOwnStore() {
        #expect(AppCopy.trial("cn.personal-ai-workbench.app.trial"))
        #expect(AppCopy.clipboardStore("cn.personal-ai-workbench.app.trial") == "digiworld/clipboard-trial/history.sqlite")
    }
}
