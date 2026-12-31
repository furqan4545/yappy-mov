import AppKit
import SwiftUI

// The page everybody sees every day. It answers one question first: are the phone and this Mac connected? Then the two things somebody may want
// here, and nothing else. Everything that is set up once lives in the settings.

extension Color {
    static let lampGreen = Color(red: 0.27, green: 0.94, blue: 0.5)
    static let lampRed = Color(red: 1, green: 0.32, blue: 0.3)
}

/// Green when phone and Mac are connected, red when they aren't. The words beside it always say it too.
struct Lamp: View {
    let on: Bool
    /// The phone is known and its app is closed: nothing is wrong, and nothing is connected right now.
    var calm = false
    var size: CGFloat = 11
    var body: some View {
        let color = on ? Color.lampGreen : calm ? Color(white: 0.86) : .lampRed
        Circle().fill(RadialGradient(colors: [.white.opacity(0.85), color], center: .init(x: 0.36, y: 0.3), startRadius: 0, endRadius: size * 0.62))
            .overlay { Circle().stroke(.white.opacity(0.9), lineWidth: max(1, size / 10)) }
            .frame(width: size, height: size)
            .shadow(color: color, radius: size * 0.35).shadow(color: color.opacity(0.7), radius: size * 0.9)
            .accessibilityHidden(true)
    }
}

extension Studio {
    struct Link: Equatable { var on: Bool; var calm = false; var title: String; var about: String }
    /// Whether the phone and this Mac are connected, in words.
    var link: Link {
        guard let s = status else { return Link(on: false, title: "One moment", about: "Yappy.mov is starting.") }
        guard let name = s.setup.connected else { return Link(on: false, title: "No phone connected", about: "Connect it to make videos.") }
        guard online else { return Link(on: false, title: "This Mac is offline", about: "Your phone can’t reach it until it is back on the internet.") }
        // Green only while it really is: a phone that was here once and is in airplane mode now isn't connected.
        guard let now = s.setup.hereNow else {
            if s.setup.phones?.first?.asleep == true {
                return Link(on: false, calm: true, title: name, about: working == nil ? "Yappy.mov is closed on it. It connects when you open it." : "Yappy.mov is closed on it. The video goes there when it’s ready.")
            }
            let last = (s.setup.phones?.first?.seen ?? s.setup.phone).map { Date(timeIntervalSince1970: $0 / 1000).formatted(.relative(presentation: .named)) }
            return Link(on: false, title: "\(name) isn’t here right now", about: (last.map { "Last here \($0). " } ?? "") + "Open Yappy.mov on it to connect.")
        }
        return Link(on: true, title: now, about: s.tunnel != nil ? "Connected. Works from anywhere." : s.outside == "shut" ? "Works on this Wi-Fi only. Away from home your phone can’t reach this Mac right now." : "Works on this Wi-Fi. The way from outside is just opening…")
    }
}

/// The Mac, the phone, and the lamp between them.
struct LinkCard: View {
    let link: Studio.Link
    var body: some View {
        VStack(spacing: 12) {
            HStack(spacing: 14) {
                Image(systemName: "laptopcomputer").font(.system(size: 46, weight: .light))
                ZStack {
                    Path { p in p.move(to: CGPoint(x: 0, y: 1.5)); p.addLine(to: CGPoint(x: 92, y: 1.5)) }
                        .stroke(link.on ? Color.lampGreen : .white.opacity(0.5), style: StrokeStyle(lineWidth: 3, lineCap: .round, dash: link.on ? [] : [1, 8])).frame(width: 92, height: 3)
                    Lamp(on: link.on, calm: link.calm, size: 20)
                }
                Image(systemName: "iphone").font(.system(size: 50, weight: .light)).opacity(link.on ? 1 : 0.5)
            }.frame(height: 56).accessibilityHidden(true)
            VStack(spacing: 2) {
                Text(link.title).font(.system(size: 17, weight: .semibold)).multilineTextAlignment(.center).lineLimit(2)
                Text(link.about).font(.system(size: 13)).opacity(0.88).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity).padding(.vertical, 16).padding(.horizontal, 12)
        .background(.white.opacity(0.1), in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(.white.opacity(0.14)) }
        .accessibilityElement(children: .ignore).accessibilityLabel(link.on ? "\(link.title). \(link.about)" : "Not connected. \(link.title). \(link.about)")
    }
}

/// One thing on the page: what it is, how it stands, and the one button for it.
struct HomeRow: View {
    let symbol: String, title: String
    let about: String, button: String
    var open: (() -> Void)? = nil
    let press: () -> Void
    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            Image(systemName: symbol).font(.system(size: 19)).frame(width: 28)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.system(size: 14, weight: .semibold)).fixedSize(horizontal: false, vertical: true)
                Text(about).font(.system(size: 12.5)).opacity(0.86).lineLimit(3).truncationMode(.middle).fixedSize(horizontal: false, vertical: true)
            }
            .contentShape(Rectangle()).onTapGesture { open?() }.help(open == nil ? "" : "Show in Finder")
            Spacer(minLength: 6)
            Button(button, action: press).buttonStyle(GlassButton())
        }.accessibilityElement(children: .contain)
    }
}

