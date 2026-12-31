// An iPhone keeps a picture of an app's opening screen and goes on showing it after an update, as long as that screen has
// the same name. So the name follows from what is on it: a new logo or colour is a new name, and the old picture is out.
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const PLAIN = "SplashScreen"; // what expo-splash-screen calls it
const ours = /^Opening-[0-9a-f]{8}\.storyboard$/;

/** The folder with Info.plist, the pictures and the opening screen: ios/<name of the project>. */
function places(ios) {
  const project = fs.readdirSync(ios).find((f) => f.endsWith(".xcodeproj"));
  return { app: path.join(ios, project.replace(/\.xcodeproj$/, "")), pbx: path.join(ios, project, "project.pbxproj") };
}

function rename(ios, from, to) {
  if (from === to) return;
  const { app, pbx } = places(ios), plist = path.join(app, "Info.plist");
  fs.renameSync(path.join(app, `${from}.storyboard`), path.join(app, `${to}.storyboard`));
  fs.writeFileSync(pbx, fs.readFileSync(pbx, "utf8").replaceAll(`${from}.storyboard`, `${to}.storyboard`));
  if (!fs.existsSync(plist)) return;
  const was = fs.readFileSync(plist, "utf8"), now = was.replace(/(<key>UILaunchStoryboardName<\/key>\s*<string>)[^<]*/, `$1${to}`);
  if (now === was && !was.includes(`<string>${to}</string>`)) throw new Error("Info.plist names no opening screen");
  fs.writeFileSync(plist, now);
}

const current = (app) => fs.readdirSync(app).find((f) => ours.test(f))?.replace(/\.storyboard$/, "");

/** Back to Expo's own name, so that it finds its file in a project that is there already. */
function plainName(ios) {
  if (!fs.existsSync(ios) || !fs.readdirSync(ios).some((f) => f.endsWith(".xcodeproj"))) return;
  const { app } = places(ios), name = fs.existsSync(app) && current(app);
  if (name) rename(ios, name, PLAIN);
}

function ownName(ios) {
  plainName(ios);
  const { app } = places(ios), pictures = path.join(app, "Images.xcassets"), sum = createHash("sha256");
  sum.update(fs.readFileSync(path.join(app, `${PLAIN}.storyboard`)));
  for (const set of ["SplashScreenLogo.imageset", "SplashScreenBackground.colorset"]) for (const f of fs.readdirSync(path.join(pictures, set)).sort()) sum.update(fs.readFileSync(path.join(pictures, set, f)));
  const name = `Opening-${sum.digest("hex").slice(0, 8)}`;
  rename(ios, PLAIN, name);
  return name;
}

module.exports = function withOpeningScreen(config) {
  const { withDangerousMod, withFinalizedMod } = require("expo/config-plugins");
  config = withDangerousMod(config, ["ios", (c) => (plainName(c.modRequest.platformProjectRoot), c)]);
  return withFinalizedMod(config, ["ios", (c) => (ownName(c.modRequest.platformProjectRoot), c)]);
};
Object.assign(module.exports, { plainName, ownName });
