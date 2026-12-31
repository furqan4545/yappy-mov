import AppKit
import CoreImage.CIFilterBuiltins
import SwiftUI

extension Color {
    static let stage = Color(nsColor: NSColor(name: nil) { $0.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? NSColor(srgbRed: 0.059, green: 0.118, blue: 0.549, alpha: 1) : NSColor(srgbRed: 0.082, green: 0.188, blue: 0.878, alpha: 1) })
    static let karaoke = Color(red: 1, green: 0.882, blue: 0.29)
    static let nightInk = Color(red: 0.043, green: 0.063, blue: 0.2)
}
extension Font {
    static func big(_ size: CGFloat) -> Font { .system(size: size, weight: .medium) }
}

/// The square code, black on white whatever the Mac's appearance is, so that every phone reads it.
struct Code: View {
    let text: String
    private var image: NSImage? {
        let f = CIFilter.qrCodeGenerator()
        f.message = Data(text.utf8)
        f.correctionLevel = "M"
        guard let out = f.outputImage, let cg = CIContext().createCGImage(out, from: out.extent) else { return nil }
        return NSImage(cgImage: cg, size: out.extent.size)
    }
    var body: some View {
        if let image {
            Image(nsImage: image).interpolation(.none).resizable().scaledToFit().padding(16)
                .background(.white, in: RoundedRectangle(cornerRadius: 24))
                .accessibilityLabel("Pairing code. Scan it with Yappy.mov on your phone.")
        }
    }
}

struct Main: View {
    @ObservedObject var studio: Studio
    @State private var copied = false
    @State private var buying = false
    @AppStorage("askedVoice") private var askedVoice = false
    /// Somebody has seen their first video, or didn't want one now.
    @AppStorage("firstVideo") private var hadFirst = false
    @State private var atFirst = false
    @State private var before: Set<String> = []
    @Environment(\.accessibilityReduceMotion) private var still

