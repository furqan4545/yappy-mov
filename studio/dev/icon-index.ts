// Makes the list of all 3D icons and fetches the ones that ship with the studio:
//   node dev/icon-index.ts
// Writes kit/stage/icons.json and kit/stage/icons/. Run it again after a change here, or when Microsoft adds new ones.
// The drawings are Microsoft's Fluent emoji (MIT). Only their small word files and our icons are downloaded, in three goes.
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { KIT_DIR } from '../src/config.ts'
import { run } from '../src/exec.ts'

const REPO = 'https://github.com/microsoft/fluentui-emoji'

/** Always there, also without the internet. */
const SHIP = `
man woman man-beard woman-blonde-hair woman-curly-hair older-person boy girl baby woman-with-veil man-in-tuxedo
woman-cook man-construction-worker woman-health-worker man-mechanic woman-office-worker man-technologist woman-teacher
person-raising-hand busts-in-silhouette thumbs-up thumbs-down waving-hand handshake clapping-hands backhand-index-pointing-right flexed-biceps
thinking-face star-struck sleeping-face face-with-raised-eyebrow smiling-face-with-smiling-eyes face-with-tears-of-joy
loudly-crying-face exploding-head pouting-face worried-face red-heart broken-heart eyes
laptop mobile-phone envelope memo calendar briefcase office-building light-bulb magnifying-glass-tilted-left megaphone link locked key gear
hammer-and-wrench paintbrush scissors broom books graduation-cap bar-chart chart-increasing chart-decreasing bullseye puzzle-piece
speech-balloon globe-with-meridians robot magnet bell stopwatch hourglass-not-done check-mark-button cross-mark warning
red-question-mark star sparkles fire high-voltage rocket trophy 1st-place-medal crown
money-bag coin dollar-banknote credit-card money-with-wings receipt label shopping-bags shopping-cart bank
pizza hamburger cookie birthday-cake hot-beverage red-apple fork-and-knife-with-plate
airplane automobile delivery-truck luggage globe-showing-europe-africa round-pushpin
house couch-and-lamp bed door potted-plant convenience-store package wrapped-gift wedding ring
hospital pill stethoscope brain
camera camera-with-flash film-frames clapper-board studio-microphone musical-notes party-popper
sun cloud-with-rain snowflake dog-face seedling
`.trim().split(/\s+/)

/** Their pictures have a pale box around the button. */
const spoiled = (name: string): boolean => /^japanese-.*-button$/.test(name)

/**
 * What people call these things. Microsoft's own words are few: the delivery truck only knows "delivery" and "truck".
 * With = it is the everyday name, worth as much as the real one: the car is called "automobile" there.
 * A word for a person or a job also counts for the man and the woman of it.
 */
