import AppKit
import SwiftUI
// Pictures of every step of the window, without showing it: mac/preview.sh <folder>
@main struct Preview {
    @MainActor static func main() {
        NSApplication.shared.setActivationPolicy(.accessory)
        let dir = CommandLine.arguments[1], here = URL(fileURLWithPath: CommandLine.arguments[2])
        typealias S = Studio.Status
        let pair = Studio.Pairing(name: "My Mac", qr: "yapperboard://pair?d=" + String(repeating: "eyJ2IjoxLCJuYW1lIjoiTXkgTWFjIiwidG9rZW4i", count: 6))
        func s(_ claude: String, model: Double = 1, browser: Bool = true, problem: String? = nil, phone: Double? = nil, tunnel: String? = "https://x", videos: [S.Video] = [], voice: S.Voice? = nil, broll: S.Broll? = nil, parts: [S.Part]? = nil, asked: Bool? = nil, brain: Studio.Brain? = nil, details: Studio.Details? = nil, voices: Studio.Voices? = nil) -> S {
            S(tunnel: tunnel, setup: .init(claude: claude, model: model >= 1, modelShare: model, browser: browser, problem: problem, phone: phone, phones: phone == nil ? nil : [.init(id: "a", model: "iPhone18,2", seen: phone! > 10 ? phone! : Date().timeIntervalSince1970 * 1000 - 540_000)] + (problem == nil && broll?.state == "ready" && videos.contains { $0.state != "done" } ? [.init(id: "b", model: "Google Pixel 9", seen: 1)] : []), parts: parts, asked: asked), voice: voice, broll: broll, videos: videos, brain: brain, details: details, voices: voices)
        }
        func parts(_ x: Double...) -> [S.Part] { zip(["hear", "draw", "sounds", "music", "listens"], [574_041_195, 105_060_087, 147_584_805, 182_922_528, 969_593_651]).enumerated().map { .init(id: $1.0, bytes: $1.1, share: x[$0], done: x[$0] >= 1, problem: x[$0] < 0 ? "The music couldn’t be downloaded yet." : nil) } }
        let folder = S.Broll(place: "Movies › Yappy B-roll", files: 223, state: "ready", folder: "/x")
        let done = [S.Video(id: "1", title: "The weekend I finally switched off", percent: 100, message: "", state: "done", file: "/x"), S.Video(id: "2", title: "Why I almost didn’t go to the gym today, and what happened when I did anyway", percent: 100, message: "", state: "done", file: "/y")]
        let making = [S.Video(id: "3", title: "Coffee with a stranger", percent: 42, message: "Drawing scene 3 of 8", state: "working", file: nil)] + done
        // The settings, pane by pane
        typealias B = Studio.Brain
        let now = Date().timeIntervalSince1970 * 1000
        let good = B.Tested(at: now - 7_200_000, ok: true, seconds: 14, usd: 0.03, model: "claude-opus-5-6", checks: [.init(id: "program", ok: true, text: "Claude Code 2.1.345 is on this Mac"), .init(id: "account", ok: true, text: "Signed in with a Max 20x plan"), .init(id: "answer", ok: true, text: "It answers"), .init(id: "shape", ok: true, text: "It fills in the plan of a video correctly"), .init(id: "tools", ok: true, text: "It uses Yappy’s tools"), .init(id: "sees", ok: true, text: "It can see pictures: it read the number 4817")], problem: nil)
        let bad = B.Tested(at: now - 60_000, ok: false, seconds: 3, usd: nil, model: nil, checks: [.init(id: "program", ok: true, text: "Claude Code 2.1.345 is on this Mac"), .init(id: "account", ok: false, text: "The key has no money left on it"), .init(id: "answer", ok: nil, text: "It answers"), .init(id: "shape", ok: nil, text: "It fills in the plan of a video correctly"), .init(id: "tools", ok: nil, text: "It uses Yappy’s tools"), .init(id: "sees", ok: nil, text: "It can see pictures")], problem: "Top up at platform.deepseek.com, then test again.")
        func brain(_ chosen: String, testing: String = "", key: Bool = false) -> B {
            B(chosen: chosen, effort: "auto", auto: "xhigh", brains: [
                .init(id: "opus", name: "Claude Opus 5.6", maker: "Anthropic", model: "claude-opus-5-6", about: "Makes the best videos. Uses the most of your plan.", efforts: ["low", "medium", "high", "xhigh", "max"], can: "yes", why: nil, tested: good, testing: testing == "opus"),
                .init(id: "sonnet", name: "Claude Sonnet 5.6", maker: "Anthropic", model: "claude-sonnet-5-6", about: "Faster, and uses less of your plan.", efforts: ["low", "medium", "high", "xhigh", "max"], can: "yes", why: nil, tested: nil, testing: testing == "sonnet"),
                .init(id: "fable", name: "Claude Fable 5.2", maker: "Anthropic", model: "claude-fable-5-2", about: "The biggest Claude. May cost extra on top of your plan.", efforts: ["low", "medium", "high", "xhigh", "max"], can: "yes", why: nil, tested: nil, testing: false),
                .init(id: "astra", name: "GPT-6.3 Astra", maker: "OpenAI", model: "gpt-6.3-astra", about: "Uses your ChatGPT plan.", efforts: ["low", "medium", "high", "xhigh", "max"], can: "no", why: "Your ChatGPT plan is Free. Astra needs Plus or higher.", tested: nil, testing: false),
                .init(id: "deepseek", name: "DeepSeek V4.1 Flash", maker: "DeepSeek", model: "deepseek-flash", about: "The cheapest. You pay DeepSeek for what you use.", efforts: ["low", "high", "max"], can: key ? "yes" : "no", why: key ? nil : "Needs a key from DeepSeek. Add it below.", tested: key ? bad : nil, testing: false),
            ], accounts: .init(claude: .init(program: "Claude Code", version: "2.1.345", path: "/x", signedIn: true, plan: "Max 20x", detail: nil), codex: .init(program: "Codex", version: "0.180.0", path: "/x", signedIn: true, plan: "Free", detail: nil), deepseek: .init(program: "Claude Code", version: nil, path: nil, signedIn: key, plan: nil, detail: key ? "$0.00 left" : nil)))
        }
        let details = Studio.Details(version: "1.3.0", home: "/x", log: "/x", tools: [
            .init(id: "hear", name: "Whisper", version: "1.9.5", bytes: 574_041_195, state: "ready", share: 1, where: "/x", about: "Understands what you say"),
            .init(id: "draw", name: "HyperFrames and Chrome", version: "0.10.7", bytes: 118_000_000, state: "ready", share: 1, where: "/x", about: "Draws the pictures"),
            .init(id: "ffmpeg", name: "FFmpeg", version: "9.0.2", bytes: 46_000_000, state: "ready", share: 1, where: "/x", about: "Puts picture and sound together"),
            .init(id: "sounds", name: "earshot", version: "1.0.0", bytes: 176_000_000, state: "ready", share: 1, where: "/x", about: "Makes the sound effects"),
            .init(id: "music", name: "Music", version: nil, bytes: 183_000_000, state: "loading", share: 0.62, where: "/x", about: "Free pieces to start with"),
            .init(id: "listens", name: "Listening models", version: nil, bytes: 1_490_000_000, state: "missing", share: 0, where: nil, about: "Listen to every finished video"),
        ], sound: .init(makes: true, listens: true, sounds: 790, music: .init(here: 78, all: 503)), voice: .init(state: "ready", engine: "VoiceStudio", name: "Ali"), space: .init(videos: 393_000_000, tools: 2_600_000_000, music: 183_000_000), tunnel: .init(state: "open", address: "x"), videos: .init(made: 4, folder: "/x"))
        let panes: [(String, Pane, B)] = [("s1-ai", .ai, brain("opus")), ("s1-ai-testing", .ai, brain("sonnet", testing: "sonnet")), ("s1-ai-deepseek", .ai, brain("deepseek", key: true)), ("s2-tools", .tools, brain("opus")), ("s3-sound", .sound, brain("opus")), ("s3-sound-8gb", .sound, brain("sonnet")), ("s3-sound-mine", .sound, brain("opus")), ("s4-files", .files, brain("opus")), ("s5-phone", .phone, brain("opus")), ("s6-general", .general, brain("opus"))]
        // Real windows, far outside the screen: glass is drawn by the window server, and a view can't draw it by itself.
        func picture(_ v: NSView, _ size: NSSize, dark: Bool, _ name: String) {
            final class Outside: NSWindow { override func constrainFrameRect(_ r: NSRect, to screen: NSScreen?) -> NSRect { r } }
            let w = Outside(contentRect: NSRect(origin: NSPoint(x: -4000, y: -4000), size: size), styleMask: [.titled, .closable, .fullSizeContentView], backing: .buffered, defer: false)
            w.titlebarAppearsTransparent = true
            w.titleVisibility = .hidden
            w.isReleasedWhenClosed = false
            w.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
            w.contentView = v
            w.setContentSize(size)
            w.orderFrontRegardless()
            RunLoop.main.run(until: Date().addingTimeInterval(0.6))
            let shot = Process()
            shot.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
            shot.arguments = ["-x", "-o", "-l\(w.windowNumber)", "\(dir)/\(name)\(dark ? "-dark" : "").png"]
            try! shot.run(); shot.waitUntilExit()
            w.close()
        }
        func voices(_ memory: Double, other: String? = nil, state: String = "none", inStudio: Bool = false, looking: Bool = false) -> Studio.Voices {
            let need: [(String, String, String, String, String, Double, Double, Double)] = [
                ("qwen3", "Qwen3-TTS", "Alibaba", "Close to your real voice, and quick.", "English and 9 more", 2_695_186_240, 16, 4.8), ("drama3", "Drama 3", "Fish Audio", "The most lively voice. It follows the mood of every video.", "83 languages", 20_325_204_480, 36, 20), ("voxcpm2", "VoxCPM2", "OpenBMB", "Closest to your real voice.", "30 languages", 2_955_007_488, 16, 3.7),
                ("zonos3", "ZONOS3-Mini", "Zyphra", "The smallest and by far the fastest.", "English and 8 more", 1_160_861_792, 8, 1.9)]
            let best = memory >= 16 ? "qwen3" : "zonos3"
            return .init(machine: .init(chip: memory > 40 ? "Apple M5 Pro" : "Apple M2", memoryGB: memory, freeGB: 45, macos: "27.2"), models: need.map { x in
                .init(id: x.0, name: x.1, maker: x.2, about: x.3, languages: x.4, bytes: x.5, needsGB: x.6, takesGB: x.7, credit: x.0 == "drama3" ? "Built with Fish Audio" : nil, can: memory >= x.6, why: memory >= x.6 ? nil : "Needs a Mac with \(Int(x.6)) GB of memory. This one has \(Int(memory)) GB.", recommended: x.0 == best, state: x.0 == best ? state : "none", share: 0.42, problem: nil, chosen: x.0 == best && state == "ready", here: inStudio && x.0 == "drama3") }, other: other, studio: .init(open: inStudio, has: inStudio ? ["drama3", "voxcpm2"] : [], speaks: other == "voicestudio" && state != "ready" ? "drama3" : nil), looking: looking)
        }
        let all: [(String, S?, Studio.Pairing?, String?)] = [
            ("1-start", nil, nil, nil), ("2-get", s("none", model: 0.31, browser: false, tunnel: nil), pair, nil), ("3-getting", s("installing", model: 0.44, browser: true, tunnel: nil), pair, nil),
            ("4-signin", s("signedOut", model: 0.8), pair, nil), ("5-browser", s("signingIn"), pair, nil), ("6-scan", s("ready", tunnel: nil), pair, nil), ("5a-tools", s("ready", parts: parts(0, 0, 0, 0, 0), asked: false), pair, nil), ("5b-tools", s("ready", parts: parts(1, 1, 0.62, 0.18, 0.04), asked: true), pair, nil), ("5c-tools", s("ready", parts: parts(1, 1, 1, -1, 0.44), asked: true), pair, nil), ("7-tools", s("ready", phone: 1, videos: done, parts: parts(1, 1, 1, 0.8, 0.44), asked: true), pair, nil), ("7-ready", s("ready", phone: 1, videos: done, broll: .init(place: "Movies › Yappy B-roll", files: 0, state: "empty", folder: "/x")), pair, nil),
            ("7-voice", s("ready", phone: 1, videos: done, voice: .init(state: "ready", name: "Ali")), pair, nil), ("5d-model", s("ready", brain: brain("astra")), pair, nil), ("7-made-by", s("ready", phone: 1, videos: done, voice: .init(state: "ready", name: "Ali"), broll: folder, brain: brain("opus")), pair, nil), ("2-get-other", s("none", brain: brain("opus")), pair, nil), ("8-making", s("ready", phone: 1, videos: making, voice: .init(state: "ready", name: "Ali"), broll: .init(place: "Pictures › … › Summer in Portugal with everybody › Best clips", files: 1214, state: "ready", folder: "/x")), pair, nil), ("9-problem", s("ready", model: 0.2, problem: "The speech model couldn’t be downloaded. Check the internet connection and try again.", phone: nil, tunnel: nil), pair, nil),
            ("t3-ai", s("ready", phone: 1, brain: brain("opus")), pair, nil), ("t0-tools", s("ready", phone: 1, parts: parts(1, 1, 1, 1, 1), asked: true, brain: brain("opus")), pair, nil), ("t4-voice", s("ready", phone: 1, brain: brain("opus"), voices: voices(48, other: "voicestudio", inStudio: true)), pair, nil), ("v-48gb", s("ready", brain: brain("opus"), voices: voices(48, looking: true)), pair, nil), ("v-has", s("ready", brain: brain("opus"), voices: voices(48, inStudio: true)), pair, nil), ("h-offline", s("ready", phone: 1, videos: done, broll: folder, brain: brain("opus")), pair, nil), ("h-new", s("ready", phone: 1, videos: done, broll: .init(place: "Movies › Yappy B-roll", files: 0, state: "new", folder: "/x"), brain: brain("opus")), pair, nil), ("h-gone", s("ready", phone: 1, videos: done, broll: .init(place: "Desktop › Clips › Summer", files: 0, state: "missing", chosen: true, folder: "/x"), brain: brain("opus")), pair, nil), ("a1-who", s("none", phone: 1, videos: done), pair, nil), ("a2-signedout", s("signedOut", phone: 1, videos: done), pair, nil), ("f1-wait", s("none", phone: 1), pair, nil), ("f2-making", s("none", phone: 1, videos: [.init(id: "n", title: "My first video", percent: 46, message: "Adding the music", state: "working")]), pair, nil), ("f3-done", s("none", phone: 1, videos: [.init(id: "n", title: "My first video", percent: 100, message: "", state: "done", file: "/x")]), pair, nil), ("n-scan", s("none", tunnel: nil), pair, nil), ("t1-scan", s("ready", phone: 1, brain: brain("opus")), pair, nil), ("v-8gb", s("ready", brain: brain("opus"), voices: voices(8)), pair, nil), ("v-16gb-loading", s("ready", phone: 1, brain: brain("opus"), voices: voices(16, state: "loading")), pair, nil),
            ("10-trouble", nil, nil, "Yappy.mov can’t start its video program."),
            ("h-away", { var x = s("ready", phone: Date().timeIntervalSince1970 * 1000 - 190_000, videos: done, broll: folder, brain: brain("opus")); x.setup.phones = x.setup.phones?.map { var p = $0; p.here = false; return p }; x.setup.phoneHere = false; return x }(), pair, nil),
            ("h-music", { var x = s("ready", phone: 1, videos: done, broll: folder, brain: brain("opus")); x.music = .init(state: "ready", place: "Desktop › My music", folder: "/Users/ali/Desktop/My music", songs: 65, heard: 65); return x }(), pair, nil), ("h-nomusic", { var x = s("ready", phone: 1, videos: done, broll: folder, brain: brain("opus")); x.music = .init(state: "none", place: "", folder: "", songs: 0, heard: 0); return x }(), pair, nil),
            ("h-missing", { var x = s("ready", phone: 1, videos: done, broll: folder, brain: brain("deepseek", key: true)); x.ready = .init(ready: false, steps: [.init(id: "ai", done: false, text: "The key has no money left on it")]); return x }(), pair, nil),
        ]
        // With the real answer of a running studio: does everything in it fit?
        if CommandLine.arguments.count > 3 {
            let real = try! JSONDecoder().decode(S.self, from: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[3])))
            let studio = Studio()
            studio.pretend(real, pair)
            picture(NSHostingView(rootView: Main(studio: studio)), NSSize(width: 760, height: 470), dark: false, "real-main")
            for p in Pane.allCases { picture(NSHostingView(rootView: SettingsView(studio: studio, open: OpenPane(p))), SettingsView.size, dark: false, "real-\(p.rawValue)") }
            return
        }
        for dark in [false, true] {
            for (name, pane, b) in panes where !dark || name == "s3-sound-mine" {
                let studio = Studio()
                studio.pretend(s("ready", phone: now - 300_000, videos: done, voice: .init(state: "ready", name: "Ali"), broll: folder, brain: b, details: details, voices: name == "s3-sound-8gb" ? voices(8, state: "loading") : name == "s3-sound-mine" ? voices(48, other: "voicestudio", inStudio: true) : voices(48, other: "voicestudio", state: "ready", inStudio: true)), pair)
                picture(NSHostingView(rootView: SettingsView(studio: studio, open: OpenPane(pane))), SettingsView.size, dark: dark, name)
            }
        }
        for dark in [false, true] {
            for (name, status, p, t) in all where !dark || ["6-scan", "8-making", "5b-tools"].contains(name) {
                let studio = Studio()
                studio.pretend(status, p, trouble: t)
                if name.hasPrefix("t") { studio.tour = Int(name.dropFirst().prefix(1)) }
                if name == "v-16gb-loading" { studio.tour = 4 }
                if name == "h-offline" { studio.pretendOffline() }
                // The page has to be open when the video gets ready.
                if name == "f3-done" { studio.pretend(s("none", phone: 1), p); DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { studio.pretend(status, p) } }
                UserDefaults.standard.set(false, forKey: "firstVideo")
                UserDefaults.standard.set(false, forKey: "askedVoice")
                picture(NSHostingView(rootView: Main(studio: studio)), NSSize(width: 760, height: 502), dark: dark, name)
            }
        }
    }
}
