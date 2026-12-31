import type { ExpoConfig } from "expo/config";

const BUNDLE_ID = process.env.YAPPERBOARD_BUNDLE_ID ?? "com.yapperboard.app";
// One higher for every build that goes on a phone, so that two builds can be told apart.
const BUILD = "25";
/** Our own studio is only there with its address. Without it nothing a person says or adds ever reaches us. */
const STUDIO = !!process.env.EXPO_PUBLIC_CLOUD_URL;
const googleIos = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;

const MIC = "Yappy.mov records your voice so it can be made into a video.";
const SCAN = "Yappy.mov uses the camera to scan the code on your computer.";
const LOCAL = "Yappy.mov sends your recording to your own computer on this network and gets the video back.";

const config: ExpoConfig = {
  name: "Yappy.mov",
  slug: "yapperboard",
  scheme: "yapperboard",
  version: "1.0.0",
  orientation: "default",
  icon: "./assets/brand/icon.png",
  userInterfaceStyle: "automatic",
  backgroundColor: "#1530E0",
  ios: {
    bundleIdentifier: BUNDLE_ID,
    buildNumber: BUILD,
    supportsTablet: false,
    usesAppleSignIn: true,
    appleTeamId: process.env.APPLE_TEAM_ID,
    icon: { light: "./assets/brand/icon.png", dark: "./assets/brand/icon-dark.png", tinted: "./assets/brand/icon-tinted.png" },
    infoPlist: {
      NSLocalNetworkUsageDescription: LOCAL,
      // The studio on your own computer answers over plain http on your Wi-Fi. Requests are signed (src/lib/connect.ts).
      NSAppTransportSecurity: { NSAllowsArbitraryLoads: true },
      ITSAppUsesNonExemptEncryption: false,
      // The clock and battery are always white here: behind them is the blue, or a dimmed screen above a sheet.
      UIViewControllerBasedStatusBarAppearance: false,
      UIStatusBarStyle: "UIStatusBarStyleLightContent",
    },
    privacyManifests: {
      NSPrivacyTracking: false,
      // A report ("Report" under a video) sends the reason and the title of the video, without a name: src/lib/report.ts. Everything else only leaves the phone for our own studio.
      NSPrivacyCollectedDataTypes: [
        ...["CustomerSupport", "OtherUserContent"].map((type) => ({ type, linked: false })),
        ...(STUDIO ? ["AudioData", "PhotosorVideos", "EmailAddress", "UserID", "PurchaseHistory"] : []).map((type) => ({ type, linked: true })),
      ].map(({ type, linked }) => ({
        NSPrivacyCollectedDataType: `NSPrivacyCollectedDataType${type}`,
        NSPrivacyCollectedDataTypeLinked: linked,
        NSPrivacyCollectedDataTypeTracking: false,
        NSPrivacyCollectedDataTypePurposes: ["NSPrivacyCollectedDataTypePurposeAppFunctionality"],
      })),
    },
  },
  android: {
    package: BUNDLE_ID,
    versionCode: Number(BUILD),
    adaptiveIcon: { backgroundColor: "#FFD93B", foregroundImage: "./assets/brand/android-foreground.png", monochromeImage: "./assets/brand/android-monochrome.png" },
    predictiveBackGestureEnabled: true,
    // Photos are picked in the phone's own picker and only ever added, so the app never needs to see all of them.
    blockedPermissions: ["SYSTEM_ALERT_WINDOW", "READ_MEDIA_AUDIO", "READ_MEDIA_IMAGES", "READ_MEDIA_VIDEO", "READ_MEDIA_VISUAL_USER_SELECTED"].map((p) => `android.permission.${p}`),
  },
  plugins: [
    "expo-router",
    "expo-font",
    ["expo-splash-screen", { backgroundColor: "#1530E0", image: "./assets/brand/splash.png", imageWidth: 180, dark: { backgroundColor: "#0F1E8C", image: "./assets/brand/splash.png" } }],
    "./plugins/opening-screen",
    "./plugins/phone-model",
    ["expo-audio", { microphonePermission: MIC, enableBackgroundRecording: true, enableBackgroundPlayback: false }],
    ["expo-camera", { cameraPermission: SCAN, recordAudioAndroid: false, microphonePermission: MIC }],
    ["expo-image-picker", { photosPermission: "Choose photos and videos to use in your video.", cameraPermission: SCAN, microphonePermission: MIC }],
    ["expo-media-library", { savePhotosPermission: "Yappy.mov saves finished videos to your photos.", photosPermission: false }],
    ["expo-notifications", { icon: "./assets/brand/notification.png", color: "#1530E0" }],
    ["expo-widgets", { enablePushNotifications: false, enableAndroid: true, widgets: [] }],
    "./plugins/notch",
    "expo-video",
    "expo-sharing",
    "expo-background-task",
    ["expo-secure-store", { faceIDPermission: false }],
    "expo-apple-authentication",
    ...(googleIos ? ([["@react-native-google-signin/google-signin", { iosUrlScheme: googleIos.split(".").reverse().join(".") }]] as [string, unknown][]) : []),
    ["expo-build-properties", { android: { usesCleartextTraffic: true }, ios: { deploymentTarget: "17.0" } }],
  ],
  experiments: { typedRoutes: true, reactCompiler: true },
  extra: process.env.EAS_PROJECT_ID ? { eas: { projectId: process.env.EAS_PROJECT_ID } } : {},
};

export default config;