const ALSO: Record<string, string> = {
  // People
  person: 'human someone user customer client visitor adult', man: 'guy he husband father dad owner customer', woman: 'lady she wife mother mom owner customer',
  boy: 'son kid child children', girl: 'daughter kid child children', baby: 'newborn infant birth', child: 'kid children', 'older-person': 'grandparent elderly senior retired pension', 'old-man': 'grandfather grandpa senior retired', 'old-woman': 'grandmother grandma senior retired',
  'busts-in-silhouette': '=people =customers family users audience team group community followers', 'bust-in-silhouette': 'user account profile anonymous stranger', 'speaking-head': 'talk say voice shout announce',
  'people-hugging': 'family hug comfort friends goodbye', 'person-raising-hand': 'question volunteer me ask attention', 'person-facepalming': 'mistake embarrassed fail oops', 'person-shrugging': 'unsure dunno whatever unknown',
  'woman-with-veil': '=bride wedding marriage marry', 'man-in-tuxedo': '=groom wedding marriage formal', 'person-in-tuxedo': 'groom waiter formal', 'pregnant-woman': 'expecting mother',
  cook: '=chef =baker kitchen restaurant bakery catering', 'construction-worker': '=builder contractor site helmet renovation handyman', 'health-worker': '=doctor =nurse medic hospital clinic dentist', mechanic: 'plumber repair garage technician handyman electrician',
  'office-worker': 'business manager boss employee lawyer accountant suit', technologist: '=programmer =developer coder engineer computer coding software freelancer', teacher: 'school lesson class professor coach tutor', student: 'graduate university college',
  farmer: 'farm field gardener agriculture', artist: 'painter painting designer', singer: 'music star concert karaoke', scientist: 'lab research chemistry', judge: 'court law justice lawyer', detective: 'spy search investigate mystery',
  'police-officer': 'cop law', firefighter: 'rescue fire', pilot: 'airplane flight captain', astronaut: 'space', 'factory-worker': 'welder industry production', guard: 'security', superhero: 'hero power strong', ninja: 'secret stealth',
  'person-running': 'hurry jogging late sport', 'person-walking': 'steps stroll leave', 'person-lifting-weights': '=gym fitness workout training barbell', 'person-in-lotus-position': 'yoga meditation calm relax', 'person-biking': 'bike cyclist bicycle',
  'person-swimming': 'pool', 'person-getting-haircut': 'hairdresser barber salon', 'person-getting-massage': 'spa salon wellness', 'person-in-bed': 'sleep hotel night tired', 'santa-claus': 'christmas xmas', prince: 'royal', princess: 'royal',
  // Hands and body
  'thumbs-up': 'like good approve great agree', 'thumbs-down': 'dislike bad reject disagree', 'waving-hand': '=hello hi goodbye bye welcome', handshake: '=deal agreement partner contract meeting trust sale', 'clapping-hands': 'applause bravo congratulations',
  'backhand-index-pointing-right': 'point next here look finger', 'backhand-index-pointing-left': 'point back finger', 'backhand-index-pointing-up': 'point above finger tap click', 'backhand-index-pointing-down': 'point below here finger', 'index-pointing-up': 'tap click touch one important',
  'flexed-biceps': '=strong =muscle strength power gym fitness', 'folded-hands': '=please =thanks thank pray hope', 'raising-hands': 'hooray celebrate success', 'ok-hand': 'perfect okay fine', 'crossed-fingers': 'luck hope', 'writing-hand': 'sign write signature',
  'raised-hand': 'stop halt', 'raised-fist': 'power fight protest', 'victory-hand': 'peace two win', 'heart-hands': 'love thanks', 'pinching-hand': 'small little tiny', 'open-hands': 'hug offer', 'nail-polish': 'manicure beauty salon nails', selfie: 'phone photo influencer',
  eyes: '=look see watch attention notice curious', eye: 'look see view vision', ear: 'listen hear', brain: '=mind smart think memory intelligence psychology ai', tooth: 'dentist teeth dental', 'anatomical-heart': 'cardiology pulse organ', bone: 'skeleton dog', footprints: 'steps walk trail path follow', mouth: 'lips speak',
  // Feelings
  'grinning-face': 'happy glad', 'smiling-face-with-smiling-eyes': '=happy =smile glad content pleased satisfied', 'beaming-face-with-smiling-eyes': 'happy proud', 'smiling-face-with-heart-eyes': 'love adore crush want', 'face-with-tears-of-joy': '=funny =laugh lol joke', 'rolling-on-the-floor-laughing': 'laugh funny joke',
  'thinking-face': 'wonder consider question unsure decide idea', 'face-with-raised-eyebrow': 'doubt sceptical skeptical suspicious really', 'star-struck': 'amazed excited wow impressed', 'exploding-head': '=shocked mindblown wow amazed', 'partying-face': 'celebrate birthday happy', 'sleeping-face': '=tired =sleep asleep bored night',
  'loudly-crying-face': '=sad cry upset tears', 'crying-face': 'sad upset', 'disappointed-face': 'sad', 'pensive-face': 'sad thoughtful', 'broken-heart': 'heartbreak breakup sad divorce', 'pouting-face': '=angry mad furious rage', 'angry-face': 'mad annoyed', 'face-with-steam-from-nose': 'angry proud frustrated',
  'worried-face': '=worried =nervous anxious concerned sad', 'anxious-face-with-sweat': 'stress nervous', 'face-screaming-in-fear': 'scared shock horror afraid', 'fearful-face': 'scared afraid', 'weary-face': 'tired exhausted stressed', 'tired-face': 'exhausted', 'yawning-face': 'tired bored', 'relieved-face': 'calm relief', 'smiling-face-with-sunglasses': 'cool confident',
  'grimacing-face': 'awkward', 'flushed-face': 'embarrassed surprised', 'astonished-face': 'surprised shocked wow', 'face-with-open-mouth': 'surprised', 'face-with-rolling-eyes': 'annoyed whatever', 'nerd-face': 'smart geek', 'face-with-medical-mask': 'sick ill virus', 'face-with-thermometer': 'sick ill fever flu', 'money-mouth-face': 'rich', 'shushing-face': 'quiet secret silence', 'neutral-face': 'meh okay', 'confused-face': 'unsure puzzled', 'saluting-face': 'respect yes sir',
  'red-heart': '=heart =love like favourite favorite', 'sparkling-heart': 'love', 'hundred-points': 'perfect percent all', collision: 'boom bang explosion crash', bomb: 'explosion danger', zzz: 'sleep tired', robot: '=ai bot artificial intelligence chatbot assistant automation machine', ghost: 'halloween scary', skull: 'death dead danger', 'pile-of-poo': 'bad mess',
  'speech-balloon': '=message =chat talk comment say conversation text', 'thought-balloon': 'think idea dream', 'love-letter': 'valentine invitation', hole: 'gap trap empty',
  // Computers and work
  laptop: '=computer =website work notebook macbook online', 'desktop-computer': 'pc screen monitor website', 'mobile-phone': '=phone =smartphone iphone app cellphone call', 'mobile-phone-with-arrow': 'share send call app', keyboard: 'type typing', 'computer-mouse': 'click cursor', printer: 'print paper',
  'globe-with-meridians': '=internet =web website online browser domain network', wireless: 'wifi internet signal', 'antenna-bars': 'signal reception network', satellite: 'space signal', battery: 'charge energy power', 'low-battery': 'empty tired drained', 'electric-plug': 'power charge plugin connect', 'floppy-disk': 'save',
  link: '=backlink url connection chain website', magnet: 'attract attraction pull lead leads', megaphone: '=marketing =advertising announce promotion ad campaign loud', loudspeaker: 'announce sound', bell: 'notification reminder alert ring subscribe', 'magnifying-glass-tilted-left': '=search =google find look zoom seo inspect research', 'magnifying-glass-tilted-right': 'search find look zoom google seo',
  envelope: '=email =mail =letter message inbox post', 'e-mail': 'email mail message inbox newsletter', 'incoming-envelope': 'email send newsletter', 'inbox-tray': 'download receive', 'outbox-tray': 'upload send', memo: '=note write text list document blog article form pencil', clipboard: 'checklist list tasks form', notebook: 'diary journal write', 'spiral-notepad': 'list notes', pencil: 'write draw edit', pen: 'write sign', 'fountain-pen': 'write sign contract',
  'page-facing-up': 'document file paper contract', 'page-with-curl': 'document paper contract', scroll: 'history certificate rules old', 'file-folder': 'files documents', 'open-file-folder': 'files documents', 'file-cabinet': 'archive files documents', paperclip: 'attachment attach', wastebasket: '=trash delete bin garbage rubbish', newspaper: 'news press article', books: 'read learn study library knowledge', 'open-book': 'read learn study story', bookmark: 'save',
  calendar: 'date appointment schedule day month booking plan', 'spiral-calendar': 'date appointment schedule', 'tear-off-calendar': 'date day', pushpin: 'pin location', 'round-pushpin': '=location map place address pin local near', briefcase: 'business job work office career', 'office-building': '=company business work firm agency', factory: 'industry production manufacturing', 'building-construction': 'crane site build',
  'bar-chart': '=statistics stats data results numbers report analytics', 'chart-increasing': '=growth grow up rise success profit sales traffic more increase graph', 'chart-decreasing': 'fall down loss drop decline less decrease graph', abacus: 'count calculate math numbers', bullseye: '=goal =target aim focus precise', 'puzzle-piece': 'solution fit part missing problem', 'light-bulb': '=idea tip insight solution lamp', gear: '=settings options machine setup automatic configure',
  locked: '=lock =security secure private password closed', unlocked: 'open access free', key: 'password access unlock secret', 'old-key': 'secret', shield: 'protection security safe insurance', 'check-mark-button': '=check =tick done yes correct right finished complete approved success', 'check-mark': 'done yes correct tick', 'cross-mark': '=no =wrong error false cancel delete stop fail', warning: 'attention danger careful caution problem', prohibited: 'forbidden banned no', 'no-entry': 'forbidden stop closed', 'stop-sign': 'halt',
  'red-question-mark': '=question ask why unknown help faq', 'red-exclamation-mark': 'important attention alert', information: 'info help about', plus: 'add more', minus: 'less remove subtract', 'heavy-equals-sign': 'same equal result', multiply: 'times cancel', infinity: 'forever endless unlimited', 'recycling-symbol': 'reuse environment eco again', 'counterclockwise-arrows-button': 'refresh sync again update', 'repeat-button': 'again loop', 'play-button': 'start video', 'right-arrow': 'next forward', 'left-arrow': 'back previous', 'up-arrow': 'more higher', 'down-arrow': 'less lower', 'new-button': 'fresh', 'free-button': 'gratis', 'sos-button': 'help emergency', trophy: '=winner =award win best champion success prize', '1st-place-medal': '=first winner best top number one gold rank ranking', '2nd-place-medal': 'second silver', '3rd-place-medal': 'third bronze', crown: 'king queen royal best luxury premium',
  star: '=review =rating favourite favorite best', 'glowing-star': 'review shine', sparkles: '=magic clean new shine special beautiful ai', fire: 'hot trend popular burn viral', 'high-voltage': '=lightning =fast energy power electricity speed quick bolt', rocket: 'launch start startup fast growth boost space', 'magic-wand': 'wizard trick easy', 'crystal-ball': 'future predict forecast', 'balance-scale': '=law compare justice weigh fair versus', 'ballot-box-with-ballot': 'vote election',
  // Tools
  'hammer-and-wrench': '=tools =repair fix build maintenance handyman', hammer: 'build repair nail', wrench: 'fix repair plumber', screwdriver: 'fix repair', toolbox: 'tools repair kit handyman', 'carpentry-saw': 'cut wood carpenter', ladder: 'climb higher roof', 'nut-and-bolt': 'screw hardware', paintbrush: 'paint painter art renovation', 'artist-palette': 'paint design colours colors creative', scissors: 'cut hairdresser barber haircut salon', broom: 'clean cleaning sweep cleaner', sponge: 'clean wash cleaning', bucket: 'clean water', brick: 'wall build', 'sewing-needle': 'tailor', 'safety-vest': 'work site', construction: 'building work barrier', soap: 'wash clean', plunger: 'plumber blocked drain',
  // Money and shops
  'money-bag': '=money cash rich profit income wealth budget earn', coin: 'money cent cash save gold penny price', 'dollar-banknote': '=cash bill money pay price', 'euro-banknote': 'cash money pay', 'credit-card': 'pay payment bank buy checkout', 'money-with-wings': 'expensive spend cost lose waste loss bill', receipt: '=invoice =bill pay tax cost accounting', label: '=price tag sale discount offer', 'shopping-bags': 'shop store buy purchase customer mall fashion', 'shopping-cart': '=cart buy shop supermarket groceries checkout order', bank: 'finance loan money savings mortgage', 'gem-stone': 'diamond jewel jewellery jewelry luxury value precious', 'heavy-dollar-sign': 'money price cost', 'convenience-store': '=shop =store market business local', 'department-store': 'shop mall', ticket: 'event entry', 'admission-tickets': 'event entry cinema',
  // Food and drink
  pizza: 'restaurant italian slice', hamburger: 'burger restaurant fastfood', cookie: 'biscuit bakery baking bake sweet', 'birthday-cake': 'party baking bakery celebration sweet', cupcake: 'bakery muffin sweet', bread: 'bakery loaf baking', croissant: 'bakery breakfast', 'hot-beverage': '=coffee =tea cafe cup breakfast espresso', 'red-apple': '=apple fruit healthy', 'green-salad': 'healthy vegetables diet', 'fork-and-knife-with-plate': '=restaurant dinner lunch eat meal dining', 'fork-and-knife': 'restaurant eat dinner', cooking: 'fry pan kitchen breakfast', 'beer-mug': 'pub bar drink', 'clinking-beer-mugs': 'cheers pub bar', 'clinking-glasses': 'cheers toast champagne wedding celebrate', 'bottle-with-popping-cork': 'champagne wine celebrate', 'wine-glass': 'restaurant bar red', 'takeout-box': 'takeaway delivery food', 'ice-cream': 'dessert summer', 'steaming-bowl': 'soup noodles ramen', 'canned-food': 'tin',
  // Travel and places
  airplane: '=plane =flight fly travel holiday vacation trip airport', automobile: '=car drive vehicle garage', taxi: 'cab uber ride', bus: 'public transport', 'delivery-truck': 'moving van mover lorry removal relocation shipping courier parcel transport vehicle', 'pickup-truck': 'moving car vehicle', 'articulated-lorry': 'truck shipping transport freight logistics', minibus: 'van moving shuttle', ambulance: 'emergency hospital', bicycle: 'bike cycling', motorcycle: 'motorbike', 'motor-scooter': 'delivery vespa', 'high-speed-train': 'fast railway', ship: 'boat cruise sea', ferry: 'boat', 'racing-car': 'fast speed formula', 'fuel-pump': 'petrol gas station', 'horizontal-traffic-light': 'signal stop', 'vertical-traffic-light': 'signal stop go', motorway: 'road highway street drive', 'police-car-light': 'alarm emergency alert siren',
  luggage: '=suitcase =travel trip holiday vacation packing', 'world-map': 'travel world earth countries global', 'globe-showing-europe-africa': '=world =earth planet global international worldwide', 'globe-showing-americas': 'earth planet global international america', 'globe-showing-asia-australia': 'earth planet global international asia', compass: 'direction navigate way', 'beach-with-umbrella': 'holiday vacation travel summer sea', 'desert-island': 'holiday vacation beach', mountain: 'hike climb goal', camping: 'outdoor tent', hotel: 'travel room stay booking', school: 'education class learn', hospital: 'clinic health medical doctor', church: 'wedding', cityscape: 'town downtown local', 'house-with-garden': 'home property family estate yard', house: 'property building estate mortgage rent', houses: 'neighbourhood neighborhood street property', 'derelict-house': 'abandoned old broken',
  wedding: 'marriage marry church couple celebration', ring: 'wedding engagement marriage proposal jewellery jewelry', bouquet: 'wedding florist bride', 'cherry-blossom': 'spring florist', rose: 'florist valentine love', sunflower: 'summer florist',
  // Home and things
  'couch-and-lamp': '=sofa furniture living room home interior', bed: 'sleep bedroom hotel furniture night', chair: 'seat furniture', door: 'entrance enter exit open opportunity room', window: 'glass view', bathtub: 'bathroom plumber', shower: 'bathroom water', toilet: 'bathroom plumber', 'potted-plant': '=plant gardening houseplant green grow', seedling: '=grow growth start sprout garden small', 'teddy-bear': 'child toy kid kids play', package: '=box =parcel delivery moving cardboard shipping order product', 'wrapped-gift': '=present =gift birthday christmas surprise bonus', candle: 'light cosy', mirror: 'reflection',
  watch: 'time clock wristwatch', 'alarm-clock': '=clock time wake morning early late', stopwatch: '=time =timer fast speed seconds quick', 'timer-clock': 'countdown', 'mantelpiece-clock': 'time', 'hourglass-not-done': '=waiting time wait patience slow', 'hourglass-done': 'time wait over deadline', 'three-oclock': 'time clock hour',
  't-shirt': 'clothes shirt fashion', jeans: 'clothes trousers', dress: 'clothes fashion', 'running-shoe': 'sneaker sport run jogging', 'high-heeled-shoe': 'fashion', sunglasses: 'cool summer', backpack: 'school travel hiking', handbag: 'fashion purse', lipstick: 'makeup cosmetics beauty', 'lotion-bottle': 'cosmetics cream skincare beauty',
  // Health and sport
  pill: '=medicine drug pharmacy tablet health', syringe: 'vaccine injection medicine', stethoscope: 'doctor health medical checkup clinic', 'adhesive-bandage': 'plaster wound hurt fix', thermometer: 'temperature fever weather', 'drop-of-blood': 'donate', microbe: 'virus bacteria germ', microscope: 'research lab', 'dna': 'gene biology', 'soccer-ball': 'football sport', basketball: 'sport', tennis: 'sport', 'boxing-glove': 'fight', 'chess-pawn': 'strategy',
  // Pictures, sound and play
  camera: 'photo photography photographer picture', 'camera-with-flash': 'photo photography photographer picture snap', 'film-frames': '=video movie clip footage reel', 'movie-camera': 'video film record footage', 'video-camera': 'film record', 'clapper-board': 'video film action scene director', 'framed-picture': 'photo art image gallery', television: 'tv watch screen show', microphone: 'sing karaoke voice', 'studio-microphone': '=podcast =microphone record voice audio recording', headphone: 'music listen podcast audio', 'musical-notes': '=music song melody', 'musical-note': 'song sound', guitar: 'music band', 'video-game': 'controller play gaming console', joystick: 'play arcade', 'game-die': 'dice luck chance random', 'party-popper': '=celebration =celebrate confetti congratulations success birthday', balloon: 'birthday party', 'confetti-ball': 'celebrate', fireworks: 'celebrate newyear', 'performing-arts': 'theatre theater drama mask', 'speaker-high-volume': 'sound loud audio', 'muted-speaker': 'silent quiet',
  // Weather and nature
  sun: '=weather sunny summer hot day', 'cloud-with-rain': '=rain rainy weather storm', cloud: 'weather storage', 'cloud-with-lightning': 'storm thunder', snowflake: 'winter snow cold weather ice frozen', snowman: 'winter christmas', 'umbrella-with-rain-drops': '=umbrella weather insurance protect', rainbow: 'colourful colorful', 'crescent-moon': 'night', tornado: 'storm chaos', 'water-wave': 'sea ocean surf', droplet: 'water drop leak', 'evergreen-tree': 'forest nature christmas', 'deciduous-tree': 'forest nature', herb: 'leaf natural organic', 'four-leaf-clover': 'luck lucky', 'fallen-leaf': 'autumn',
  'dog-face': '=pet puppy', dog: 'puppy', 'cat-face': 'pet kitten', cat: 'kitten', bird: 'tweet', snail: 'slow', turtle: 'slow', rabbit: 'fast', owl: 'wise night', unicorn: 'startup magic', honeybee: 'busy honey', bug: 'error', ant: 'busy',
  'chequered-flag': 'finish goal race end', 'triangular-flag': 'milestone goal report', 'white-flag': 'surrender giveup', 'black-flag': 'pirate',
}

