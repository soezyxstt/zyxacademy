import { GoogleGenAI } from "@google/genai";
import { generationAliasOutcome, assertGatewayAliasAvailable, withGatewayAlias } from "./alias-health";
import { gatewayEndpoint } from "./gateway";

import { MODEL_IDS, upstreamModelName } from "./model-registry";

export interface GoogleGatewayClientOptions {
  readonly modelId?: string;
  /** The lifecycle checked shared health before marking its leases dispatched. */
  readonly aliasAdmitted?: boolean;
}

const NATIVE_GENERATION_PATH = /:(?:generateContent|streamGenerateContent|embedContent|batchEmbedContents)$/;
const FLASH38_ALIAS = "default";

function withByokAlias(url: string, init: RequestInit | undefined, alias: string): [string, RequestInit] {
  const target = new URL(url);
  target.searchParams.delete("key");
  const headers = new Headers(init?.headers);
  headers.delete("x-goog-api-key");
  headers.set("cf-aig-byok-alias", alias);
  return [target.toString(), { ...init, headers }];
}

/**
 * Gemini client bound to one Cloudflare AI Gateway BYOK alias. Provider credentials live only in
 * the gateway; this client never sends x-goog-api-key or ?key=.
 */
export function googleGatewayClient(
  byokAlias: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
  timeout?: number,
  metadata: Readonly<Record<string, string>> = {},
  options: GoogleGatewayClientOptions = {},
) {
  const baseUrl = gatewayEndpoint(env.CF_AI_GATEWAY_URL, "google-ai-studio");
  if (!env.CF_AI_GATEWAY_TOKEN) throw new Error("Cloudflare AI Gateway token unavailable");
  const alias = byokAlias?.trim();
  if (!alias) throw new Error("Cloudflare AI Gateway BYOK alias unavailable");

  const baseHeaders: Record<string, string> = {
    ...metadata,
    "cf-aig-no-wholesale": "true",
    "cf-aig-max-attempts": "1",
    "cf-aig-collect-log-payload": "false",
    "cf-aig-authorization": "Bearer " + env.CF_AI_GATEWAY_TOKEN,
    "cf-aig-byok-alias": alias,
  };
  if (!metadata["cf-aig-cache-key"]) baseHeaders["cf-aig-skip-cache"] = "true";

  const client = new GoogleGenAI({
    // The SDK requires a value; the gateway resolves the stored BYOK credential.
    apiKey: "byok",
    vertexai: false,
    // Omitting retryOptions sends once and preserves SDK HTTP status errors.
    httpOptions: { baseUrl, timeout, headers: baseHeaders },
  });

  const apiClient = (client as unknown as {
    apiClient?: {
      apiCall: (url: string, requestInit: RequestInit) => Promise<Response>;
      getAuthHeaders: () => Promise<Headers>;
    };
  }).apiClient;
  if (apiClient && typeof apiClient.apiCall === "function") {
    const originalAuthHeaders = apiClient.getAuthHeaders.bind(apiClient);
    apiClient.getAuthHeaders = async () => {
      const headers = await originalAuthHeaders();
      headers.delete("x-goog-api-key");
      return headers;
    };
    // SDK 2.8 Interactions otherwise injects its own apiKey after per-call headers.
    const nextGen = (client as unknown as { getNextGenClient?: () => { authHeaders?: () => Promise<unknown> } }).getNextGenClient?.();
    if (nextGen && typeof nextGen.authHeaders === "function") {
      nextGen.authHeaders = async () => {
        const values = await apiClient.getAuthHeaders();
        return { ...Object.fromEntries(values), "x-goog-api-key": values.get("x-goog-api-key") };
      };
    }
    const originalApiCall = apiClient.apiCall.bind(apiClient);
    apiClient.apiCall = async (url: string, requestInit: RequestInit) => {
      const modelPath = new URL(url).pathname.split("/").pop();
      // Gemini 3.8 Flash is only provisioned on the gateway default credential.
      const requestAlias = modelPath === `${MODEL_IDS.flash38}:generateContent` ||
        modelPath === `${MODEL_IDS.flash38}:streamGenerateContent` ? FLASH38_ALIAS : alias;
      const [target, init] = withByokAlias(url, requestInit, requestAlias);
      const invoke = () => originalApiCall(target, init);
      if (!NATIVE_GENERATION_PATH.test(new URL(url).pathname)) return invoke();
      return withGatewayAlias(env, baseUrl, requestAlias, invoke, generationAliasOutcome,
        options.aliasAdmitted && requestAlias === alias);
    };
  }

  // The Interactions transport drops SDK-level headers. Supply them per call.
  const interactions = client.interactions;
  const create = interactions.create.bind(interactions);
  interactions.create = (async (params, callOptions) => withGatewayAlias(env, baseUrl, alias, () => create(params, {
    ...callOptions,
    headers: { ...callOptions?.headers, ...baseHeaders },
    maxRetries: 0,
  }), () => true, options.aliasAdmitted)) as typeof interactions.create;

  return client;
}

/** Checks shared alias health before dispatch, then binds the client to the admitted alias. */
export async function prepareGoogleGatewayClient(
  ...args: Parameters<typeof googleGatewayClient>
) {
  const [byokAlias, env = process.env, timeout, metadata, options = {}] = args;
  const alias = options.modelId && upstreamModelName(options.modelId) === MODEL_IDS.flash38
    ? FLASH38_ALIAS : byokAlias?.trim();
  if (!alias) throw new Error("Cloudflare AI Gateway BYOK alias unavailable");
  await assertGatewayAliasAvailable(env, gatewayEndpoint(env.CF_AI_GATEWAY_URL, "google-ai-studio"), alias);
  return googleGatewayClient(alias, env, timeout, metadata, { ...options, aliasAdmitted: true });
}
