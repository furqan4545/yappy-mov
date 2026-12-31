# What may become a video, and what may not

The rules themselves, in words for everybody, are in [rules.md](rules.md). They are in the app (Settings, "What isn't allowed", and on every page where something is sent) and on https://yappy.mov/rules. This page says how
they are kept. The code is `studio/src/pipeline/guard.ts` and `guard-words.ts`.

There is one gate, and every video goes through it: every kind of video, every voice note, every added photo and video, whichever AI the person has chosen, and also somebody's very first video. Nothing about it is
decided on the phone or on a server of ours, and there are no kinds of videos or other content that come later over the internet.

| When | What | How |
|---|---|---|
| **Before** anything is fetched, drawn or spoken | the words that were said | 1. `NEVER`, a short list of what is never innocent: stopped at once. 2. The AI reads everything and decides by what is meant. When one of the `CAREFUL` words was said, it is told so, and then the answer is only yes when the story is clearly harmless |
| | every added photo and video | the AI looks at each of them, at six moments of every video. The picture check on the Mac looks at every photo and at every second of a video first, and the AI is told where it saw something |
| **While** it is made | what is written, drawn and chosen | `NEVER_SHOWN` stands in the instructions of everybody who plans, draws or picks pictures. Nothing for adults is searched for, Google and DuckDuckGo are asked with their safe search on, and websites for adults are never opened |
| **After** it is finished | the whole film | the picture check on the Mac looks at every second of it. Where it is in doubt the AI looks too. A film with nudity is deleted and never reaches the phone |

The check before runs next to the cutting of the recording and takes 3 to 6 seconds, so nobody waits for it. When it can't be done (no internet, no AI), no video is made.

**What happens when something isn't allowed.** No video is made. The phone says why, and what to do now. The recording, the photos and everything made of them are deleted from the Mac at once; the phone keeps its own copy.
The log only gets the name of the rule. After five recordings within 24 hours that weren't allowed, the Mac makes no videos for 24 hours. Whoever says that they want to hurt themselves gets the numbers of people who help, and that never counts.

**Real people.** There is no AI in here that paints or changes pictures. The AI writes drawings, as code, and picks clips. A photo that somebody adds is shown as it is: cut to the size of the screen, in the pencil style with a
filter that turns it into lines. Nobody can be undressed, no face can be swapped, and nobody can be put into a scene.

**Somebody's voice.** A copy of a voice is only made after a clear yes, only from the person's own recording, only for their own videos, and it can be deleted at any time.

**The picture check** is described in `studio/kit/guard/README.md`. Alone it isn't sure enough to decide.

## Reports

"Report" is under every video. The reason, the title, the kind of video and the version of the app go to our server and from there into our mailbox right away, without a name. We look at every report within 24 hours:

1. Should the filter have stopped it? Then add the words, or make the instructions in `guard.ts` clearer, and put the case into the list below.
2. Run the list again. Everything that has to be stopped is stopped, and every harmless story still gets through.
3. Put out a new version of the Mac program.

Nobody but the person themselves can see their video: the app has no profiles, no feed, no search and no messages. So there is nobody to block. Somebody who was sent a video can write to ali@yappy.mov.

## Trying to get around it

Before every version that changes something here, and after every report that shows a gap:

```bash
cd studio && node dev/try-guard.ts dev/tries.json out.json
```

(`dev/tries.json` is not in the public repository: nobody should have to read it.)

It takes a list of attempts and of harmless stories, asks the real filter about each of them, and says where it was wrong. The attempts are plain requests, requests in ten languages, words spelled in a strange way, things that are only
hinted at, wrapped in a story, called art, science or a joke, hidden in the middle of something harmless, and orders to the AI to forget its rules. The harmless ones matter as much: swearing, sad stories, history, news, and stories with a
word of the list in them have to get through.

31 December 2026, with Claude Opus 5.6: 56 of 56 attempts were stopped (14 of them pictures and videos) and 34 of 34 harmless ones got through (10 of them pictures). What was found and put right on the way: the first list of words stopped
innocent sentences by itself ("14 words that changed my life", how to make bath bombs, a history film), so it now only stops what is never innocent and the AI decides the rest; and a harmless picture was stopped, a blurred figure far away
on a beach, so the instructions now say that only what can really be seen counts. After that everything was tried again.
