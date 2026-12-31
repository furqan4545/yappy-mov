# Building Yappy.mov

The short way is in the [README](../README.md). This page has the rest.

Keep the project in a plain folder such as `~/Projects`. A curly apostrophe in the path (macOS puts one in "Sam’s MacBook Pro") breaks the iPhone build.

You need a Mac with an Apple chip, [Xcode](https://apps.apple.com/app/xcode/id497799835), [Homebrew](https://brew.sh) and these programs. Node must be 25 or newer.

```bash
brew install node cmake pkgconf cocoapods
```

## The Mac app

```bash
(cd studio && npm install)
mac/build.sh
```

makes `mac/.build/Yappy.app`, signed only for this Mac. The first time it also builds Node, FFmpeg and Whisper for macOS 13 and newer (`mac/parts.sh`, about 50 MB of downloads, kept in `mac/.parts`).

- `mac/preview.sh folder` makes pictures of every step of the window, without showing it.
- The window (`mac/Sources`) only starts `studio/src/cli.ts app` and shows what `/status` says. What the buttons do is in `studio/src/setup.ts`.
- `YAPPERBOARD_HOME`, `YAPPERBOARD_PORT` and `YAPPERBOARD_QUIET=1` start a second copy for trying things out, without a window.
- `VERSION=1.0.0 BUILD_NUMBER=1 mac/release.sh` signs it with a Developer ID through Xcode, has Apple check it, and packs `mac/.build/Yappy.dmg`. Put your own team number and bundle id into it first. It publishes nothing.

**Without the window**, in the Terminal: `./studio/install.sh`, then `yapperboard`.

## The phone app

Settings come from the environment. You need a bundle id that nobody else has, and the number of your Apple team (developer.apple.com, Membership details).

```bash
source env.sh
cd app && npm install
export YAPPERBOARD_BUNDLE_ID=com.yourname.yappy APPLE_TEAM_ID=ABCDE12345
npx expo prebuild --clean --platform ios
npx expo run:ios --device --configuration Release
```

- **Apple's paid developer account** is needed, because the app asks for push messages and Sign in with Apple. With a free Apple ID, take `usesAppleSignIn`, `expo-apple-authentication` and the
  `aps-environment` entitlement out. Yappy with your own Mac needs none of them.
- **Android:** `npx expo run:android`.
- `react-native-purchases` stays on **11.1.1**. Version 12 needs Swift packages, which Expo 58 doesn't support yet, and the iPhone build fails. If CocoaPods can't find `PurchasesHybridCommon`, run
  `pod install --repo-update` in `ios/`.
- `ios/` and `android/` are made by Expo. Change `app.config.ts`, never those folders.
- `EXPO_PUBLIC_MAC_PAGE` is the page where people get the Mac app. Empty: ours.

## The string between them

Phone and Mac find each other at `https://link.yappy.mov`, also away from home. Your own build uses it too, and you may leave it like that. If you want your own, put your address into
`cloudflare/link/wrangler.jsonc`, then:

```bash
cd cloudflare/link && npm install && npx wrangler deploy
```

Tell both sides: `YAPPERBOARD_LINK` for the studio on the Mac, and `LINK` in `app/src/lib/connect.ts` for the phone.

## Trying things out

The real server with a stand-in that plays through every step in 40 seconds, so nobody has to wait for a real video. Add `fail` at the end to see what happens when something goes wrong.

```bash
cd studio && node dev/pretend.ts some-finished-video.mp4 40
```

A video without the phone:

```bash
cd studio && node dev/try.ts voice.m4a out-folder sketch
```

Tests:

```bash
(cd studio && npm test && npm run typecheck)
(cd app && npm test && npm run typecheck)
```

## The old name

The app was called Yapperboard while it was built. These still say so, because changing them would cut the phone off from the Mac and lose saved videos, voices and permissions: the bundle ids, `yapperboard://`,
`~/.yapperboard`, the `yapperboard` command, `YAPPERBOARD_…` settings, and the words that sign what phone and Mac send each other. People never see them.

`studio/src/cloud` is a studio for many people with accounts. It isn't running anywhere. A few comments point to papers about it, and about ordering a video on yappy.mov, that are not in this repository.