    enum Step: Equatable { case trouble, starting, tools, scan, first, getClaude, gettingClaude, engine, signIn, signingIn, claudeReady, model, voice, ready }
    /// First the video that makes somebody want this, and only then everything it takes to go on: see docs/first-video.md.
    var step: Step {
        if studio.trouble != nil { return .trouble }
        guard let s = studio.status, studio.pairing != nil else { return .starting }
        if let page = studio.tour { return page == 3 ? ai(s) ?? .claudeReady : [.tools, .scan, .first, .claudeReady, .voice][min(page, 4)] }
        // One click, and then the code as soon as the first video can be made. The rest goes on loading meanwhile.
        if s.setup.left > 0, s.setup.asked != true || !s.setup.canStart { return .tools }
        if s.setup.phone == nil { return .scan }
        if !hadFirst, atFirst || !s.videos.contains(where: { $0.state == "done" }) { return .first }
        if let missing = ai(s) { return missing }
        // Nobody gets past this before everything is here: without one of them a video fails, or is worse than it has to be.
        if s.setup.left > 0 { return .tools }
        // Offered once. Nobody has to want it.
        if !askedVoice, let v = s.voices, v.best != nil, !v.has, v.other == nil { return .voice }
        return .ready
    }
    /// What the model that makes the videos still needs, or nothing.
    private func ai(_ s: Studio.Status) -> Step? {
        // Somebody who chose ChatGPT or DeepSeek doesn't need a Claude account.
        let other = s.brain.map { ["astra", "deepseek"].contains($0.chosen) } ?? false
        // A key works through Claude Code too, and whoever has one has chosen already.
        let key = s.brain.map { $0.chosen == "deepseek" ? $0.accounts.deepseek.signedIn : $0.claudeKey == true && !other } ?? false
        if key, s.setup.claude == "none" { return .engine }
        if key, s.setup.claude == "installing" { return .gettingClaude }
        switch other ? "ready" : s.setup.claude {
        case "none": return .getClaude
        case "installing": return .gettingClaude
        case "signedOut": return .signIn
        case "signingIn": return .signingIn
        default: return s.brain?.one?.can == "no" || (studio.tour != nil && s.ready?.steps.contains { $0.id == "ai" && !$0.done } == true) ? .model : nil
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(alignment: .center, spacing: 44) {
                Group {
                    if step == .scan, let p = studio.pairing { Code(text: p.qr) } else { Yappy() }
                }
                .frame(width: 280, height: 280)
                VStack(alignment: .leading, spacing: 0) { words }.frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.horizontal, 44).frame(maxHeight: .infinity)
            .id(step).transition(.opacity)
            if step != .tools, step != .ready { Foot(studio: studio) }
        }
        .overlay(alignment: .topTrailing) {
            // Always there, whatever the window shows. Nobody finds settings that are only in a menu.
            Button { NSApp.sendAction(Selector(("showSettings")), to: nil, from: nil) } label: { Label("Settings", systemImage: "gearshape").labelStyle(.titleAndIcon) }
                .buttonStyle(GlassButton()).help("Model, tools, sound, files and phone (⌘,)").padding(.top, 4).padding(.trailing, 20)
        }
        .frame(minWidth: 760, idealWidth: 760, minHeight: 470, idealHeight: 470)
        .background(Stage().ignoresSafeArea())
        .foregroundStyle(.white)
        .animation(still ? nil : .easeOut(duration: 0.2), value: step)
        .alert("Buy videos on your phone", isPresented: $buying) { Button("OK") {} } message: { Text("Open Yappy.mov on your phone, then Settings and Get Videos. You see the prices there and pay with Apple or Google. We make those videos for you, and this Mac isn’t needed for them.") }
        .task(id: step) {
            guard step == .first else { return }
            atFirst = true
            before = studio.tour == nil ? [] : Set((studio.status?.videos ?? []).map(\.id))
            // As long as nothing has come, the phone opens the story when somebody looks at it.
            while !Task.isCancelled {
                if !(studio.status?.videos ?? []).contains(where: { !before.contains($0.id) }) { studio.act("first-video") }
                try? await Task.sleep(nanoseconds: 5_000_000_000)
            }
        }
    }

    private func after() { askedVoice = true; studio.tour = nil }
    private func on(to page: Int) { if studio.tour != nil { studio.tour = page } }
    private func openModels() { NSApp.sendAction(Selector(("showModels")), to: nil, from: nil) }

    /// Lines are broken by hand, where they read best.
    @ViewBuilder private func title(_ lines: String...) -> some View {
        VStack(alignment: .leading, spacing: 2) { ForEach(lines, id: \.self) { Text($0).font(.big(26)).fixedSize() } }
            .accessibilityElement(children: .ignore).accessibilityLabel(lines.joined(separator: " ")).accessibilityAddTraits(.isHeader)
    }
    @ViewBuilder private func text(_ t: String) -> some View { Text(t).font(.system(size: 15)).lineSpacing(3).fixedSize(horizontal: false, vertical: true).padding(.top, 10) }
    @ViewBuilder private func waiting(_ t: String) -> some View {
        HStack(spacing: 10) { ProgressView().controlSize(.small).colorScheme(.dark); Text(t).font(.system(size: 15, weight: .medium)) }.padding(.top, 24)
    }

