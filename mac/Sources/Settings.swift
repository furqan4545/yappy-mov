import AppKit
import Security
import SwiftUI

/// What the settings window shows, out of the same /status that the main window reads. See docs/brain.md.
extension Studio {
    struct Brain: Decodable, Equatable {
        struct Check: Decodable, Equatable, Identifiable { var id: String; var ok: Bool?; var text: String }
        struct Tested: Decodable, Equatable { var at: Double; var ok: Bool; var seconds: Double; var usd: Double?; var model: String?; var checks: [Check]; var problem: String? }
        struct One: Decodable, Equatable, Identifiable {
            var id: String, name: String, maker: String, model: String, about: String
            var efforts: [String]
            /// yes, no, unknown
            var can: String
            var why: String?
            var tested: Tested?
            var testing: Bool
            var accountFailed: Bool { tested?.checks.contains { $0.id == "account" && $0.ok == false } ?? false }
        }
        struct Account: Decodable, Equatable { var program: String?; var version: String?; var path: String?; var signedIn: Bool; var plan: String?; var detail: String? }
        struct Accounts: Decodable, Equatable { var claude: Account; var codex: Account; var deepseek: Account }
        var chosen: String
        var effort: String
        /// What "automatic" means right now.
        var auto: String
        var brains: [One]
        /// Claude's models are paid with a key, and not with a plan.
        var claudeKey: Bool?
        var accounts: Accounts
        var one: One? { brains.first { $0.id == chosen } }
    }
    /// The models that can speak with somebody's own voice, and what this Mac can take. See docs/voice-models.md.
    struct Voices: Decodable, Equatable {
        struct Machine: Decodable, Equatable { var chip: String; var memoryGB: Double; var freeGB: Double; var macos: String }
        struct Model: Decodable, Equatable, Identifiable {
            var id: String, name: String, maker: String, about: String, languages: String
            var bytes: Double, needsGB: Double, takesGB: Double
            var credit: String?
            var can: Bool
            var why: String?
            var recommended: Bool
            /// none, loading, ready, problem
            var state: String
            var share: Double
            var problem: String?
            var chosen: Bool
            /// Another program on this Mac has the very same files.
            var here: Bool
        }
        /// What VoiceStudio can speak with, when it is open, and what it speaks our videos with.
        struct InStudio: Decodable, Equatable { var open: Bool; var has: [String]; var speaks: String? }
        var machine: Machine
        var models: [Model]
        /// What speaks when none of these is chosen: voicestudio, fish, or nothing.
        var other: String?
        var studio: InStudio
        /// This Mac is being searched for models that are here already.
        var looking: Bool
        var best: Model? { models.first { $0.recommended } }
        func inStudio(_ m: Model) -> Bool { studio.has.contains(m.id) }
        /// Nothing has to be downloaded for it.
        func present(_ m: Model) -> Bool { m.state == "ready" || m.here || inStudio(m) }
        /// Speaks the videos as things are now.
        func speaks(_ m: Model) -> Bool { m.chosen || (studio.speaks == m.id && inStudio(m)) }
        /// The one the setup shows: what speaks already, or is on its way, or is here already, and else the one that fits this Mac.
        var first: Model? { models.first(where: speaks) ?? models.first { $0.state == "loading" } ?? (best.map(present) == true ? best : models.first { present($0) && ($0.can || inStudio($0)) }) ?? best }
        /// Takes the one that is here: from ourselves, from VoiceStudio, or a copy of what another program has.
        func use(_ m: Model) -> String { (m.state == "ready" ? "voice-choose" : inStudio(m) ? "voice-studio" : "voice-get") + "&id=\(m.id)" }
        /// Somebody has one, or is getting one.
        var has: Bool { models.contains { $0.chosen || $0.state == "loading" || $0.state == "ready" } }
        var mac: String { "\(machine.chip), \(Int(machine.memoryGB.rounded())) GB of memory, \(Int(machine.freeGB)) GB free" }
    }
    struct Details: Decodable, Equatable {
        struct Tool: Decodable, Equatable, Identifiable { var id: String; var name: String; var version: String?; var bytes: Double?; var state: String; var share: Double; var `where`: String?; var about: String }
        struct Music: Decodable, Equatable { var here: Int; var all: Int }
        struct Sound: Decodable, Equatable { var makes: Bool; var listens: Bool; var sounds: Int; var music: Music }
        struct Voice: Decodable, Equatable { var state: String; var engine: String?; var name: String? }
        struct Space: Decodable, Equatable { var videos: Double; var tools: Double; var music: Double }
        struct Tunnel: Decodable, Equatable { var state: String; var address: String? }
        struct Videos: Decodable, Equatable { var made: Int; var folder: String }
        var version: String, home: String, log: String
        var tools: [Tool]
        var sound: Sound
        var voice: Voice
        var space: Space
        var tunnel: Tunnel
        var videos: Videos
    }
}

