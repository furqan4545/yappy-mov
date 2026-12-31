import AppKit
import SwiftUI

// The buttons and tabs of both windows: Apple's own Liquid Glass where macOS has it (26 and newer), and a drawn likeness of it before that.
// Only what can be pressed is glass. Lists and texts lie flat on the blue, where they can be read.

extension Color {
    /// What went wrong, on the blue. Red itself can hardly be seen there.
    static let coral = Color(red: 1, green: 0.66, blue: 0.6)
}

/// The brand's blue with a soft light from above, so that the glass has something to bend.
struct Stage: View {
    var body: some View {
        ZStack {
            Color.stage
            RadialGradient(colors: [Color(red: 0.36, green: 0.55, blue: 1).opacity(0.6), .clear], center: .init(x: 0.12, y: -0.05), startRadius: 0, endRadius: 520)
            RadialGradient(colors: [Color(red: 0.24, green: 0.42, blue: 1).opacity(0.55), .clear], center: .init(x: 1.05, y: 0.62), startRadius: 0, endRadius: 420)
            LinearGradient(colors: [.clear, .black.opacity(0.16)], startPoint: .center, endPoint: .bottom)
        }
    }
}

/// `yellow`: the one thing to press on a page. The others are clear, and the blue shines through.
private struct Glassy<S: Shape>: ViewModifier {
    let shape: S, yellow: Bool, pressed: Bool
    @Environment(\.accessibilityReduceTransparency) private var solid
    @Environment(\.colorSchemeContrast) private var contrast
    func body(content: Content) -> some View {
        let plain = solid || contrast == .increased
        if #available(macOS 26, *), !plain {
            // The yellow is painted, not a tint: macOS takes the tint out of glass in a window that isn't in front, and dark letters would stand on blue.
            content.background(yellow ? AnyShapeStyle(LinearGradient(colors: [Color(red: 1, green: 0.94, blue: 0.56).opacity(0.94), .karaoke.opacity(0.94)], startPoint: .top, endPoint: .bottom)) : AnyShapeStyle(.white.opacity(0.06)), in: shape)
                .glassEffect(Glass.clear.interactive(), in: shape)
                .overlay { Shine(shape: shape, strength: yellow ? 0.6 : 0.8) }
        } else {
            content
                .background(yellow ? AnyShapeStyle(Color.karaoke) : AnyShapeStyle(.white.opacity(plain ? 0.3 : 0.18)), in: shape)
                .overlay { Shine(shape: shape, strength: plain ? 0.4 : 1) }
        }
    }
}
/// Light that catches the upper edge, and a little of it again at the lower one.
private struct Shine<S: Shape>: View {
    let shape: S, strength: Double
    var body: some View {
        ZStack {
            shape.fill(LinearGradient(stops: [.init(color: .white.opacity(0.34), location: 0), .init(color: .white.opacity(0.06), location: 0.48), .init(color: .clear, location: 0.5)], startPoint: .top, endPoint: .bottom))
            shape.stroke(LinearGradient(stops: [.init(color: .white.opacity(0.85), location: 0), .init(color: .white.opacity(0.15), location: 0.45), .init(color: .white.opacity(0.45), location: 1)], startPoint: .topLeading, endPoint: .bottomTrailing), lineWidth: 1)
        }
        .opacity(strength).allowsHitTesting(false).accessibilityHidden(true)
    }
}

struct GlassButton: ButtonStyle {
    var yellow = false, big = false
    @Environment(\.isEnabled) private var on
    @Environment(\.accessibilityReduceMotion) private var still
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: big ? 15 : 13, weight: yellow ? .semibold : .medium))
            .foregroundStyle(yellow ? Color.nightInk : .white).lineLimit(1).fixedSize()
            .padding(.horizontal, big ? 22 : 14).frame(minHeight: big ? 40 : 28)
            .modifier(Glassy(shape: Capsule(), yellow: yellow, pressed: configuration.isPressed))
            .contentShape(Capsule())
            .scaleEffect(configuration.isPressed && !still ? 0.97 : 1)
            .brightness(configuration.isPressed ? 0.06 : 0)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
            .opacity(on ? 1 : 0.45)
    }
}

/// The piece of glass under the open tab. It glides over to the next one.
struct Lens: View {
    var body: some View { Color.clear.modifier(Glassy(shape: RoundedRectangle(cornerRadius: 14, style: .continuous), yellow: false, pressed: false)) }
}