    @ViewBuilder private var words: some View {
        switch step {
        case .starting:
            title("One moment")
            waiting("Yappy.mov is starting…")
        case .trouble:
            title("Something is wrong")
            text(studio.trouble ?? "")
            HStack(spacing: 10) {
                Button("Try Again") { studio.tryAgain() }.buttonStyle(GlassButton(yellow: true, big: true)).keyboardShortcut(.defaultAction)
                Button("Show the Log") { NSWorkspace.shared.open(Studio.log) }.buttonStyle(GlassButton())
            }.padding(.top, 24)
        case .getClaude, .signIn:
            title("Who makes", "your videos?")
            text("Pick one. You can change it later.")
            VStack(alignment: .leading, spacing: 16) {
                HomeRow(symbol: "sparkles", title: "Your Claude plan", about: "Pro or Max. Nothing more to pay.", button: step == .getClaude ? "Install" : "Sign In") { studio.act(step == .getClaude ? "claude-install" : "claude-login") }
                HomeRow(symbol: "key", title: "Your own API key", about: "From Anthropic, OpenRouter or DeepSeek. You pay them for every video.", button: "Add Key…") { openModels() }
                if Studio.shop { HomeRow(symbol: "cart", title: "Neither? Buy videos", about: "We make them for you. No account with anybody else.", button: "Prices…") { buying = true } }
            }.padding(.top, 20)
            Button { openModels() } label: { Text("ChatGPT works too").font(.system(size: 13)).underline() }.buttonStyle(.plain).padding(.top, 18)
        case .engine:
            title("One more thing")
            text("Your key is saved. Yappy uses it through Claude Code, which is free. You don’t need a Claude plan.")
            HStack(spacing: 10) {
                Button("Install Claude Code") { studio.act("claude-install") }.buttonStyle(GlassButton(yellow: true, big: true)).keyboardShortcut(.defaultAction)
                Button("Choose Another Model") { openModels() }.buttonStyle(GlassButton())
            }.padding(.top, 24)
        case .gettingClaude:
            title("Getting Claude")
            text("This takes about a minute.")
            waiting("Installing…")
        case .signingIn:
            title("Finish in", "your browser")
            text("When you have signed in there, this window goes on by itself.")
            waiting("Waiting for you to sign in…")
            HStack(spacing: 10) {
                Button("Open the Browser Again") { studio.act("claude-login") }.buttonStyle(GlassButton())
                Button("Cancel") { studio.act("cancel") }.buttonStyle(GlassButton()).keyboardShortcut(.cancelAction)
            }.padding(.top, 16)
        case .claudeReady:
            let b = studio.status?.brain
            title("Your AI is ready")
            // Whose plan it is depends on who was chosen. DeepSeek has none, only a key.
            let plan = b?.one?.maker == "Anthropic" ? b?.accounts.claude.plan : b?.one?.maker == "OpenAI" ? b?.accounts.codex.plan : nil
            text("\(b?.one?.name ?? "Claude") makes your videos" + (plan.map { ", with your \($0) plan." } ?? "."))
            HStack(spacing: 10) {
                Button("Continue") { studio.tour = 4 }.buttonStyle(GlassButton(yellow: true, big: true)).keyboardShortcut(.defaultAction)
                Button("Choose Another Model") { openModels() }.buttonStyle(GlassButton())
            }.padding(.top, 24)
        case .model:
            let one = studio.status?.brain?.one
            title("One thing is missing")
            text(one?.why ?? one?.tested?.problem ?? "The model that makes your videos can’t be used yet.")
            HStack(spacing: 10) {
                Button("Choose a Model") { openModels() }.buttonStyle(GlassButton(yellow: true, big: true)).keyboardShortcut(.defaultAction)
                if one?.maker == "Anthropic" { Button("See Claude’s Plans") { NSWorkspace.shared.open(URL(string: "https://claude.com/pricing")!) }.buttonStyle(GlassButton()) }
            }.padding(.top, 24)
        case .tools:
            if let s = studio.status?.setup {
                let going = s.asked == true, stuck = going && (s.parts ?? []).contains { $0.problem != nil }
                title(s.left == 0 ? "Your tools are ready" : going ? "Setting up your Mac" : "Get the tools")
                text(s.left == 0 ? "Everything this Mac needs to make your videos." : stuck ? (s.parts ?? []).compactMap(\.problem).first ?? "" : going ? "Everything is downloaded and set up by itself. When it is done, this window goes on." : "What this Mac needs to make your videos. One click downloads it and sets it up.")
                VStack(alignment: .leading, spacing: 0) { ForEach(s.parts ?? []) { PartRow(part: $0, going: s.asked == true) } }.padding(.top, 14)
                if s.left == 0 { Button("Continue") { on(to: 1) }.buttonStyle(GlassButton(yellow: true, big: true)).keyboardShortcut(.defaultAction).padding(.top, 18) }
                else if stuck { Button("Try Again") { studio.act("retry") }.buttonStyle(GlassButton(yellow: true, big: true)).keyboardShortcut(.defaultAction).padding(.top, 18) }
                else if going { ProgressView(value: s.here).tint(.karaoke).colorScheme(.dark).accessibilityLabel("Setting up your Mac").padding(.top, 18).padding(.trailing, 2) }
                else { Button("Download \(size(s.left))") { studio.act("download") }.buttonStyle(GlassButton(yellow: true, big: true)).keyboardShortcut(.defaultAction).padding(.top, 18) }
            }
        case .voice:
            if let v = studio.status?.voices {
                let one = v.first
                title("Your own voice,", "spoken by AI")
                text("Optional. Yappy can say your words again in your voice, without the “ums”. Without it, videos keep your real recording, cleaned up.")
                VStack(alignment: .leading, spacing: 4) {
                    Text(v.mac).font(.system(size: 13)).opacity(0.85)
                    if let one {
                        let place = v.inStudio(one) && one.state != "ready" ? "Already on this Mac, in VoiceStudio." : "Already on this Mac."
                        Text(v.speaks(one) ? "\(one.name) speaks your videos" : v.present(one) || one.state == "loading" ? one.name : "Best for this Mac: \(one.name)").font(.system(size: 15, weight: .semibold)).padding(.top, 4)
                        Text(one.state == "loading" ? (one.here ? "Getting it ready…" : "Downloading, \(Int(one.share * 100))% of \(size(one.bytes))") : v.present(one) ? "\(one.about) \(place)" : "\(one.about) \(one.languages). \(size(one.bytes)) download.").font(.system(size: 13)).opacity(0.85).monospacedDigit().fixedSize(horizontal: false, vertical: true)
                    } else { Text("No voice model fits this Mac.").font(.system(size: 15, weight: .semibold)).padding(.top, 4) }
                    if v.looking { Text("Looking for models you already have…").font(.system(size: 13)).opacity(0.85) }
                }.padding(.top, 14)
                HStack(spacing: 10) {
                    if let one, !v.speaks(one), one.state != "loading" {
                        Button(v.present(one) ? "Use" : "Download") { studio.act(v.use(one)); if studio.tour == nil { askedVoice = true } }.buttonStyle(GlassButton(yellow: true, big: true))
                        Button("Not Now") { after() }.buttonStyle(GlassButton()).keyboardShortcut(.cancelAction)
                    } else { Button("Continue") { after() }.buttonStyle(GlassButton(yellow: true, big: true)).keyboardShortcut(.defaultAction) }
                    Button("Show All Models") { NSApp.sendAction(Selector(("showVoices")), to: nil, from: nil) }.buttonStyle(GlassButton())
                }.padding(.top, 18)
                .onAppear { studio.act("voice-look") }
            }
        case .scan:
            title("Connect your phone")
            text("Open Yappy.mov on your phone and point it at this code.")
            let link = studio.link
            HStack(spacing: 10) { Lamp(on: link.on, size: 14); Text(link.on ? "\(link.title) is connected" : studio.status?.setup.phone == nil ? "No phone connected yet" : link.title).font(.system(size: 15, weight: .medium)) }.padding(.top, 22).accessibilityElement(children: .combine)
            HStack(spacing: 10) {
                if link.on || studio.status?.setup.phone != nil { Button("Continue") { on(to: 2) }.buttonStyle(GlassButton(yellow: true, big: true)).keyboardShortcut(.defaultAction) }
                // For a phone whose camera doesn't work: send the link to it and paste it in the app.
                Button(copied ? "Copied" : "No Camera? Copy a Link") {
                    guard let p = studio.pairing else { return }
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(p.qr, forType: .string)
                    copied = true
                }.buttonStyle(GlassButton())
            }.padding(.top, 22)
            // The page knows whether the App Store has it, so this line never gets old.
            if !link.on, studio.status?.setup.phone == nil {
                Button { NSWorkspace.shared.open(URL(string: "https://yappy.mov/iphone")!) } label: { Text("No app yet? Get it for your iPhone").font(.system(size: 13)).underline() }.buttonStyle(.plain).padding(.top, 18)
            }
        case .first:
            FirstVideo(studio: studio, before: before) { hadFirst = true; atFirst = false; on(to: 3) }
        case .ready:
            Home(studio: studio)
        }
        if let p = studio.status?.setup.problem, studio.trouble == nil {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Label(p, systemImage: "exclamationmark.triangle.fill").font(.system(size: 13, weight: .medium)).fixedSize(horizontal: false, vertical: true)
                Button("Try Again") { studio.act("retry") }.buttonStyle(GlassButton())
            }.padding(.top, 18)
        }
    }
}