extension Studio.Status.Broll {
    /// Somebody has chosen it, or put something into the one we suggest.
    var isSet: Bool { chosen == true || files > 0 }
    var name: String { place.components(separatedBy: " › ").last ?? place }
}

struct BrollRow: View {
    @ObservedObject var studio: Studio
    let b: Studio.Status.Broll
    var body: some View {
        if !b.isSet {
            HomeRow(symbol: "photo.on.rectangle", title: "Set up your B-roll folder", about: "Optional: your own photos and clips. Without them, Yappy picks the pictures for you.", button: "Set Up…") { studio.chooseBroll() }
        } else if b.state == "missing" || b.state == "blocked" {
            HomeRow(symbol: "exclamationmark.triangle.fill", title: b.state == "missing" ? "Your B-roll folder is gone" : "Yappy can’t open your B-roll folder", about: "\(b.name). Until it’s back, Yappy picks the pictures for you.", button: "Change…") { studio.chooseBroll() }
        } else {
            HomeRow(symbol: "photo.on.rectangle", title: "Your B-roll folder", about: "\(b.name), \(b.files == 0 ? "still empty" : b.about)", button: "Change…", open: studio.showBroll) { studio.chooseBroll() }
        }
    }
}

extension Studio.Status.Music {
    var isSet: Bool { state != "none" }
    var name: String { place.components(separatedBy: " › ").last ?? place }
    var about: String {
        switch state {
        case "missing": return "not there"
        case "blocked": return "no access"
        case "empty": return "still empty"
        default: return (songs == 1 ? "1 song" : "\(songs) songs") + (heard < songs ? ", \(heard) listened to so far" : "")
        }
    }
}

struct MusicRow: View {
    @ObservedObject var studio: Studio
    let m: Studio.Status.Music
    var body: some View {
        if !m.isSet {
            HomeRow(symbol: "music.note", title: "Set up your music folder", about: "Optional: your own songs. Without them, Yappy adds the music by itself.", button: "Set Up…") { studio.chooseMusic() }
        } else if m.state == "missing" || m.state == "blocked" {
            HomeRow(symbol: "exclamationmark.triangle.fill", title: m.state == "missing" ? "Your music folder is gone" : "Yappy can’t open your music folder", about: "\(m.name). Until it’s back, Yappy adds the music by itself.", button: "Change…") { studio.chooseMusic() }
        } else {
            HomeRow(symbol: "music.note", title: "Your music folder", about: "\(m.name), \(m.about)", button: "Change…", open: studio.showMusic) { studio.chooseMusic() }
        }
    }
}

