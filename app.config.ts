import type { ConfigContext, ExpoConfig } from 'expo/config';
import { withEntitlementsPlist } from 'expo/config-plugins';

// Extends app.json. EXPO_PUBLIC_FREE_BUILD=1 marks a build signed with a free
// Apple ID (no paid developer account): free accounts can't use the Sign in
// with Apple capability, so it's left out and the sign-in screen offers an
// offline account instead (see `isFreeBuild` in src/auth/apple.ts).
//
// Free builds are sideloaded and get their JavaScript updates from their own
// EAS Update channel, "sideload". They can't share Expo Go's "preview" channel:
// EXPO_PUBLIC_FREE_BUILD is baked into the JavaScript, so an update published
// without it would bring back the Apple button that doesn't work here.
const isFreeBuild = process.env.EXPO_PUBLIC_FREE_BUILD === '1';

export default ({ config }: ConfigContext): ExpoConfig => {
  const base = { ...(config as ExpoConfig), ios: { ...config.ios, usesAppleSignIn: !isFreeBuild } };
  if (!isFreeBuild) return base;

  base.updates = { ...base.updates, requestHeaders: { 'expo-channel-name': 'sideload' } };
  // A hash of everything native (libraries, SDK, icon, native config). An update
  // only reaches builds with the same hash, so JavaScript that needs a library
  // the installed app doesn't have is never downloaded; that takes a new .ipa.
  base.runtimeVersion = { policy: 'fingerprint' };

  // expo-apple-authentication's plugin adds the entitlement unconditionally;
  // this mod runs after it and takes it back out.
  return withEntitlementsPlist(base, (mod) => {
    delete mod.modResults['com.apple.developer.applesignin'];
    return mod;
  });
};