/// A key somebody typed in. It lies in the Keychain and nowhere else on the disk.
enum Key: String, CaseIterable {
    case deepseek, claude
    private var item: [CFString: Any] { [kSecClass: kSecClassGenericPassword, kSecAttrService: "com.yapperboard.mac.\(rawValue)", kSecAttrAccount: "key"] }
    func read() -> String? {
        var found: CFTypeRef?
        guard SecItemCopyMatching(item.merging([kSecReturnData: true]) { $1 } as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }
    @discardableResult func keep(_ key: String?) -> Bool {
        SecItemDelete(item as CFDictionary)
        guard let key, !key.isEmpty else { return true }
        return SecItemAdd(item.merging([kSecValueData: Data(key.utf8), kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]) { $1 } as CFDictionary, nil) == errSecSuccess
    }
}

enum Pane: String, CaseIterable {
    case ai, tools, sound, files, phone, general
    var title: String { ["ai": "AI Model", "tools": "Tools", "sound": "Sound and Voice", "files": "Files", "phone": "Phone", "general": "General"][rawValue]! }
    var symbol: String { ["ai": "sparkles", "tools": "shippingbox", "sound": "waveform", "files": "folder", "phone": "iphone", "general": "gearshape"][rawValue]! }
}

/// Which page is open.
@MainActor final class OpenPane: ObservableObject {
    @Published var pane: Pane { didSet { UserDefaults.standard.set(pane.rawValue, forKey: "Pane"); changed(pane) } }
    var changed: (Pane) -> Void = { _ in }
    init(_ p: Pane) { pane = p }
}

/// The settings window: its pages are the tabs at the top, its title is the page that is open, and it opens where it was left.
@MainActor final class SettingsWindow: NSObject, NSWindowDelegate {
    private let studio: Studio
    private var window: NSWindow?
    private let open = OpenPane(Pane(rawValue: UserDefaults.standard.string(forKey: "Pane") ?? "") ?? .ai)
    init(_ studio: Studio) { self.studio = studio }

    func show(_ which: Pane? = nil) {
        if let which { open.pane = which }
        if window == nil {
            let w = NSWindow(contentRect: NSRect(origin: .zero, size: SettingsView.size), styleMask: [.titled, .closable, .fullSizeContentView], backing: .buffered, defer: false)
            // The title is drawn by the page, in white. Its words are still there for VoiceOver and the Window menu.
            w.titlebarAppearsTransparent = true
            w.titleVisibility = .hidden
            w.title = open.pane.title
            let page = NSHostingView(rootView: SettingsView(studio: studio, open: open))
            page.sizingOptions = []
            w.contentView = page
            w.setContentSize(SettingsView.size)
            w.isReleasedWhenClosed = false
            w.delegate = self
            w.center()
            w.setFrameAutosaveName("Settings 2")
            window = w
            open.changed = { [weak w] in w?.title = $0.title }
        }
        window?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        studio.watchedSettings = true
    }
    func windowWillClose(_ note: Notification) { studio.watchedSettings = false }
}

struct SettingsView: View {
    static let size = NSSize(width: 660, height: 708)
    @ObservedObject var studio: Studio
    @ObservedObject var open: OpenPane
    @Namespace private var glass
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        VStack(spacing: 0) {
            Text(open.pane.title).font(.system(size: 13, weight: .semibold)).frame(height: 30).accessibilityAddTraits(.isHeader)
            HStack(spacing: 2) { ForEach(Pane.allCases, id: \.self, content: tab) }.padding(.bottom, 8)
                .accessibilityElement(children: .contain).accessibilityLabel("Pages")
            SettingsPane(studio: studio, pane: open.pane).id(open.pane)
                // The page fades out under the tabs instead of being cut off there.
                .mask { VStack(spacing: 0) { LinearGradient(colors: [.clear, .black], startPoint: .top, endPoint: .bottom).frame(height: 14); Color.black } }
        }
        .frame(width: Self.size.width).frame(maxHeight: .infinity).ignoresSafeArea()
        // White on the blue, whatever the Mac's appearance is. The quiet texts are only a little quieter, so that everybody can read them.
        .foregroundStyle(.white, .white.opacity(0.84), .white.opacity(0.2)).tint(.karaoke)
        .buttonStyle(GlassButton())
        .environment(\.colorScheme, .dark)
        .background(Stage().ignoresSafeArea())
    }

