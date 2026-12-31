# Yappy.mov privacy

Last changed: 31 December 2026

You talk, Yappy.mov makes a video. This page says where your voice, your photos and your videos go on the way. There are
no ads in the app, nobody follows what you do in it, and we never sell anything about you.

## When your own computer makes the video

You need no account, and we keep nothing. Not your recording, not your words, not your video.

- **Your computer** gets the recording and the photos and videos you add. They are deleted from it 7 days after the video was made. The
  finished video stays there until you delete it in the app.
- **Claude, made by Anthropic**, gets the words you said, notes about how you sounded (louder, slower, happier), and still
  pictures of the scenes to check them. The recording itself is never sent to Claude. If you add your own photos, or stills of your
  own videos, Claude sees those too, to know where they fit and whether they are allowed. This happens under your own Claude account and its settings.
- **Your computer checks for nudity by itself,** in the photos and videos you add and in the finished video. Those pictures aren't sent anywhere for that. What isn't allowed is deleted from your computer right away.
- **If you choose another model** in the settings of Yappy on your computer, it gets exactly the same instead of Claude: **ChatGPT, made by OpenAI**, under your own ChatGPT
  account, or **DeepSeek, a company in China**, with a key of your own. That key stays in your Mac's Keychain. Where this page says Claude, it then means that model.
- **Between your phone and your computer** is a small server of ours, link.yappy.mov, which runs at Cloudflare. Away from your Wi-Fi, your
  recording and your video pass through it. It hands them on and doesn't keep them. It only remembers whether your computer is online, and for about
  two days how far each video is. That is locked, and only your phone can open it.
- **When that server can't be reached**, your computer opens another way through Cloudflare. So that your phone finds it, a locked note with its
  address is left on ntfy.sh. Only your phone can open that, too.
- **To show real things**, your computer looks up what you talk about on the web: the names of brands, people and places, and the
  page addresses that are in your note. It opens those pages, searches Google and DuckDuckGo, and gets facts and pictures from
  Wikipedia, Wikidata, Wikimedia Commons and Simple Icons. When a page is shown being used, words that fit your note are typed into it.
  These sites see those words and your computer's internet address, like with any website. They never get your recording.
- **Music and tools** are downloaded once from the places that publish them: GitHub, Hugging Face, the Python Package Index, Google and the Internet Archive. A piece of music
  that isn't on your computer yet is fetched from the Internet Archive when a video needs it. Your finished video is listened to on your computer only.
- **For real clips**, your computer sends a few search words to Wikimedia Commons, for example "rainy street", and fetches clips from
  there, from the Internet Archive and from ISO Republic. Those sites see its internet address, like with any website.
- **To tell you a video is ready**, your phone asks your computer and shows the message itself. It doesn't go through anybody else.

## Your cloned voice

With "Use my cloned voice" on, AI says your words again in your own voice, clean like in a studio. This needs a copy of your voice.

- **It is only made after you say yes.** It is made once, from a piece of your recording of up to 25 seconds, and it only speaks your own
  videos. Say no, or turn on "Keep my original voice", and your videos use your real recording. It is cleaned and cut on your computer.
- **With VoiceStudio on your computer**, the copy and that piece of recording stay on your computer. Nothing about your voice is sent anywhere.
- **With a voice model that you chose in Yappy on your computer**, the copy and that piece of recording stay on your computer too, and nothing about
  your voice is sent anywhere. The models are downloaded from Hugging Face, and audio.cpp, the program that runs them, from GitHub.
- **With Fish Audio**, if your computer has a key for it, that piece of your recording and the words of every video go to a company called
  Fish Audio, which makes the copy and speaks the words. The copy is kept private there, under the account the key belongs to. The app
  tells you before you say yes.
- **You can delete it any time** in Settings, Cloned voice. The copy and the piece of recording are deleted from your computer, and the copy
  from Fish Audio too. A voice you had already made in VoiceStudio yourself stays there.
- **Only record your own voice.** Don't make a copy of somebody else's.

Our own studio, the one you pay for, doesn't make copies of voices.

## Your B-roll folder

With Use my B-roll on, Claude may pick from your own pictures and videos in one folder on your computer.

- **It is off until you turn it on.** The app shows you which folder it is first. Another folder can only be chosen on the computer itself.
- **Your files stay on your computer.** They are only read, never changed, moved or deleted. A piece that is used becomes part of your video, and
  the copy made for that is deleted from your computer 7 days after the video was made.
- **Claude gets small still pictures** of everything in the folder, with the file names, to know what each one shows. It writes one line about each. Those lines are
  kept on your computer, so every file is only looked at once. This happens under your own Claude account and its settings.
- **Private things are left out** when Claude recognises them, such as identity papers, bank cards and private messages. It can miss one, so don't keep them in this folder.
- **Other people** in your pictures and videos should be fine with being in a video you share.

Our own studio, the one you pay for, has no such folder.

## When our studio makes the video

Our studio isn't open yet, so today none of this happens. Once it is open, you sign in with Apple or Google, because we need to know whose videos are whose.

- **We keep** the number Apple or Google gives us for you, your email address if you share it, and a list of what you bought and used.
- **We get** your recording and the photos and videos you add. We delete the recording and what you added as soon as the video is finished, or
  after 7 days if it didn't work. We delete the finished video from our computers after 7 days. The copy on your phone stays.
- **OpenRouter** passes the words of your recording and pictures from your video on to the company that runs the model that makes it, under our account and without
  your name. We only use companies that say they don't store it and don't train on it.
- **Apple or Google** take the payment. We never see your card. **RevenueCat** tells us what was bought, under a random number.
- The names, page addresses and search words from your note go to the same websites as above, from our server. The "ready" message goes
  through Expo and then Apple or Google.

## On your phone

Your recordings and videos stay in the app until you delete them there, or delete the app. The microphone is only on while you
record. The app only sees the photos you pick.

## Deleting

**Settings, Delete account** removes your account, your sign-in and every video on our computers right away. The list of what was bought stays
under a random number that belongs to nobody, because we have to be able to explain our books.

Deleting a video in the app also deletes it from the computer that made it. If that computer is off, it happens as soon as it is back.

## Reporting a video

When you press Report and choose a reason, our server at Cloudflare gets that reason, the title of the video, what kind of video it is, a random number for it and the version of the app, and sends it to us as an email.
Not the video, not your recording, and no name: we don't know who you are. We keep reports for a year.

## The companies named here

Each of them gets only what is written on this page, and only to do its part. What they do with it is written on their own privacy pages.

## Taking back your yes

- **Settings, Disconnect this computer:** nothing is sent there any more.
- **Settings, Delete cloned voice:** the copy of your voice is deleted.
- **Settings of your phone:** you can turn off the microphone, the camera and messages for Yappy.mov at any time.

## Children

Yappy.mov isn't made for children under 13.

## Questions

Write to ali@yappy.mov. We are Epoxlab, LLC, 131 Continental Dr, Suite 305, Newark, DE 19713, USA. If this page changes in a way that matters, the app tells you before
you make the next video.
