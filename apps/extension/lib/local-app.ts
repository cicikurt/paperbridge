export const localDebugBuild = import.meta.env.MODE === "pb005-debug";
const config = {
  projectId: import.meta.env.WXT_FIREBASE_PROJECT_ID,
  apiKey: import.meta.env.WXT_FIREBASE_API_KEY,
  appId: import.meta.env.WXT_FIREBASE_APP_ID,
};
export const hasConfig = () =>
  Object.values(config).every((value) => value?.trim()) &&
  (localDebugBuild || !!import.meta.env.WXT_APP_CHECK_SITE_KEY?.trim());

async function initializeLocalApp() {
  if (!hasConfig())
    throw new Error(
      "Firebase configuration missing. See docs/JUDGE-TESTING.md#firebase-test-setup.",
    );
  if (localDebugBuild)
    Object.assign(globalThis, { FIREBASE_APPCHECK_DEBUG_TOKEN: true });
  const [
    { initializeApp, getApps },
    {
      initializeAppCheck,
      CustomProvider,
      ReCaptchaEnterpriseProvider,
      getToken,
    },
  ] = await Promise.all([import("firebase/app"), import("firebase/app-check")]);
  const app =
    getApps().find((candidate) => candidate.name === "paperbridge-local") ??
    initializeApp(config, "paperbridge-local");
  const appCheck = initializeAppCheck(app, {
    provider: localDebugBuild
      ? new CustomProvider({
          getToken: async () => {
            throw new Error("Production attestation unavailable.");
          },
        })
      : new ReCaptchaEnterpriseProvider(import.meta.env.WXT_APP_CHECK_SITE_KEY),
    isTokenAutoRefreshEnabled: false,
  });
  return { app, appCheck, getToken };
}

let initialized: ReturnType<typeof initializeLocalApp> | undefined;
export async function requireLocalApp() {
  const state = await (initialized ??= initializeLocalApp());
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      state.getToken(state.appCheck),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("App Check timed out.")),
          20_000,
        );
      }),
    ]);
    return state.app;
  } catch {
    throw new Error(
      localDebugBuild
        ? "App Check unavailable. Register this profile's debug token in Firebase Console, check network access, then retry. No private facts were sent."
        : "App Check unavailable. Production extension attestation is not verified. No private facts were sent.",
    );
  } finally {
    clearTimeout(timer);
  }
}