    private func tab(_ p: Pane) -> some View {
        let on = open.pane == p
        return Button { withAnimation(still ? nil : .spring(response: 0.32, dampingFraction: 1)) { open.pane = p } } label: {
            VStack(spacing: 4) {
                Image(systemName: p.symbol).font(.system(size: 18, weight: .medium)).frame(height: 22)
                Text(p.title).font(.system(size: 11, weight: .medium)).fixedSize()
            }
            .foregroundStyle(on ? Color.karaoke : .white)
            .padding(.horizontal, 12).frame(minWidth: 64).frame(height: 54)
            .background { if on { Lens().matchedGeometryEffect(id: "lens", in: glass) } }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityLabel(p.title).accessibilityAddTraits(on ? [.isSelected] : [])
    }
}

struct SettingsPane: View {
    @ObservedObject var studio: Studio
    let pane: Pane
    var body: some View {
        Form {
            switch pane {
            case .ai: if let b = studio.status?.brain { AIPane(studio: studio, brain: b) } else { Waiting() }
            case .tools: if let d = studio.status?.details { ToolsPane(studio: studio, details: d) } else { Waiting() }
            case .sound: if let d = studio.status?.details { SoundPane(studio: studio, details: d) } else { Waiting() }
            case .files: FilesPane(studio: studio)
            case .phone: PhonePane(studio: studio)
            case .general: GeneralPane(studio: studio)
            }
        }.formStyle(.grouped).scrollContentBackground(.hidden)
        // Here and not at the list: there it would be asked again for every row that is drawn anew.
        .onAppear { if pane == .sound { studio.act("voice-look&id=all") } }
    }
}

private struct Waiting: View { var body: some View { HStack { ProgressView().controlSize(.small); Text("One moment…").foregroundStyle(.secondary) } } }
private struct Note: View { let text: String; var body: some View { Text(text).font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true) } }
/// A name on the left, what is known on the right. It can be selected and copied.
private struct Fact: View {
    let name: String, value: String
    var body: some View { LabeledContent(name) { Text(value).textSelection(.enabled).multilineTextAlignment(.trailing).lineLimit(3).truncationMode(.middle) } }
}
/// A row with a button at its end: both on the same height.
private struct Line: LabeledContentStyle {
    func makeBody(configuration: Configuration) -> some View { HStack(alignment: .center, spacing: 10) { configuration.label; Spacer(minLength: 8); configuration.content } }
}
private func effortName(_ e: String) -> String { ["low": "Quick", "medium": "Normal", "high": "Thorough", "xhigh": "Very thorough", "max": "As long as it takes"][e] ?? e }

// MARK: Which model, and does it work

