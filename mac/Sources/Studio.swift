import AppKit
import Network
import UniformTypeIdentifiers
import ServiceManagement

/// Starts the video program that is inside the app, keeps it running, and asks it every moment how things are.
@MainActor final class Studio: ObservableObject {
    struct Status: Decodable, Equatable {
        /// One of the things that are downloaded once. The app itself stays small.
        struct Part: Decodable, Equatable, Identifiable {
            var id: String
            var bytes: Double
            var share: Double
            var done: Bool
            var problem: String?
        }
        struct Setup: Decodable, Equatable {
            var claude: String
            var model: Bool
            var modelShare: Double
            var browser: Bool
            var problem: String?
            var phone: Double?
            /// The phones that say what they are, the last one first.
            var phones: [Phone]?
            struct Phone: Decodable, Equatable, Identifiable {
                var id: String, model: String, seen: Double
                /// It talked to this Mac a moment ago. Not there with a video program from before 1.3.10.
                var here: Bool? = nil
                /// The app was closed on it. Then it isn't lost.
                var asleep: Bool? = nil
                /// "iPhone18,2" is an iPhone 17 Pro Max: macOS knows the names of all of Apple's devices, also of the ones that are newer than Yappy.
                var name: String {
                    guard model.contains(",") else { return model }
                    return UTType(tag: model, tagClass: UTTagClass(rawValue: "com.apple.device-model-code"), conformingTo: nil)?.localizedDescription ?? (model.hasPrefix("iPad") ? "iPad" : "iPhone")
                }
            }
            /// "iPhone 17 Pro Max", or "your phone" while only an older app has been here.
            var connected: String? {
                let names = (phones ?? []).map(\.name)
                return names.isEmpty ? (phone == nil ? nil : "your phone") : ListFormatter.localizedString(byJoining: names)
            }
            var phoneHere: Bool? = nil
            /// The phones that are really there right now: their app is open and reaches this Mac.
            var hereNow: String? {
                let names = (phones ?? []).filter { $0.here != false }.map(\.name)
                return names.isEmpty ? (phone == nil || phoneHere == false || !(phones ?? []).isEmpty ? nil : "your phone") : ListFormatter.localizedString(byJoining: names)
            }
            var parts: [Part]?
            /// Somebody pressed Download, now or on another day.
            var asked: Bool?

            var bytes: Double { (parts ?? []).reduce(0) { $0 + $1.bytes } }
            /// The two parts without which there is no video at all. The first one can be made as soon as they are here.
            var canStart: Bool { let need = (parts ?? []).filter { $0.id == "hear" || $0.id == "draw" }; return need.allSatisfy(\.done) }
            var left: Double { (parts ?? []).reduce(0) { $0 + ($1.done ? 0 : $1.bytes) } }
            var here: Double { bytes > 0 ? (parts ?? []).reduce(0) { $0 + $1.bytes * ($1.done ? 1 : $1.share) } / bytes : 1 }
        }
        struct Video: Decodable, Equatable, Identifiable {
            var id: String
            var title: String
            var percent: Double?
            var message: String?
            var state: String
            var file: String?
        }
        struct Voice: Decodable, Equatable {
            var state: String
            var name: String?
        }
        /// The folder with the person's own pictures and clips.
        struct Broll: Decodable, Equatable {
            var place: String
            var files: Int
            var state: String
            var chosen: Bool?
            var folder: String
            /// When the phone asked for another folder. Gone again after a minute.
            var ask: Double?
        }
        /// The folder with the person's own songs. Without one the music comes from our library.
        struct Music: Decodable, Equatable {
            /// none, empty, ready, missing, blocked
            var state: String
            var place: String
            var folder: String
            var songs: Int
            var heard: Int
        }
        /// Whether this Mac can make a video, the way the phone hears it. nil: it can't be said yet.
        struct Ready: Decodable, Equatable {
            struct Step: Decodable, Equatable { var id: String; var done: Bool; var text: String }
            var ready: Bool?
            var steps: [Step]
        }
        var tunnel: String?
        /// open, opening, or shut: nobody outside this Wi-Fi can reach this Mac right now.
        var outside: String? = nil
        var ready: Ready? = nil
        var setup: Setup
        /// Not there with a video program from before studio voices.
        var voice: Voice?
        var broll: Broll?
        var music: Music? = nil
        var videos: [Video]
        /// For the settings window.
        var brain: Brain?
        var details: Details?
        var voices: Voices?
    }
    struct Pairing: Decodable, Equatable { var name: String; var qr: String }

