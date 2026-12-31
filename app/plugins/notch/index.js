// Puts our own notch and Lock Screen display (Notch.swift) into the widget part of the iPhone project that expo-widgets makes. Without expo-widgets' own,
// because that needs an app group. Runs last, when that part is there.
const { withFinalizedMod } = require("expo/config-plugins");
const { copyFileSync } = require("fs");
const { join } = require("path");

module.exports = (config) =>
  withFinalizedMod(config, [
    "ios",
    (c) => {
      copyFileSync(join(__dirname, "Notch.swift"), join(c.modRequest.platformProjectRoot, "ExpoWidgetsTarget", "index.swift"));
      return c;
    },
  ]);