private struct AIPane: View {
    @ObservedObject var studio: Studio
    let brain: Studio.Brain
    var body: some View {
        Section {
            ForEach(brain.brains) { Row(one: $0, chosen: $0.id == brain.chosen, choose: choose) }
        } header: { Text("Who makes your videos") } footer: { Note(text: "Every video is made by the model you choose here. If it can’t be used, Yappy tells you and doesn’t take another one.").frame(maxWidth: .infinity, alignment: .leading) }

        if let one = brain.one {
            Section(one.name) {
                Picker("How hard it thinks", selection: Binding(get: { brain.effort }, set: { studio.act("brain-choose&id=\(one.id)&effort=\($0)") })) {
                    Text("Automatic (\(effortName(brain.auto).lowercased()))").tag("auto")
                    Divider()
                    ForEach(one.efforts, id: \.self) { Text(effortName($0)).tag($0) }
                }
                Fact(name: "Model", value: one.model)
                Fact(name: "Made by", value: one.maker)
                TestResult(one: one) { test(one.id) }
            }
        }
        Section("Accounts") {
            AccountRow(name: "Claude", account: brain.accounts.claude, get: "Install", again: brain.claudeKey != true && brain.one?.maker == "Anthropic" && brain.one?.accountFailed == true, install: { studio.act("claude-install") }, login: { studio.act("claude-login") })
            KeyRow(studio: studio, key: .claude, name: "Claude with an API key", has: brain.claudeKey == true, detail: brain.accounts.claude.detail, about: brain.claudeKey == true ? "Used instead of a Claude plan. It stays in this Mac’s Keychain." : "No Claude plan? Use a key from Anthropic or OpenRouter. You pay them for every video.")
            AccountRow(name: "ChatGPT", account: brain.accounts.codex, get: "Install Codex", again: brain.one?.maker == "OpenAI" && brain.one?.accountFailed == true, install: { studio.act("codex-install") }, login: { studio.act("codex-login") })
            KeyRow(studio: studio, key: .deepseek, name: "DeepSeek", has: brain.accounts.deepseek.signedIn, detail: brain.accounts.deepseek.detail, about: brain.accounts.deepseek.signedIn ? "Your key is in this Mac’s Keychain." : "Needs a key from DeepSeek or OpenRouter. It stays in this Mac’s Keychain.")
            if !brain.accounts.deepseek.signedIn { Link("Get a Key from DeepSeek", destination: URL(string: "https://platform.deepseek.com/api_keys")!).buttonStyle(.plain).foregroundStyle(Color.karaoke) }
        }
    }
    private func choose(_ id: String) { studio.act("brain-choose&id=\(id)&effort=auto") }
    private func test(_ id: String) { studio.act("brain-test&id=\(id)") }
}

private struct Row: View {
    let one: Studio.Brain.One, chosen: Bool
    let choose: (String) -> Void
    var body: some View {
        HStack(alignment: .center, spacing: 10) {
            Button { choose(one.id) } label: {
                HStack(alignment: .center, spacing: 10) {
                    Image(systemName: chosen ? "largecircle.fill.circle" : "circle").font(.system(size: 15)).foregroundStyle(chosen ? AnyShapeStyle(.tint) : AnyShapeStyle(.secondary))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(one.name).font(.body.weight(.medium))
                        Text(one.can == "no" ? one.why ?? "Can’t be used on this Mac yet." : one.about).font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    }
                    Spacer(minLength: 8)
                }.contentShape(Rectangle())
            }
            .buttonStyle(.plain).disabled(one.can == "no" && !chosen)
            .accessibilityLabel(one.name).accessibilityValue(state ?? "").accessibilityAddTraits(chosen ? [.isSelected] : [])
            if one.testing { ProgressView().controlSize(.small).accessibilityLabel("Being checked") }
            // Only when there is something to say. Checking the chosen one is further down, once.
            else if let state { HStack(spacing: 5) { Image(systemName: symbol).foregroundStyle(tint); Text(state).foregroundStyle(one.tested == nil ? .secondary : .primary) }.font(.callout).accessibilityHidden(true) }
        }.padding(.vertical, 2)
    }
    private var state: String? { if let t = one.tested { return t.ok ? "Works" : "Doesn’t work" }; return one.can == "no" ? "Not ready" : nil }
    private var symbol: String { if let t = one.tested { return t.ok ? "checkmark.circle.fill" : "xmark.circle.fill" }; return "nosign" }
    private var tint: Color { if let t = one.tested { return t.ok ? .karaoke : .coral }; return .white.opacity(0.84) }
}

