const path = require('node:path');
const { withAndroidStyles, XML } = require('expo/config-plugins');

const theme = 'Theme.App.SplashScreen';
const base = 'Base.Theme.App.SplashScreen';
const behavior = 'android:windowSplashScreenBehavior';

// Register before expo-splash-screen. Expo runs Android style mods in reverse order.
module.exports = function withAndroidSplashCompat(config) {
  return withAndroidStyles(config, async (mod) => {
    const { resources } = mod.modResults;
    const splash = resources.style?.find((style) => style.$.name === theme);
    if (!splash) {
      throw new Error('Expected expo-splash-screen to generate ' + theme);
    }

    // Both configurations inherit every shared item, including future Expo additions.
    const shared = {
      $: { ...splash.$, name: base },
      item: splash.item.filter((item) => item.$.name !== behavior),
    };
    const attributes = { name: theme, parent: base };
    resources.style = resources.style.filter((style) => ![base, theme].includes(style.$.name));
    resources.style.push(shared, { $: attributes });

    if (!mod.modRequest.introspect) {
      await XML.writeXMLAsync({
        path: path.join(
          mod.modRequest.platformProjectRoot,
          'app/src/main/res/values-v33/yeongdu_splash.xml',
        ),
        xml: {
          resources: {
            style: [{
              $: attributes,
              item: [{ $: { name: behavior }, _: 'icon_preferred' }],
            }],
          },
        },
      });
    }
    return mod;
  });
};
