import AppKit
import SwiftUI

/// The app: a window to connect the phone. Its icon is in the Dock as long as it runs, window or not, and a small face is in the menu bar.
@MainActor final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, NSMenuDelegate {
    let studio = Studio()
    private var window: NSWindow?
    private var item: NSStatusItem?
    private lazy var settings = SettingsWindow(studio)

    func applicationDidFinishLaunching(_ note: Notification) {
        NSApp.mainMenu = makeMenu()
        if offerToMove() { return }
        studio.start()
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        let icon = Bundle.main.image(forResource: "menubar")
        icon?.size = NSSize(width: 18, height: 18)
        icon?.isTemplate = true
        item.button?.image = icon
        item.button?.setAccessibilityLabel("Yappy.mov")
        let menu = NSMenu()
        menu.delegate = self
        item.menu = menu
        self.item = item
        // Opened by the Mac at login: without a window, but in the Dock like any other app.
        let event = NSAppleEventManager.shared().currentAppleEvent
        let atLogin = event?.eventID == kAEOpenApplication && event?.paramDescriptor(forKeyword: keyAEPropData)?.enumCodeValue == keyAELaunchedAsLogInItem
        if !atLogin && ProcessInfo.processInfo.environment["YAPPERBOARD_QUIET"] == nil { showWindow() }
    }

    func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool { showWindow(); return true }
    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { false }
    func applicationWillTerminate(_ note: Notification) { studio.stop() }

    @objc func showWindow() {
        if window == nil {
            let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 760, height: 470), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
            w.title = "Yappy.mov"
            w.titlebarAppearsTransparent = true
            w.titleVisibility = .hidden
            w.isReleasedWhenClosed = false
            w.contentView = NSHostingView(rootView: Main(studio: studio))
            w.contentMinSize = NSSize(width: 760, height: 470)
            w.delegate = self
            w.center()
            w.setFrameAutosaveName("Main")
            window = w
        }
        window?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        studio.watched = true
    }
    func windowWillClose(_ note: Notification) {
        // The app goes on, so that the phone finds this Mac. A click on its icon in the Dock opens the window again.
        studio.watched = false
        studio.tour = nil
    }

    // MARK: Menus

    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        let line: String
        if studio.trouble != nil { line = "Yappy.mov needs your help" }
        else if let v = studio.working { line = "Making “\(v.title.prefix(40))”: \(Int(v.percent ?? 0))%" }
        else if let s = studio.status?.setup { line = studio.status?.ready.map({ $0.ready == false }) ?? (s.claude != "ready") ? "Not set up yet" : s.phone == nil ? "Waiting for your phone" : "Ready for your next recording" }
        else { line = "Starting…" }
        let state = NSMenuItem(title: line, action: nil, keyEquivalent: "")
        state.isEnabled = false
        menu.addItem(state)
        menu.addItem(.separator())
        menu.addItem(command("Show Yappy.mov", #selector(showWindow), ""))
        menu.addItem(command("Settings…", #selector(showSettings), ","))
        menu.addItem(command("Show Setup Again", #selector(showSetup), ""))
        menu.addItem(.separator())
        menu.addItem(command("Show Videos in Finder", #selector(showVideos), ""))
        if studio.status?.broll != nil {
            let set = studio.status?.broll?.isSet == true
            if set { menu.addItem(command("Show B-roll in Finder", #selector(showBroll), "")) }
            menu.addItem(command(set ? "Change B-roll Folder…" : "Set Up B-roll Folder…", #selector(chooseBroll), ""))
        }
        if let m = studio.status?.music {
            if m.isSet { menu.addItem(command("Show Music in Finder", #selector(showMusic), "")) }
            menu.addItem(command(m.isSet ? "Change Music Folder…" : "Set Up Music Folder…", #selector(chooseMusic), ""))
        }
        menu.addItem(.separator())
        let login = command("Open at Login", #selector(toggleLogin), "")
        login.state = studio.opensAtLogin ? .on : .off
        menu.addItem(login)
        menu.addItem(.separator())
        menu.addItem(NSMenuItem(title: "Quit Yappy.mov", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"))
    }
    private func command(_ title: String, _ action: Selector, _ key: String) -> NSMenuItem {
        let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
        i.target = self
        return i
    }
    @objc func showSettings() { settings.show() }
    /// The pages everybody sees on the first day.
    @objc func showSetup() { studio.tour = 0; showWindow() }
    @objc func showVoices() { settings.show(.sound) }
    /// From the main window, to where the model is chosen.
    @objc func showModels() { settings.show(.ai) }
    /// The phones, and the code for another one.
    @objc func showPhone() { settings.show(.phone) }
    @objc func showVideos() { studio.showVideos() }
    @objc func showBroll() { studio.showBroll() }
    @objc func chooseBroll() { studio.chooseBroll() }
    @objc func showMusic() { studio.showMusic() }
    @objc func chooseMusic() { studio.chooseMusic() }
    @objc func toggleLogin() { studio.openAtLogin(!studio.opensAtLogin) }

    private func makeMenu() -> NSMenu {
        let bar = NSMenu()
        func add(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
            let top = NSMenuItem(), m = NSMenu(title: title)
            items.forEach(m.addItem)
            top.submenu = m
            bar.addItem(top)
            return m
        }
        let others = NSMenuItem(title: "Hide Others", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        others.keyEquivalentModifierMask = [.command, .option]
        _ = add("Yappy.mov", [
            NSMenuItem(title: "About Yappy.mov", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: ""), .separator(),
            command("Settings…", #selector(showSettings), ","), command("Show Setup Again", #selector(showSetup), ""), .separator(),
            NSMenuItem(title: "Hide Yappy.mov", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h"), others,
            NSMenuItem(title: "Show All", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: ""), .separator(),
            NSMenuItem(title: "Quit Yappy.mov", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"),
        ])
        _ = add("File", [command("Show Videos in Finder", #selector(showVideos), "o"), command("Show B-roll in Finder", #selector(showBroll), ""), command("B-roll Folder…", #selector(chooseBroll), ""), command("Music Folder…", #selector(chooseMusic), ""), command("Connect Another Phone…", #selector(showPhone), ""), .separator(), NSMenuItem(title: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")])
        // Without this menu nothing can be pasted, and a key is always pasted.
        _ = add("Edit", [
            NSMenuItem(title: "Undo", action: Selector(("undo:")), keyEquivalent: "z"), .separator(),
            NSMenuItem(title: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x"), NSMenuItem(title: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c"),
            NSMenuItem(title: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v"), NSMenuItem(title: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a"),
        ])
        NSApp.windowsMenu = add("Window", [NSMenuItem(title: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m"), command("Yappy.mov", #selector(showWindow), "0")])
        return bar
    }

    // MARK: Into the Applications folder

    /// Opened from the download itself it would stop as soon as that is put away. It offers to move, and goes on from there.
    private func offerToMove() -> Bool {
        let here = Bundle.main.bundleURL.path
        guard here.hasPrefix("/Volumes/") || here.contains("/AppTranslocation/"), ProcessInfo.processInfo.environment["YAPPERBOARD_STAY"] == nil else { return false }
        let ask = NSAlert()
        ask.messageText = "Move Yappy to your Applications folder?"
        ask.informativeText = "It works from there, and you can throw the download away afterwards."
        ask.addButton(withTitle: "Move to Applications")
        ask.addButton(withTitle: "Quit")
        NSApp.activate(ignoringOtherApps: true)
        guard ask.runModal() == .alertFirstButtonReturn else { NSApp.terminate(nil); return true }
        let fm = FileManager.default, to = URL(fileURLWithPath: "/Applications/Yappy.app")
        do {
            if fm.fileExists(atPath: to.path) { try fm.trashItem(at: to, resultingItemURL: nil) }
            try fm.copyItem(at: Bundle.main.bundleURL, to: to)
            let open = NSWorkspace.OpenConfiguration()
            open.createsNewApplicationInstance = true
            NSWorkspace.shared.openApplication(at: to, configuration: open) { _, _ in DispatchQueue.main.async { NSApp.terminate(nil) } }
        } catch {
            let sorry = NSAlert()
            sorry.messageText = "Yappy couldn’t be moved."
            sorry.informativeText = "Drag it into your Applications folder yourself, then open it there."
            sorry.runModal()
            NSApp.terminate(nil)
        }
        return true
    }
}

let app = NSApplication.shared
let delegate = MainActor.assumeIsolated { AppDelegate() }
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