private struct TestResult: View {
    let one: Studio.Brain.One
    let test: () -> Void
    private var when: String { one.tested.map { Date(timeIntervalSince1970: $0.at / 1000).formatted(.relative(presentation: .named)) } ?? "" }
    var body: some View {
        if let t = one.tested, !one.testing {
            VStack(alignment: .leading, spacing: 7) {
                ForEach(t.checks) { c in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Image(systemName: c.ok == true ? "checkmark.circle.fill" : c.ok == false ? "xmark.circle.fill" : "circle.dashed").foregroundStyle(c.ok == true ? AnyShapeStyle(Color.karaoke) : c.ok == false ? AnyShapeStyle(Color.coral) : AnyShapeStyle(.secondary))
                        Text(c.text).fixedSize(horizontal: false, vertical: true)
                    }.accessibilityElement(children: .combine)
                }
                if let p = t.problem { Text(p).font(.body.weight(.medium)).fixedSize(horizontal: false, vertical: true) }
            }.padding(.vertical, 3)
            Fact(name: "Checked", value: "\(when), in \(Int(t.seconds.rounded())) seconds" + (t.model.map { ", answered by \($0)" } ?? ""))
        }
        HStack {
            if one.testing { ProgressView().controlSize(.small); Text("Checking for real: it answers, uses a tool and looks at a picture…").foregroundStyle(.secondary) }
            else { Text(one.tested == nil ? "See that it really works. Takes half a minute." : "").foregroundStyle(.secondary) }
            Spacer()
            Button(one.tested == nil ? "Check It Works" : "Check Again", action: test).buttonStyle(GlassButton(yellow: true)).disabled(one.testing || one.can == "no")
        }
    }
}

private struct AccountRow: View {
    let name: String, account: Studio.Brain.Account, get: String
    /// The sign-in is there, but it was refused: it has run out, or was ended somewhere else.
    var again = false
    private var busy: Bool { ["Installing", "Waiting for you in the browser"].contains(account.detail) }
    let install: () -> Void, login: () -> Void
    private var about: String {
        if busy { return account.detail! + "…" }
        guard account.program != nil else { return account.detail ?? "Not on this Mac" }
        guard account.signedIn else { return account.detail ?? "Signed out" }
        return [account.plan.map { "\($0) plan" } ?? "Signed in", account.detail].compactMap { $0 }.joined(separator: ", ")
    }
    var body: some View {
        LabeledContent {
            HStack(spacing: 10) {
                Text(about).foregroundStyle(.secondary)
                if busy { ProgressView().controlSize(.small) }
                if account.program == nil { if !busy { Button(get, action: install) } } else if !account.signedIn { Button(busy ? "Open Again" : "Sign In", action: login) } else if again { Button("Sign In Again", action: login) }
            }
        } label: {
            Text(name)
            if let p = account.program { Text([p, account.version].compactMap { $0 }.joined(separator: " ")) }
        }
    }
}

