import { preparePublicQuery } from "./public-query";

export const publicModel = "gemini-3.5-flash-lite";
const timeout = 20_000;
export const debugBuild = import.meta.env.MODE === "pb007-debug";
const useAgentPlatform =
  import.meta.env.WXT_FIREBASE_AI_BACKEND === "agent-platform";
export const publicBackendLabel = useAgentPlatform
  ? "Agent Platform Gemini API"
  : "Gemini Developer API";
const config = {
  projectId: import.meta.env.WXT_FIREBASE_PROJECT_ID,
  apiKey: import.meta.env.WXT_FIREBASE_API_KEY,
  appId: import.meta.env.WXT_FIREBASE_APP_ID,
};
export const publicCloudNotice = !debugBuild
  ? "Public cloud lookup is unavailable in this build. Production App Check has not been verified."
  : !Object.values(config).every((value) => value?.trim())
    ? "Firebase public lookup is not configured."
    : undefined;

async function initializePublicApp() {
  if (!debugBuild || publicCloudNotice) throw new Error(publicCloudNotice);
  // Only this extension page enables SDK debug mode, before importing App Check.
  Object.assign(globalThis, { FIREBASE_APPCHECK_DEBUG_TOKEN: true });
  const [
    { getApps, initializeApp },
    { CustomProvider, initializeAppCheck, getToken },
  ] = await Promise.all([import("firebase/app"), import("firebase/app-check")]);
  const name = "paperbridge-public";
  const app =
    getApps().find((candidate) => candidate.name === name) ??
    initializeApp(config, name);
  const appCheck = initializeAppCheck(app, {
    provider: new CustomProvider({
      getToken: async () => {
        throw new Error("Production attestation unavailable.");
      },
    }),
    isTokenAutoRefreshEnabled: false,
  });
  return { app, appCheck, getToken };
}

let publicApp: ReturnType<typeof initializePublicApp> | undefined;

async function requireAppCheck(signal: AbortSignal) {
  const { app, appCheck, getToken } = await (publicApp ??=
    initializePublicApp());
  signal.throwIfAborted();
  await getToken(appCheck);
  signal.throwIfAborted();
  return app;
}

async function withDeadline<T>(run: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      run(controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(controller.signal.reason);
        }, timeout);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function checkPublicApp() {
  await withDeadline(requireAppCheck);
}

export async function sendPublicQuery(input: unknown, search: boolean) {
  const prepared = preparePublicQuery(input);
  if (!prepared || typeof search !== "boolean")
    throw new Error("Invalid public query.");
  const { prompt } = prepared;
  return withDeadline(async (signal) => {
    const app = await requireAppCheck(signal);
    const {
      AgentPlatformBackend,
      getAI,
      getGenerativeModel,
      GoogleAIBackend,
      InferenceMode,
      InferenceSource,
    } = await import("firebase/ai");
    signal.throwIfAborted();
    const backend = useAgentPlatform
      ? new AgentPlatformBackend("global")
      : new GoogleAIBackend();
    const model = getGenerativeModel(
      getAI(app, { backend }),
      {
        mode: InferenceMode.ONLY_IN_CLOUD,
        inCloudParams: {
          model: publicModel,
          ...(search && { tools: [{ googleSearch: {} }] }),
        },
      },
      { timeout },
    );
    const { response } = await model.generateContent(prompt, { signal });
    if (response.inferenceSource !== InferenceSource.IN_CLOUD)
      throw new Error("Unverified inference source.");
    return {
      text: response.text(),
      retrievedAt: new Date().toISOString(),
      grounding: response.candidates?.[0]?.groundingMetadata,
      parts: response.candidates?.[0]?.content?.parts,
    };
  });
}

export function publicCloudError(error: unknown) {
  if (
    (error instanceof Error || error instanceof DOMException) &&
    ["AbortError", "TimeoutError"].includes(error.name)
  )
    return "Public lookup timed out. The service may already have processed the request. Retry manually if needed.";
  const { code, customData, customErrorData } = (error ?? {}) as {
    code?: string;
    customData?: { httpStatus?: number };
    customErrorData?: { status?: number; errorDetails?: { reason?: string }[] };
  };
  const rawStatus = customErrorData?.status ?? customData?.httpStatus;
  const status =
    typeof rawStatus === "number" || typeof rawStatus === "string"
      ? Number(rawStatus)
      : NaN;
  const suffix = [401, 403, 429, 500, 503, 504].includes(status)
    ? ` · HTTP ${status}`
    : "";
  if (typeof code === "string" && code.startsWith("appCheck/"))
    return `App Check could not obtain a token${suffix}. Check Web App configuration, debug token registration, and network access.`;
  if (status === 429)
    return `Firebase AI Logic quota, billing eligibility, or capacity limit${suffix}. Check the project limits before retrying manually.`;
  if (
    code === "api-not-enabled" ||
    (Array.isArray(customErrorData?.errorDetails) &&
      customErrorData.errorDetails.some(
        (detail) => detail?.reason === "SERVICE_DISABLED",
      ))
  )
    return `Firebase AI Logic API is not enabled${suffix}. In Firebase Console, open AI Logic, choose ${publicBackendLabel}, and finish setup.`;
  if (status === 401 || status === 403)
    return `Firebase AI Logic rejected the request${suffix}. Check AI Logic setup, API key restrictions, and App Check enforcement.`;
  if (typeof navigator !== "undefined" && navigator.onLine === false)
    return "Public lookup is offline. Local features remain available. Reconnect and retry manually.";
  return `Public lookup failed${suffix}. Check the connection, project configuration, and model availability, then retry manually.`;
}
