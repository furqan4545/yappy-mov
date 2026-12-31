// Writes down which iPhone this is ("iPhone18,2") before the app's JavaScript starts, so that src/lib/phone.ts can read it. React Native itself
// only knows "iPhone".
const { withAppDelegate } = require("expo/config-plugins");

const BEFORE = "    let delegate = ReactNativeDelegate()\n";
const LINES = `    var about = utsname()
    uname(&about)
    let model = withUnsafeBytes(of: &about.machine) { String(decoding: $0.prefix(while: { $0 != 0 }), as: UTF8.self) }
    UserDefaults.standard.set(model, forKey: "phoneModel")
`;

const add = (swift) => {
  if (swift.includes('"phoneModel"')) return swift;
  if (!swift.includes(BEFORE)) throw new Error("phone-model: AppDelegate.swift looks different now.");
  return swift.replace(BEFORE, LINES + BEFORE);
};
module.exports = (config) =>
  withAppDelegate(config, (c) => {
    c.modResults.contents = add(c.modResults.contents);
    return c;
  });
module.exports.add = add;
