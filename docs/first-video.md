# The first video, and hearing that it is ready

While the app is set up, people connect their phone and read a short story of about 15 seconds out loud. The words they are reading light up. When they are done, the app says that the video will be sent
to their phone. Then it shows the finished video there, and sends a notification.

## Why the phone was silent
iOS stops an app a few seconds after it is left. Nobody then told it that the video was done: push messages need a server of ours that doesn't exist, and the background check (every 15
minutes at best) comes when iOS likes. The progress on the Lock Screen (expo-widgets) needs an app group this app doesn't have, and failed without a word.

## How it hears about it now (iPhone, no server of ours)
1. **The notch and the Lock Screen:** our own Live Activity (`modules/keep-going` starts and updates it, `plugins/notch/Notch.swift` draws it). The bar and the time run by themselves while the app sleeps, from the
   studio's `secondsLeft`. The end ("ready" or "needs another try") is seen for 5 seconds and then goes by itself, in the menu bar of the Mac too, which shows the same display; the phone's own notch is free at
   once (31 December 2026: a quarter of an hour looked stuck). Until build 15 it was iOS's own bar for a `BGContinuedProcessingTask`: iOS ends such a task early and then writes "Task failed", whatever the app says, so that is never used again.
2. **Always, as a net under that:** a background download of `GET /v1/videos/:id/wait`. The Mac answers only when the video is done, failed or stopped. iOS keeps that download alive while the app sleeps and
   wakes the app when it ends. So it also works on older iPhones, and when iOS has ended the task of 1.
3. The background check every now and then stays, for when both are gone.
- Somebody who swipes the app away has ended all of it: iOS allows nothing then. The video is there the next time the app is opened.

## The Mac's side (studio/)
| Call | What it does |
|---|---|
| `GET /v1/hello` | `{ok: true, firstVideo: boolean}`. `firstVideo`: the Mac's setup is at the page "Your first video", so the phone opens the story. |
| `POST /v1/goodbye` | The phone was disconnected. The Mac takes it off its list, and its light goes red when it was the last one. |
| `GET /v1/videos/:id/wait` | `text/event-stream`, so that the tunnel passes everything on at once. A line `: wait` every 15 seconds, and at the end `data: {"state":"done"}` (or `failed`, `cancelled`, or `making` after 25 minutes), then it closes. |

## One shot: the order of the first minutes
Whoever downloads an app decides in the first minutes whether it stays. So people talk first and see their own video, before they have to learn anything. Their own pictures are welcome and never needed.

**Phone:** 1. the story, at once, on the very first screen: read it out loud, the words light up as they are said. 2. "Add your own photos" (up to 3), clearly optional, one tap past it. 3. "Your Mac turns this into
a video": the one scan. Whoever is connected already doesn't see this. 4. The waiting, with the question whether we may tell them when it is ready. 5. The film, full screen, with sound.
**Mac:** 1. one click: Download. 2. The code, as soon as the two parts the first film needs are here (`hear` and `draw`); the rest goes on loading. 3. "Your first video", how far it is, and that it is on the
phone. 4. Only now Claude, the rest of the tools, a cloned voice, a B-roll folder.
Nobody sees any of this a second time, unless the Mac's "Show Setup Again" asks for it.

**Changed on 29 December 2026:** the Mac comes first, because without one there is nobody to make the video. So the phone begins with "Connect your Mac". The story comes as soon as
the Mac's setup asks for it (`firstVideo`), and after the first film the phone says "Finish the setup on your Mac" until the rest is there. See "Nothing is recorded before the Mac is ready" in protocol.md.

## The story
43 words, about 16 seconds, and every word of it true:

> Right now, I'm just talking to my phone. No camera. No editing. But watch what happens to my words. They turn into pictures. They find their own music. They even write themselves on the screen. And all I did was talk.

## The first film is prepared (studio/kit/first/)
Everybody reads the same story, so its film is designed once, as good as our best explainer, and the Mac only fits it to the voice: everything on the stage hangs on the word that is said, never on a second.
So it takes about a minute instead of ten, costs nothing, and needs no Claude: it works before anybody has signed in to anything.
- `POST /v1/videos` with `first: true` asks for it (`styleChoice: "explainer"`, `aiVoice: false`, no B-roll, up to three own photos or clips, which appear at "They turn into pictures").
- Somebody who says something else than the story: when an AI is ready, the video is made like any other explainer. When none is, it ends with the plain sentence `first_words`: "Read the story once more, just as it is on
  the screen."

## The phone's side (app/)
- `modules/keep-going/`: our own small native part. JS: `show(id, title, message, percent, left, start): boolean`, `end(id, how, message)`, `keepOnly(ids)`. No app group is needed.
- `modules/read-along/`: records the story and says what it hears, with Apple's speech recognition on the phone itself (`requiresOnDeviceRecognition`): nothing goes to Apple.
- `src/lib/follow.ts`: finds the place in the story from what was heard. Plain code with tests.
- `src/lib/first.ts`: whether the story should be shown.
- `src/components/First.tsx`: the screen.