    @Published private(set) var status: Status?
    @Published private(set) var pairing: Pairing?
    /// Set when the program doesn't start at all.
    @Published private(set) var trouble: String?

    /// Somebody wants to see the setup again: which of its pages is open. nil: the window shows how things are.
    @Published var tour: Int?

    /// Asked more often while somebody looks at the window.
    var watched = false { didSet { if watched { Task { await ask() } } } }
    var watchedSettings = false { didSet { if watchedSettings { Task { await ask() } } } }

    private var process: Process?
    private var lifeline: Pipe?
    private var starts: [Date] = []
    private var quitting = false
    private var timer: Timer?
    private var asking = false
    private var lastPair = Date.distantPast

    static let home = ProcessInfo.processInfo.environment["YAPPERBOARD_HOME"].map { URL(fileURLWithPath: $0) }
        ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".yapperboard")
    /// Whether videos can be bought: only once our own studio is open. A button that takes nobody anywhere is worse than none.
    #if PREVIEW
    static let shop = true
    #else
    static let shop = Bundle.main.object(forInfoDictionaryKey: "YappyShop") as? Bool ?? false
    #endif
    static let port = ProcessInfo.processInfo.environment["YAPPERBOARD_PORT"].flatMap(Int.init) ?? 18830
    static let log = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Logs/Yappy.log")

    var working: Status.Video? { status?.videos.first { $0.state == "working" } }

    /// Whether this Mac has a network at all. Without one no phone reaches it.
    @Published private(set) var online = true
    private let network = NWPathMonitor()

    func start() {
        launch()
        network.pathUpdateHandler = { [weak self] path in
            let on = path.status == .satisfied
            Task { @MainActor in if self?.online != on { self?.online = on } }
        }
        network.start(queue: .global(qos: .utility))
        timer = Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { [weak self] _ in
            Task { @MainActor in
                guard let self else { return }
                // With the window closed every fourth time is enough for the menu bar.
                self.beat += 1
                if self.watched || self.watchedSettings || self.beat % 4 == 0 { await self.ask() }
            }
        }
        timer?.tolerance = 0.3
    }
    private var beat = 0

    func stop() {
        quitting = true
        timer?.invalidate()
        process?.terminate()
    }

    func tryAgain() {
        trouble = nil
        starts = []
        if process == nil { launch() } else { act("retry") }
    }

    /// The program's own words go to a file in the Console app's "Log Reports", for when somebody needs help.
    private func logFile() -> FileHandle? {
        let size = (try? FileManager.default.attributesOfItem(atPath: Self.log.path)[.size] as? Int) ?? 0
        if size > 1_000_000 || !FileManager.default.fileExists(atPath: Self.log.path) { FileManager.default.createFile(atPath: Self.log.path, contents: nil) }
        let file = try? FileHandle(forWritingTo: Self.log)
        _ = try? file?.seekToEnd()
        return file
    }

    private func launch() {
        let contents = Bundle.main.bundleURL.appendingPathComponent("Contents")
        let node = contents.appendingPathComponent("Helpers/node"), studio = contents.appendingPathComponent("Resources/studio")
        let p = Process(), pipe = Pipe()
        p.executableURL = node
        p.arguments = ["--disable-warning=ExperimentalWarning", studio.appendingPathComponent("src/cli.ts").path, "app"]
        p.currentDirectoryURL = FileManager.default.homeDirectoryForCurrentUser
        var env = ProcessInfo.processInfo.environment
        // Our own tools first, whatever else is installed on this Mac.
        env["PATH"] = [contents.appendingPathComponent("Helpers").path, contents.appendingPathComponent("Resources/tools").path, "/usr/bin", "/bin", "/usr/sbin", "/sbin"].joined(separator: ":")
        env["HYPERFRAMES_NO_UPDATE_CHECK"] = "1"
        env["HYPERFRAMES_SKIP_SKILLS"] = "1"
        env["DO_NOT_TRACK"] = "1"
        env.removeValue(forKey: "NODE_OPTIONS")
        p.environment = env
        // When the app is gone, however that happened, this closes and the program ends by itself.
        p.standardInput = pipe
        if let file = logFile() { p.standardOutput = file; p.standardError = file }
        p.terminationHandler = { [weak self] _ in Task { @MainActor in self?.ended() } }
        do {
            try p.run()
            process = p
            lifeline = pipe
            gaveKey = false
            starts.append(Date())
        } catch {
            trouble = "Yappy is damaged. Download it again."
        }
    }

    private func ended() {
        process = nil
        lifeline = nil
        if quitting { return }
        Task {
            // The Terminal version may be running already. Then its answers are as good as ours.
            await ask()
            if status != nil {
                try? await Task.sleep(nanoseconds: 20_000_000_000)
                if !quitting, process == nil { launch() }
                return
            }
            starts = starts.filter { $0.timeIntervalSinceNow > -60 }
            if starts.count >= 4 { trouble = "Yappy.mov can’t start its video program." } else {
                try? await Task.sleep(nanoseconds: 1_500_000_000)
                if !quitting, process == nil { launch() }
            }
        }
    }

    private func address(_ path: String, _ extra: String = "") -> URL? {
        guard let key = try? String(contentsOf: Self.home.appendingPathComponent(".pagekey"), encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines) else { return nil }
        return URL(string: "http://127.0.0.1:\(Self.port)\(path)?k=\(key)\(extra)")
    }

    private func ask() async {
        guard !asking, let url = address("/status") else { return }
        asking = true
        defer { asking = false }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 4)
        guard let (data, _) = try? await URLSession.shared.data(for: request), let next = try? JSONDecoder().decode(Status.self, from: data) else {
            if process == nil { status = nil }
            return
        }
        trouble = nil
        let opened = next.tunnel != status?.tunnel
        if next != status { status = next }
        // The video program keeps the key only in its memory. After every start it gets it again.
        if let b = next.brain, !gaveKey { gaveKey = true; for which in Key.allCases where !(which == .deepseek ? b.accounts.deepseek.signedIn : b.claudeKey == true) { if let key = which.read() { giveKey(key, for: which) } } }
        if let asked = next.broll?.ask, asked != lastFolderAsk { lastFolderAsk = asked; chooseBroll() }
        // The code holds every address this Mac can be reached at, so it is asked for again when one is added.
        if pairing == nil || opened || lastPair.timeIntervalSinceNow < -30, let pair = address("/pair") {
            lastPair = Date()
            request.url = pair
            if let (d, _) = try? await URLSession.shared.data(for: request), let p = try? JSONDecoder().decode(Pairing.self, from: d), p != pairing { pairing = p }
        }
    }

    func act(_ what: String) {
        #if PREVIEW
        if pretending { return }
        #endif
        guard let url = address("/do", "&what=\(what)") else { return }
        var request = URLRequest(url: url, timeoutInterval: 6)
        request.httpMethod = "POST"
        Task {
            _ = try? await URLSession.shared.data(for: request)
            await ask()
        }
    }

    private var gaveKey = false
    /// In the body, never in the address: addresses end up in logs.
    /// `typed`: somebody has put it in just now, and it isn't the one from the Keychain that is brought after every start.
    func giveKey(_ key: String, for which: Key, typed: Bool = false) {
        guard let url = address("/do", "&what=brain-key&id=\(which.rawValue)\(typed ? "&typed=1" : "")") else { return }
        var request = URLRequest(url: url, timeoutInterval: 10)
        request.httpMethod = "POST"
        request.httpBody = Data(key.utf8)
        request.setValue("text/plain", forHTTPHeaderField: "content-type")
        Task {
            _ = try? await URLSession.shared.data(for: request)
            await ask()
        }
    }

    // MARK: The person's own pictures and clips

    private var lastFolderAsk: Double?
    private var chooser: NSOpenPanel?

    /// Which folder Claude may pick from. Opened here, or because somebody pressed "Choose another folder" on the phone.
    func chooseBroll() {
        NSApp.activate(ignoringOtherApps: true)
        if let chooser { chooser.makeKeyAndOrderFront(nil); return }
        chooser = folderPanel("Choose the folder with your own pictures and videos. Claude may pick from it for your videos.", at: status?.broll?.folder) { [weak self] path in
            self?.chooser = nil
            if let path { await self?.use(path, "broll-choose") } else { self?.act("broll-closed") }
        }
    }

    private func folderPanel(_ message: String, at now: String?, then: @escaping @MainActor (String?) async -> Void) -> NSOpenPanel {
        let panel = NSOpenPanel()
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.canCreateDirectories = true
        panel.message = message
        panel.prompt = "Use This Folder"
        if let now, !now.isEmpty { panel.directoryURL = URL(fileURLWithPath: now) }
        panel.level = .modalPanel
        panel.begin { answer in Task { @MainActor in await then(answer == .OK ? panel.url?.path : nil) } }
        return panel
    }

    // MARK: The person's own music

    private var musicChooser: NSOpenPanel?

    /// Which folder the songs come from.
    func chooseMusic() {
        NSApp.activate(ignoringOtherApps: true)
        if let musicChooser { musicChooser.makeKeyAndOrderFront(nil); return }
        musicChooser = folderPanel("Choose the folder with your own music. For every video, Yappy picks the song in it that fits.", at: status?.music?.folder) { [weak self] path in
            self?.musicChooser = nil
            if let path { await self?.use(path, "music-choose") }
        }
    }
    func showMusic() {
        guard let m = status?.music, m.isSet, m.state != "missing" else { return chooseMusic() }
        NSWorkspace.shared.open(URL(fileURLWithPath: m.folder))
    }

    private func use(_ path: String, _ what: String) async {
        struct Answer: Decodable { var ok: Bool; var problem: String? }
        guard let safe = path.addingPercentEncoding(withAllowedCharacters: .alphanumerics), let url = address("/do", "&what=\(what)&path=\(safe)") else { return }
        var request = URLRequest(url: url, timeoutInterval: 20)
        request.httpMethod = "POST"
        let answer = (try? await URLSession.shared.data(for: request)).flatMap { try? JSONDecoder().decode(Answer.self, from: $0.0) }
        await ask()
        if answer?.ok == true { return }
        let sorry = NSAlert()
        sorry.messageText = "That folder can’t be used."
        sorry.informativeText = answer?.problem ?? "Yappy.mov didn’t answer. Try again."
        sorry.runModal()
    }

    func showBroll() {
        guard let b = status?.broll else { return }
        guard b.state == "missing" else {
            // Made the moment somebody wants to see it.
            if b.state == "new" { try? FileManager.default.createDirectory(atPath: b.folder, withIntermediateDirectories: true) }
            NSWorkspace.shared.open(URL(fileURLWithPath: b.folder))
            return
        }
        chooseBroll()
    }

    #if PREVIEW
    /// For pictures of every step, see preview.swift.
    func pretend(_ s: Status?, _ p: Pairing?, trouble t: String? = nil) { status = s; pairing = p; trouble = t; pretending = true }
    func pretendOffline() { online = false }
    private var pretending = false
    #endif

    // MARK: Starting with the Mac

    @Published private(set) var opensAtLogin = SMAppService.mainApp.status == .enabled
    func openAtLogin(_ on: Bool) {
        do { try on ? SMAppService.mainApp.register() : SMAppService.mainApp.unregister() } catch { NSSound.beep() }
        opensAtLogin = SMAppService.mainApp.status == .enabled
        if on, SMAppService.mainApp.status == .requiresApproval { SMAppService.openSystemSettingsLoginItems() }
    }

    func showVideos() {
        let dir = Self.home.appendingPathComponent("videos")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        NSWorkspace.shared.open(dir)
    }
}