const slug = (folder: string) => folder.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const plain = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()

/** Our words for an icon, with those of the person or job it is the man or woman of. */
const ours = (name: string): string[] => {
  const job = name.replace(/^(wo)?man-/, '')
  return [name, ...(job === name ? [] : [job, `person-${job}`])].flatMap(n => ALSO[n]?.split(' ') ?? [])
}

const tmp = mkdtempSync(join(tmpdir(), 'yap-icons-'))
try {
  const git = async (args: string[], input?: string) => (await run('git', args, { cwd: tmp, input, timeoutMs: 180_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })).stdout
  await git(['clone', '-q', '--depth', '1', '--filter=blob:none', '--no-checkout', REPO, '.'])
  await git(['sparse-checkout', 'set', '--no-cone', '--stdin'], '/LICENSE\n/assets/*/metadata.json\n')
  await git(['checkout', '-q'])
  const commit = (await git(['rev-parse', 'HEAD'])).trim()
  const pictures = new Map<string, string[]>()
  for (const p of (await git(['ls-tree', '-r', '-z', '--name-only', 'HEAD'])).split('\0')) {
    const folder = /^assets\/([^/]+)\/(?:[^/]+\/)?3D\/[^/]+\.png$/.exec(p)?.[1]
    if (folder) pictures.set(folder, [...(pictures.get(folder) ?? []), p])
  }
  const icons = [...pictures].map(([folder, all]) => {
    const name = slug(folder)
    const about = JSON.parse(readFileSync(join(tmp, 'assets', folder, 'metadata.json'), 'utf8')) as { cldr: string; group: string; keywords: string[] }
    const also = ours(name)
    const called = also.filter(w => w.startsWith('=')).map(w => w.slice(1))
    const words = [...new Set([...about.keywords, ...also].flatMap(w => plain(w).split(/[^a-z0-9+]+/)).filter(Boolean))]
    // The group is a whole phrase, never single words: it says little, and the search counts it that way.
    return { name, path: all.find(p => p.includes('/Medium/')) ?? all[0]!, words: [...words, `${plain(about.group)} group`], ...(called.length ? { called } : {}) }
  }).filter(i => !spoiled(i.name)).sort((a, b) => (a.name < b.name ? -1 : 1))

  const names = new Set(icons.map(i => i.name))
  if (names.size !== icons.length) throw new Error('two icons got the same name')
  const jobs = new Set([...names].map(n => n.replace(/^(wo)?man-/, '')))
  const wrong = [...Object.keys(ALSO).filter(n => !names.has(n) && !jobs.has(n)), ...SHIP.filter(n => !names.has(n))]
  if (wrong.length) throw new Error(`there is no icon called ${wrong.join(', ')}`)

  const out = join(KIT_DIR, 'stage')
  mkdirSync(join(out, 'icons'), { recursive: true })
  const ship = icons.filter(i => SHIP.includes(i.name))
  await git(['sparse-checkout', 'add', '--stdin'], ship.map(i => `/${i.path}\n`).join(''))
  for (const i of ship) copyFileSync(join(tmp, i.path), join(out, 'icons', `${i.name}.png`))
  copyFileSync(join(tmp, 'LICENSE'), join(out, 'icons', 'LICENSE'))
  writeFileSync(join(out, 'icons.json'), `{"source":"${REPO}","licence":"MIT, see icons/LICENSE","commit":"${commit}","icons":[\n${icons.map(i => JSON.stringify(i)).join(',\n')}\n]}\n`)
  const here = readdirSync(join(out, 'icons')).filter(f => f.endsWith('.png'))
  const mb = here.reduce((t, f) => t + statSync(join(out, 'icons', f)).size, 0) / 1e6
  console.log(`${icons.length} icons in the list, ${here.length} of them in the kit (${mb.toFixed(1)} MB)`)
  const old = here.filter(f => !SHIP.includes(f.slice(0, -4)))
  if (old.length) console.log(`No longer asked for, delete by hand: ${old.join(' ')}`)
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
