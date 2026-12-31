<p align="center"><img src="docs/pictures/yappy.gif" width="520" alt="Yappy, a blue fluffy toy, waves. A video plays on its phone."></p>

<h1 align="center">Yappy.mov</h1>

<p align="center"><b>You talk. Yappy makes a video.</b></p>

<p align="center"><a href="https://yappy.mov/mac">Get it for your Mac</a> · <a href="https://yappy.mov/iphone">iPhone app</a> · <a href="https://yappy.mov">yappy.mov</a></p>

## What is it?

Yappy is a blue fluffy friend who loves to listen.

Press the big face on your phone and talk. Tell a story. Say what you had for lunch.
Yappy listens, makes pictures, plays music, and gives you a video back.

## How does it work?

![You talk. Your Mac makes the video. You watch it.](docs/pictures/how.gif)

1. **You talk.** Your phone sends your voice to your Mac.
2. **Your Mac listens.** It writes down every word.
3. **Your Mac thinks.** An AI picks the best words and plans the pictures.
4. **Your Mac draws.** It makes the pictures and puts your words on them.
5. **Your Mac plays music.** It picks a song and little sounds that fit.
6. **You watch.** The video goes back to your phone. Done!

## Pick a look

![Five looks: Explainer, Real clips, Cartoon, Pencil and 3D](docs/pictures/styles.gif)

## See the apps

<p>
<img src="docs/pictures/phone-1.png" width="19%" alt="Say what you feel: the big blue face to press">
<img src="docs/pictures/phone-2.png" width="19%" alt="Get a finished video back: a cartoon, ready to save and share">
<img src="docs/pictures/phone-3.png" width="19%" alt="Choose how it looks: six kinds of video">
<img src="docs/pictures/phone-4.png" width="19%" alt="One story, many styles: all your videos">
<img src="docs/pictures/phone-5.png" width="19%" alt="Your own Mac makes the video: connect your Mac">
</p>
<p>
<img src="docs/pictures/mac-connect.png" width="49%" alt="Yappy on the Mac shows a square code for your phone">
<img src="docs/pictures/mac-ready.png" width="49%" alt="Yappy on the Mac is ready, and the iPhone is connected">
</p>

## Get it

**Mac:** [download Yappy](https://github.com/furqan4545/yappy-mov/releases/latest/download/Yappy.dmg), open it, and drag Yappy into Applications.

**iPhone:** please wait a little. Apple looks at every new app first. That takes about 48 hours. Then you find it at [yappy.mov/iphone](https://yappy.mov/iphone).

Yappy is free. You need two things:

- a Mac with an Apple chip (M1 or newer) and macOS 13 or newer
- your own paid Claude plan. ChatGPT Plus or a DeepSeek key works too

## Build your own

Yappy is like a box of bricks. All the bricks are here, so you can build it yourself.

First get [Xcode](https://apps.apple.com/app/xcode/id497799835) and [Homebrew](https://brew.sh). Both are free. Open Xcode once.

**1. Get the bricks**

```bash
brew install node cmake pkgconf cocoapods
git clone https://github.com/furqan4545/yappy-mov.git
cd yappy-mov
```

**2. Build the Mac app**

```bash
(cd studio && npm install)
mac/build.sh
open mac/.build/Yappy.app
```

**3. Build the phone app**

Plug in your iPhone. Put your own name and your Apple team number into the third line.

```bash
source env.sh
cd app && npm install
export YAPPERBOARD_BUNDLE_ID=com.yourname.yappy APPLE_TEAM_ID=ABCDE12345
npx expo prebuild --clean --platform ios
npx expo run:ios --device --configuration Release
```

Now open Yappy on your Mac, point your phone at the square code, and talk!

Stuck? Look at [the longer guide](docs/building.md).

## What is in the box?

| Folder | What it does |
|---|---|
| `app` | The part on your phone. It records you and shows the video. |
| `studio` | The brain. It turns your voice into a video. |
| `mac` | The window on your Mac. |
| `cloudflare/link` | The string between phone and Mac, like two cans on a string. |
| `docs` | Longer words, for grown-ups. |

## Where does my voice go?

To your own Mac. Away from home it travels over our string, which hands it on and doesn't keep it.
The AI reads your words and looks at pictures from the video. It never gets the recording. [More about privacy](https://yappy.mov/privacy)

## May I use the code?

Yes! Take it, change it, share it. That is the [MIT licence](LICENSE).
Only Yappy the toy, the name and our videos stay ours: [who made what](ASSETS.md).

Something broken? [Tell us](https://github.com/furqan4545/yappy-mov/issues).
