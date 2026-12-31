# How the phone and the studio talk

The studio (`studio/`) is one program with two jobs:

- **Your own computer** (`yapperboard`): one owner, no accounts. Uses the Claude Code that is signed in there.
- **Our cloud studio** (`yapperboard cloud`): many people, accounts and credits. Uses the Claude API with our own key.

The app (`app/`) speaks the same HTTP to both. Shapes are in `studio/src/types.ts` and `app/src/lib/protocol.ts`.
Change both sides and this file together.

## Finding your own computer

1. The computer shows a QR code: `yapperboard://pair?d=<base64url JSON {v:1, name, token, urls[]}>`.
2. The app asks every address at once: `GET /health?c=<nonce>`. The first answer with
   `app: "yapperboard-studio"` and `proof = HMAC-SHA256(token, "yapperboard-health:" + nonce)` wins.
3. One of those addresses is always the same and works from everywhere: the computer's line, see below. The app works it out from the token, so it isn't in the code.
4. Only when the line has been down for two minutes the computer opens a free Cloudflare tunnel as well and leaves its address, encrypted, on
   `https://ntfy.sh/yb<first 40 hex of HMAC(token, "yapperboard-topic")>`. The key is `HMAC(token, "yapperboard-address")`,
   AES-256-GCM, `iv(12) | ciphertext | tag(16)` in base64. The app only believes `https://*.trycloudflare.com`.

## The line between phone and computer

`cloudflare/link` is a small server of ours at `https://link.yappy.mov` (since 30 December 2026: on that day the free tunnel had been dead for a night and a day, and a phone away from home stood still at 11 %).
Phone and computer both keep a WebSocket open to it. Goes live with `cd cloudflare/link && ../node_modules/.bin/wrangler deploy`. No secrets.

- `key = hex(HMAC(token, "yapperboard-link"))`, line = first 40 hex of `SHA-256(key)`. Both sockets send `X-Yappy-Link: <key>`; the server only keeps the name of the line.
- `wss://link.yappy.mov/r/<line>/mac`: the computer (`studio/src/link.ts`). `ping` every 20 seconds, quiet for 50 means gone.
- `wss://link.yappy.mov/r/<line>/live`: the phone, while the app is in front (`app/src/lib/link.ts`). It hears `{t:"mac", here, since}` and `{t:"video", id, rev, box}`, at once and whenever something changes.
  `box` is the video as the phone gets to see it, encrypted like the address above. The last step of each video is kept for two days, so a phone also hears it when the computer is off.
- `https://link.yappy.mov/r/<line>/health` and `/v1/…`: put to the computer through its socket, signed as always (the path without `/r/<line>`). Pieces of 128 KB, at most 16 on their way.
  Up to 100 MB in one piece. Is the computer not there: `503 mac_offline`, except for `/v1/videos/:id/wait`, which is held until it is back.

## Who may ask

- Own computer: the token is never sent. Every request carries
  `Authorization: Yap t=<unix seconds>,n=<nonce>,b=<sum>,s=HMAC-SHA256(token, "yapperboard-request:" + METHOD + "\n" + path?query + "\n" + t + "\n" + n + "\n" + sum)`.
  `sum` is the SHA-256 of what is sent, in hex, or `-` when nothing is. Only the person's own long videos may come with `-` too.
  Content that doesn't fit its sum gets `409 changed`.
  Good for 10 minutes. `POST` and `DELETE` work once per nonce. Twenty wrong tries in a minute gives `429`.
- With it goes `X-Yappy-Phone: <number the phone made up once>;<model, URL-encoded>` (`iPhone18%2C2`, `Google%20Pixel%209`), only to the own computer, which shows the phones that are
  connected. An app that doesn't send it is let in all the same. It isn't signed: it is a name to show, nothing more.
- `GET /v1/hello` answers `{ok: true, firstVideo: boolean, ready: boolean | null, steps: [{id, done, text}]}`. The phone asks it when it is opened, and every few seconds while its first screen is
  looked at, so that the computer knows it is there. `firstVideo`: the setup on the computer waits for somebody's first video (docs/first-video.md). An older program only says `ok`.
  `ready` and `steps`: see "Nothing is recorded before the Mac is ready".
- `POST /v1/goodbye`: this phone was disconnected. The computer takes it off its list.
- Cloud: `Authorization: Bearer <session>` from one of the sign-in calls.