struct Home: View {
    @ObservedObject var studio: Studio
    private func go(_ what: String) { NSApp.sendAction(Selector((what)), to: nil, from: nil) }
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // The phone doesn't record as long as something is missing, so this page doesn't say that all is well.
            let closed = studio.status?.ready?.ready == false
            Text(studio.working != nil ? "Making your video" : closed ? "One thing is missing" : "Ready when you are").font(.big(26)).accessibilityAddTraits(.isHeader)
            if let v = studio.working {
                Text(v.title).font(.system(size: 15, weight: .semibold)).lineLimit(2).padding(.top, 10)
                ProgressView(value: min(100, max(0, v.percent ?? 0)), total: 100).tint(.karaoke).colorScheme(.dark).padding(.top, 10)
                Text("\(Int(v.percent ?? 0))%  \(v.message ?? "")").font(.system(size: 13)).monospacedDigit().lineLimit(1).padding(.top, 4)
            } else {
                Text(closed ? "Your phone waits until this is fixed." : "Talk to your phone. This Mac makes the video and sends it back.").font(.system(size: 15)).lineSpacing(3).fixedSize(horizontal: false, vertical: true).padding(.top, 8)
            }
            Button { go("showPhone") } label: { LinkCard(link: studio.link) }.buttonStyle(.plain).help("Phones, and how to connect another one").padding(.top, 16)
            if studio.working == nil {
                VStack(alignment: .leading, spacing: 14) {
                    if let one = studio.status?.brain?.one, one.tested?.ok == false {
                        HomeRow(symbol: "exclamationmark.triangle.fill", title: "\(one.name) doesn’t work", about: "It makes your videos. Choose another one, or see what is wrong.", button: "Fix…") { go("showModels") }
                    }
                    if let b = studio.status?.broll { BrollRow(studio: studio, b: b) }
                    if let m = studio.status?.music { MusicRow(studio: studio, m: m) }
                    if let v = studio.status?.videos.first(where: { $0.state == "done" && $0.file != nil }), let f = v.file {
                        HomeRow(symbol: "play.rectangle", title: "Your latest video", about: v.title, button: "Play") { NSWorkspace.shared.open(URL(fileURLWithPath: f)) }
                    }
                }.padding(.top, 18)
            }
        }
    }
}

/// The setup's page while somebody makes their first video. The phone shows the story meanwhile.
struct FirstVideo: View {
    @ObservedObject var studio: Studio
    /// The videos that were there before.
    let before: Set<String>
    let next: () -> Void
    private var video: Studio.Status.Video? { studio.status?.videos.first { !before.contains($0.id) } }
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            let v = video
            VStack(alignment: .leading, spacing: 2) {
                if v == nil { Text("Now talk to"); Text("your phone") } else if v?.state == "done" { Text("Your first video"); Text("is ready") } else if v?.state == "failed" { Text("That didn’t work") } else { Text("Making your"); Text("first video") }
            }.font(.big(26)).accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
            Group {
                if let v, v.state == "done" { Text("It’s on your phone. All you did was talk.") }
                else if let v, v.state == "failed" { Text((v.message ?? "Something went wrong.") + " Try it again on your phone.") }
                else if v != nil { Text("This Mac is on it. The video goes to your phone by itself.") }
                else { Text("Open Yappy.mov on it. It shows you a short story: read it out loud. That’s all.") }
            }.font(.system(size: 15)).lineSpacing(3).fixedSize(horizontal: false, vertical: true).padding(.top, 10)
            if let v, v.state != "done", v.state != "failed", v.state != "cancelled" {
                ProgressView(value: min(100, max(0, v.percent ?? 0)), total: 100).tint(.karaoke).colorScheme(.dark).padding(.top, 20)
                Text("\(Int(v.percent ?? 0))%  \(v.message ?? "")").font(.system(size: 13)).monospacedDigit().lineLimit(1).padding(.top, 6)
            } else if v?.state != "done" { LinkCard(link: studio.link).padding(.top, 18) }
            HStack(spacing: 10) {
                if let v, v.state == "done" {
                    if let f = v.file { Button("Watch It Here") { NSWorkspace.shared.open(URL(fileURLWithPath: f)) }.buttonStyle(GlassButton(yellow: true, big: true)) }
                    Button("Continue", action: next).buttonStyle(GlassButton(yellow: v.file == nil, big: v.file == nil)).keyboardShortcut(.defaultAction)
                } else if v == nil || v?.state == "failed" || v?.state == "cancelled" || v?.state == "uploading" { Button("Skip", action: next).buttonStyle(GlassButton()) }
            }.padding(.top, 20)
        }
    }
}