/// A row where a key can be put in, and taken out again.
private struct KeyRow: View {
    @ObservedObject var studio: Studio
    let key: Key, name: String, has: Bool, detail: String?, about: String
    @State private var typed = ""
    @State private var failed = false
    /// The field is only there when somebody asks for it: otherwise it takes the cursor, and the window opens at its end instead of its beginning.
    @State private var adding = false
    @FocusState private var typing: Bool
    var body: some View {
        LabeledContent {
            if has {
                HStack(spacing: 10) {
                    Text(detail ?? "Key saved").foregroundStyle(.secondary)
                    Button("Remove Key") { key.keep(nil); studio.giveKey("", for: key) }
                }
            } else if !adding {
                Button("Add Key…") { adding = true; typing = true }
            } else {
                HStack(spacing: 8) {
                    SecureField("Key", text: $typed, prompt: Text("sk-…")).labelsHidden().textFieldStyle(.roundedBorder).frame(width: 190).focused($typing).onSubmit(save)
                    Button("Save", action: save).disabled(typed.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        } label: {
            Text(name)
            Text(about)
        }
        if failed { Label("The key couldn’t be saved in the Keychain. Try again.", systemImage: "exclamationmark.triangle.fill") }
    }
    private func save() {
        let k = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !k.isEmpty else { return }
        failed = !key.keep(k)
        if !failed { studio.giveKey(k, for: key, typed: true); typed = ""; adding = false }
    }
}

// MARK: The rest

private struct ToolsPane: View {
    @ObservedObject var studio: Studio
    let details: Studio.Details
    var body: some View {
        Section {
            ForEach(details.tools) { t in
                LabeledContent {
                    HStack(spacing: 8) {
                        switch t.state {
                        case "ready": Text([t.version, t.bytes.map(size)].compactMap { $0 }.joined(separator: ", ")).foregroundStyle(.secondary); Image(systemName: "checkmark.circle.fill").foregroundStyle(Color.karaoke).accessibilityLabel("Ready")
                        case "loading": ProgressView(value: t.share).frame(width: 90); Text("\(Int(t.share * 100))%").monospacedDigit().foregroundStyle(.secondary)
                        case "problem": Text("Tries again soon").foregroundStyle(.secondary); Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Color.karaoke).accessibilityLabel("Problem")
                        default: Text(t.bytes.map { "Not here yet, \(size($0))" } ?? "Not here yet").foregroundStyle(.secondary)
                        }
                    }
                } label: { Text(t.name); Text(t.about) }
                .help(t.where ?? "")
            }
        } header: { Text("What makes your videos") } footer: { Note(text: "Everything runs on this Mac. The app itself stays small and gets these once.").frame(maxWidth: .infinity, alignment: .leading) }
        if details.tools.contains(where: { $0.state != "ready" && $0.state != "loading" }) { Section { HStack { Spacer(); Button("Download What’s Missing") { studio.act("download") }.buttonStyle(GlassButton(yellow: true)) } } }
    }
}

private struct Speaks: View { var body: some View { HStack(spacing: 6) { Image(systemName: "checkmark.circle.fill").foregroundStyle(Color.karaoke); Text("Speaks your videos") }.font(.callout).fixedSize().accessibilityElement(children: .combine) } }

/// One of the models that speak with somebody's own voice: what it is good at, what it needs, and what can be done with it.
private struct VoiceRow: View {
    @ObservedObject var studio: Studio
    let v: Studio.Voices
    let m: Studio.Voices.Model
    private var facts: String {
        let place = !v.present(m) ? "\(size(m.bytes)) download" : v.inStudio(m) && m.state != "ready" ? "Already on this Mac, in VoiceStudio" : "Already on this Mac"
        return "\(place), needs \(Int(m.needsGB)) GB of memory, \(m.languages)"
    }
    private var can: Bool { m.can || (v.inStudio(m) && m.state != "ready") }
    var body: some View {
        HStack(alignment: .center, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 7) {
                    Text(m.name).font(.body.weight(.medium))
                    if m.recommended { Text("Recommended for this Mac").font(.caption.weight(.medium)).foregroundStyle(Color.karaoke).padding(.horizontal, 7).padding(.vertical, 2).background(Color.karaoke.opacity(0.16), in: Capsule()) }
                }
                Text(m.about).font(.callout).foregroundStyle(.secondary)
                Text(can ? facts : m.why ?? facts).font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                if let p = m.problem, m.state == "problem" { Text(p).font(.callout).fixedSize(horizontal: false, vertical: true) }
            }.opacity(can || m.state == "ready" ? 1 : 0.55)
            Spacer(minLength: 8)
            switch m.state {
            case "loading":
                ProgressView(value: m.share).frame(width: 80).accessibilityLabel("Download of \(m.name)")
                Text("\(Int(m.share * 100))%").monospacedDigit().foregroundStyle(.secondary)
                Button("Stop") { studio.act("voice-drop&id=\(m.id)") }
            case "ready":
                if m.chosen { Speaks() } else { Button("Use") { studio.act("voice-choose&id=\(m.id)") }.disabled(!m.can) }
                Button("Remove") { studio.act("voice-drop&id=\(m.id)") }
            default:
                if v.speaks(m) { Speaks() }
                else if v.present(m) { Button("Use") { studio.act(v.use(m)) }.disabled(!can) }
                else { Button(m.state == "problem" ? "Try Again" : "Download") { studio.act("voice-get&id=\(m.id)") }.buttonStyle(GlassButton(yellow: m.recommended)).disabled(!m.can) }
                // Half of it may lie here, on a disk that is full.
                if m.state == "problem" { Button("Remove") { studio.act("voice-drop&id=\(m.id)") } }
            }
        }.padding(.vertical, 3).accessibilityElement(children: .contain)
    }
}

