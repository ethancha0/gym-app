// Settings for the native hash that decides which sideloaded builds an update
// can reach (runtimeVersion in app.config.ts). npm scripts don't change the
// built app, so editing one shouldn't cut the phone off from updates.
/** @type {import('@expo/fingerprint').Config} */
module.exports = {
  sourceSkips: ['PackageJsonScriptsAll'],
};