extension Studio.Status.Broll {
    var about: String {
        switch state {
        case "ready": return files == 1 ? "1 file" : "\(files) files"
        case "missing": return "not there"
        case "blocked": return "no access"
        default: return "empty"
        }
    }
}

/// "574 MB", "1.6 GB", the way the Finder says it.
func size(_ bytes: Double) -> String {
    bytes < 1e9 ? ByteCountFormatter.string(fromByteCount: Int64(bytes), countStyle: .file) : "\((bytes / 1e9).formatted(.number.precision(.fractionLength(0...1)))) GB"
}

/// One of the downloads: what it is for, how big it is, and how far it is.
struct PartRow: View {
    let part: Studio.Status.Part
    let going: Bool
    private var name: String {
        switch part.id {
        case "hear": return "Understands what you say"
        case "draw": return "Draws the pictures"
        case "sounds": return "Makes the sound effects"
        case "music": return "Music to start with"
        default: return "Listens to every finished video"
        }
    }
    private var how: String { part.done ? "Ready" : part.problem != nil ? "Tries again soon" : going && part.share > 0 ? "\(Int(part.share * 100))% of \(size(part.bytes))" : size(part.bytes) }
    var body: some View {
        HStack(spacing: 9) {
            Image(systemName: part.done ? "checkmark.circle.fill" : part.problem != nil ? "exclamationmark.triangle.fill" : "arrow.down.circle").font(.system(size: 13)).frame(width: 16).opacity(part.done || part.problem != nil ? 1 : 0.85)
            Text(name).font(.system(size: 13, weight: .medium))
            Spacer(minLength: 8)
            Text(how).font(.system(size: 13)).monospacedDigit().opacity(0.85)
        }
        .frame(minHeight: 25).help(part.problem ?? "").accessibilityElement(children: .combine)
    }
}

/// What still loads in the background while the setup goes on. Without anything to say it isn't there.
struct Foot: View {
    @ObservedObject var studio: Studio
    var body: some View {
        if let s = studio.status?.setup, s.parts != nil, s.asked == true, s.left > 0 {
            HStack(spacing: 12) {
                ProgressView(value: s.here).frame(width: 110).tint(.karaoke).colorScheme(.dark).accessibilityLabel("Download")
                Text("The rest is still downloading: \(Int(s.here * 100))% of \(size(s.bytes))").monospacedDigit()
                Spacer()
            }
            .font(.system(size: 13)).padding(.horizontal, 24).frame(height: 48).background(.black.opacity(0.16))
        }
    }
}

struct Yappy: View {
    var body: some View {
        if let image = Bundle.main.image(forResource: "yappy") { Image(nsImage: image).resizable().scaledToFit().padding(20).accessibilityHidden(true) }
    }
}
