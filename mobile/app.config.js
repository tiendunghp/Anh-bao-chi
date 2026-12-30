const base = require('./app.json');

/**
 * Dynamic Expo config that keeps the public repository 100% free of private
 * Google OAuth Client IDs while injecting the reversed URL scheme at build time
 * when EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID is supplied via CI Secrets or local .env.
 */
module.exports = () => {
  const expo = JSON.parse(JSON.stringify(base.expo));
  const clientId = (process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || '').trim();

  if (clientId && clientId.endsWith('.apps.googleusercontent.com')) {
    const prefix = clientId.slice(0, -'.apps.googleusercontent.com'.length);
    const reversedScheme = `com.googleusercontent.apps.${prefix}`;
    const urlTypes = expo.ios?.infoPlist?.CFBundleURLTypes || [];
    if (urlTypes.length > 0 && Array.isArray(urlTypes[0].CFBundleURLSchemes)) {
      if (!urlTypes[0].CFBundleURLSchemes.includes(reversedScheme)) {
        urlTypes[0].CFBundleURLSchemes.push(reversedScheme);
      }
    }
  }

  return { expo };
};