## Nothing is recorded before the Mac is ready

Two ways, and they are never mixed: **paid** is the web app (yappy.mov/make), where people record in the browser and buy credits; they never use the phone app. **Free** is the phone
app with the person's own Mac. The phone app sells nothing.

- The Mac decides it in one place, `studio/src/ready.ts`: `tools` (everything that is downloaded once) and `ai` (the chosen model has an account or a key it may use, and hasn't failed a test for a reason that
  stays). The cloned voice and the B-roll folder are optional and not in it. `text` is one plain sentence for the phone. `ready` is `null` for the first 20 seconds after a start, and for 15 seconds after something
  that was fine has gone missing.
- The phone (`app/src/lib/gate.ts`) keeps the last answer. Not connected, not ready, or a new code on the Mac: its first screen says so and there is nothing to record with (`components/Closed.tsx`). It opens
  by itself. A Mac that was ready and is asleep doesn't close it: the recording waits on the phone, as always.
- The story of somebody's first video is a part of the setup and needs no AI, so it is let through before that.
- The Mac refuses too: `POST /v1/videos` and `/retry` answer `409 not_ready` with the sentence. The phone keeps the recording and tries again by itself.

## Making a video

| Call | What it does |
|---|---|
| `POST /v1/videos` `{id, styleChoice, aiVoice?, broll?, most?, first?, seconds, files:[{name, kind, bytes}]}` | Announces a video. The phone makes the id, so sending it again is safe. `most` (10 to 120) is how many seconds the finished video may last: only the best part of the recording stays. Without it the video is as long as what was said needs. `aiVoice: false` is "Keep my original voice": the recording itself, freed from the room, with silences, stumbles and repeats cut out. `broll: true` lets Claude pick from the person's own folder. `first: true` (own computer only) is somebody's first video, our short story read aloud (docs/first-video.md). |
| `PUT /v1/videos/:id/files/:name` (raw body) | Sends `voice.m4a`, `own-1.jpg`, `own-2.mov`… What has arrived stays: sending it again changes nothing. |
| `POST /v1/videos/:id/start` | Puts it in line. Cloud: takes one credit, `402 no_credits` when there is none. |
| `GET /v1/videos/:id?since=<rev>&wait=25` | Answers when something changed after `rev`, or after `wait` seconds. |
| `GET /v1/videos/:id/wait` | Answers only when the video is over, for a phone whose app sleeps. `text/event-stream`: a line `: wait` every 15 seconds, and at the end `data: {"state":"done"}` (or `failed`, `cancelled`, or `making` after 25 minutes: then the phone asks again). `404` from an older program: then the phone doesn't ask again for an hour. |
| `GET /v1/videos/:id/result`, `/poster`, `/stills/:scene` | The finished video (ranges work), its picture, a scene as soon as it is drawn. |
| `POST /v1/videos/:id/cancel`, `/retry` | Stops it, or tries again. Cloud: a stopped or failed video gives its credit back. |
| `GET /v1/videos`, `DELETE /v1/videos/:id` | The list, and removing one with everything that belongs to it. |

## Hearing about it when the app isn't open

The iPhone has two ways, and tells the person once, whichever is first (`app/src/lib/notify.ts`, `told.json`):

1. From iOS 26 on the app stays awake while a video is being made (`app/modules/keep-going`) and follows it as always, with `?since=&wait=`.
2. Under that, iOS itself holds one `GET /v1/videos/:id/wait` for each video and wakes the app when it is answered. When it had to end the app meanwhile, the notification is
   sent without the app's JavaScript. The call is signed when it is made. Tried again by iOS after more than 10 minutes it gets `401`, and the app signs a new one.

## The B-roll folder

One folder on the person's own computer with their pictures and clips. Not at our studio: `404` there. What is in it is looked at once per
file, when a video with `broll: true` is planned. The finished video says in `brollUsed` how many of them are in it (left out when there was
nothing to choose from), or in `brollProblem` why the folder couldn't be used: `missing` or `blocked`.

| Call | What it does |
| --- | --- |
| `GET /v1/broll` | `{broll: {place, files, state, choosing}}`. `place` is where it is, in words (`Movies › Yappy B-roll`), never a path. Always answers within two seconds, with what was seen last if the disk is slow. |
| `POST /v1/broll` `{do: "make"}` | Makes the folder if it isn't there yet. Answers like `GET`. |
| `POST /v1/broll` `{do: "choose"}` | Asks the Mac app to open its folder chooser. Answers like `GET`, at once; `choosing` is true until the chooser is closed. `409 no_chooser` when the program runs without the app. |