private struct SoundPane: View {
    @ObservedObject var studio: Studio
    let details: Studio.Details
    var body: some View {
        if let v = studio.status?.voices {
            Section {
                Fact(name: "This Mac", value: v.mac)
                if v.looking { Label("Looking for models you already have…", systemImage: "magnifyingglass").foregroundStyle(.secondary) }
                ForEach(v.models) { VoiceRow(studio: studio, v: v, m: $0) }
                if v.other != nil, v.models.contains(where: \.chosen) { HStack { Spacer(); Button("Use \(v.other == "fish" ? "Fish Audio" : "VoiceStudio") Again") { studio.act("voice-choose&id=none") } } }
            } header: { Text("Your own voice, spoken by AI") } footer: {
                Note(text: "Optional. Without it, videos keep your real recording, cleaned up. With it, you choose on your phone for every video. " + (v.other == "fish" && !v.models.contains(where: \.chosen) ? "Today your voice is kept privately at Fish Audio. With a model from this list it stays on this Mac." : "Your voice never leaves this Mac.") + (v.studio.speaks != nil ? " VoiceStudio has to be open while it speaks." : "") + (v.models.first(where: v.speaks)?.credit.map { " \($0)." } ?? "")).frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        Section("Sound") {
            Fact(name: "Sound effects", value: details.sound.makes ? "\(details.sound.sounds) different ones, made new for every video" : "The small set, until the download is done")
            Fact(name: "Music", value: studio.status?.music.flatMap { $0.state == "ready" ? "From your folder “\($0.name)”, \($0.about)" : nil } ?? "\(details.sound.music.all) pieces, \(details.sound.music.here) of them on this Mac")
            Fact(name: "Listens to every finished video", value: details.sound.listens ? "Yes" : "Not yet")
            Note(text: "Claude or the model you chose picks sounds and music for the feeling of each video. Then the finished video is listened to, and sounds that repeat are taken out.")
        }
        Section("Your cloned voice") {
            Fact(name: "Speaks today", value: details.voice.state == "ready" ? [details.voice.name, details.voice.engine].compactMap { $0 }.joined(separator: ", ") : "None yet")
            Note(text: "On your phone you choose for every video: your cloned voice, or your own recording, cleaned up.")
        }
    }
}

private struct FilesPane: View {
    @ObservedObject var studio: Studio
    var body: some View {
        let d = studio.status?.details, b = studio.status?.broll
        Section("Your videos") {
            LabeledContent("Made so far") { Text("\(d?.videos.made ?? studio.status?.videos.count ?? 0)") }
            LabeledContent("Kept in") { Button("Show in Finder") { studio.showVideos() } }.labeledContentStyle(Line())
        }
        Section {
            if let b {
                if b.isSet {
                    LabeledContent(b.place) { Text(b.about).foregroundStyle(.secondary) }
                    HStack { Spacer(); if b.state != "missing" { Button("Show in Finder") { studio.showBroll() } }; Button("Change Folder…") { studio.chooseBroll() } }
                } else {
                    LabeledContent("No folder yet") { Button("Set Up Folder…") { studio.chooseBroll() } }.labeledContentStyle(Line())
                }
            }
        } header: { Text("Your own photos and clips (B-roll), optional") } footer: { Note(text: "Yappy may use them in videos where you turn it on, on your phone. Without them, Yappy picks the pictures for you.").frame(maxWidth: .infinity, alignment: .leading) }
        if let m = studio.status?.music {
            Section {
                if m.isSet {
                    LabeledContent { Text(m.about).foregroundStyle(.secondary) } label: { Text(m.folder).textSelection(.enabled).lineLimit(2).truncationMode(.middle) }
                    HStack { Spacer(); Button("Stop Using It") { studio.act("music-none") }; if m.state != "missing" { Button("Show in Finder") { studio.showMusic() } }; Button("Change Folder…") { studio.chooseMusic() } }
                } else {
                    LabeledContent("No folder yet") { Button("Set Up Folder…") { studio.chooseMusic() } }.labeledContentStyle(Line())
                }
            } header: { Text("Your own music, optional") } footer: { Note(text: "Yappy listens to every song once. Then, for each video, it picks the one that fits what you say and how it feels. Without a folder, Yappy adds free music by itself. Instagram and TikTok can mute songs that aren’t yours.").frame(maxWidth: .infinity, alignment: .leading) }
        }
        if let s = d?.space {
            Section("Space on this Mac") {
                Fact(name: "Videos", value: size(s.videos)); Fact(name: "Tools", value: size(s.tools)); Fact(name: "Music", value: size(s.music))
            }
        }
    }
}

private struct PhonePane: View {
    @ObservedObject var studio: Studio
    private func ago(_ t: Double) -> String { Date(timeIntervalSince1970: t / 1000).formatted(.relative(presentation: .named)) }
    var body: some View {
        let phones = studio.status?.setup.phones ?? []
        Section(phones.count > 1 ? "Your phones" : "Your phone") {
            ForEach(phones) { p in
                LabeledContent { Text(p.here != false ? "Connected" : p.asleep == true ? "The app is closed" : "Last here \(ago(p.seen))").foregroundStyle(.secondary) } label: { HStack(spacing: 8) { Lamp(on: p.here != false, calm: p.asleep == true); Text(p.name).fontWeight(.medium) } }.labeledContentStyle(Line())
            }
            if phones.isEmpty { Fact(name: studio.status?.setup.phone == nil ? "None yet" : "Your phone", value: studio.status?.setup.phone.map { "Last here \(ago($0))" } ?? "Scan the code below") }
            Fact(name: "From anywhere", value: studio.status?.tunnel != nil ? "Yes" : studio.status?.outside == "shut" ? "Not right now. The same Wi-Fi works" : "Opening the way… The same Wi-Fi works already")
        }
        // Before that a phone would only be told that videos can't be made yet.
        if let p = studio.pairing, let s = studio.status?.setup, s.left == 0 {
            Section(studio.status?.setup.phone == nil ? "Connect your phone" : "Connect another phone") {
                HStack { Spacer(); Code(text: p.qr).frame(width: 250, height: 250); Spacer() }
                Note(text: "In the Yappy.mov app: Settings, then “My own computer”. Whoever scans this can send recordings to this Mac.")
            }
        }
    }
}

private struct GeneralPane: View {
    @ObservedObject var studio: Studio
    var body: some View {
        Section {
            Toggle("Open when I log in", isOn: Binding(get: { studio.opensAtLogin }, set: { studio.openAtLogin($0) }))
            LabeledContent("Setup") { Button("Show Setup Again") { NSApp.sendAction(Selector(("showSetup")), to: nil, from: nil) } }.labeledContentStyle(Line())
        }
        Section("About") {
            Fact(name: "Version", value: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? studio.status?.details?.version ?? "")
            LabeledContent("Log, for when something goes wrong") { Button("Show") { NSWorkspace.shared.open(Studio.log) } }.labeledContentStyle(Line())
            LabeledContent("Help") { Link("yappy.mov/support", destination: URL(string: "https://yappy.mov/support")!).buttonStyle(.plain).foregroundStyle(Color.karaoke) }
            LabeledContent("Privacy") { Link("yappy.mov/privacy", destination: URL(string: "https://yappy.mov/privacy")!).buttonStyle(.plain).foregroundStyle(Color.karaoke) }
        }
    }
}