`state` is `new` (not made yet), `empty`, `ready`, `missing` (moved, or its disk isn't connected) or `blocked` (macOS doesn't let the program
look). Which folder it is can only be said at the computer: the window sends it to the local page as `POST /do?what=broll-choose&path=…`.

## The studio voice

The first note is used to make a copy of the person's voice, once they have said yes. From then on every note is written down,
cleaned up and spoken again in that voice. The copy is made by VoiceStudio on the computer itself (`engine: "voicestudio"`), or
kept privately at Fish Audio when there is a key for it on the computer (`engine: "fish"`).
When somebody has chosen a voice model in the Mac app (docs/voice-models.md), that one makes it, and nothing leaves the computer (`engine: "local"`).

| Call | What it does |
|---|---|
| `GET /v1/voice` | `{voice: {state, name, engine, reason, made, ask?}}`. `name`, `engine`, `reason` and `made` can be `null`. |
| `POST /v1/voice` `{agreed: true}` | Remembers the yes, with the time and the sentence it was given for. Answers like `GET`. Anything but `true`: `400 not_agreed`. |
| `DELETE /v1/voice` | Forgets the yes, the voice and its sample, here and at the engine. Answers like `GET`. |

`state` is `off` (nobody has said yes yet; `ask` is the sentence to agree to), `none` (the next note makes the voice), `making`,
`ready`, or `unavailable` (`reason` says why in plain words; videos keep the recorded voice). A yes to a copy that stays on the
computer doesn't count for Fish Audio: then it is `off` again and asks anew.

Errors are `{error: "<code>", message: "<plain words for the person>"}`.

A video that isn't allowed (docs/safety.md) ends as `failed` with `error: {message, canRetry: false, rule, file?}`. `rule` is `sexual`, `minors`, `hate`, `bullying`, `violence`, `harm`, `danger` or `fake`, `file` the photo or video of the
person's own that it is about. The recording and the files are gone from the computer then (`received: false`), so the phone sends them again for another try. With `canRetry: true` it was found in the finished film, and another try makes another
film. After five of them within 24 hours a new video gets `403 paused` for 24 hours.

## Cloud only

| Call | What it does |
|---|---|
| `POST /v1/auth/apple` `{identityToken, authorizationCode, rawNonce}` | Signs in. Answers `{token, userId, …balance}`. |
| `POST /v1/auth/google` `{idToken}` | The same with Google. |
| `POST /v1/auth/test` `{name}` | Only when started with `YAPPERBOARD_TEST_ACCOUNTS=1`. Never in production. |
| `GET /v1/me` | `{userId, …balance}`. Asks RevenueCat by itself when a month should have been renewed and nobody said so. |
| `POST /v1/credits/sync` | Asks RevenueCat what this user bought and adds what is missing. Answers the balance. |
| `DELETE /v1/me` | Deletes the account, its videos and its RevenueCat customer. |
| `POST /v1/videos/:id/files/:name/address` | For files over 95 MB: `{address: {url, headers}}` to PUT it to, or `null` when it is there already. |
| `POST /webhooks/revenuecat` | Purchases, renewals, cancellations and refunds, from RevenueCat. |

More error codes: `400 bad_name`, `401 not_allowed` (webhook), `429 wait`, `502 store_down` (RevenueCat didn't answer),
`503 store_off`, `sign_in_off` (not set up), `sign_in_down` (Apple or Google didn't answer).

The balance is `{credits, bought, owed, monthly}`. `credits`: every video that can be made right now. `bought`: those of them that never expire. `owed`: videos
that were made with money the store gave back; the next ones pay for them first. `monthly`: `null`, or the plan as `{left, of, ends, state}`, where `ends` is the end of this month
in milliseconds and `state` is `on` (renews by itself), `off` (cancelled, ends then) or `trouble` (the last payment failed).

A recording may be up to 138 seconds here (a film of 2 minutes). A longer one gets `400 bad_length` when it is announced, before anything is sent or paid.

Products: `videos_40` (40 videos, $30.99, consumable) and `monthly_20` (20 videos every month, $12.99, renews by itself), in the offering `credits`. What each piece of news from
RevenueCat does: `studio/src/cloud/revenuecat.ts`.
