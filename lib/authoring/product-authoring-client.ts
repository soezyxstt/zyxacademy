import type { EnglishPresentationField } from "@/lib/materials/content-translations";
import { createRevisionAuthoringClient, type AuthoringRevisionIdentity, type AuthoringRevisionTarget, type AuthoringRevisionTransport } from "./revision-authoring-client";

export { AuthoringRevisionClientError as ProductAuthoringClientError } from "./revision-authoring-client";
export type {
  AuthoringRevisionIdentity as ProductAuthoringIdentity,
  AuthoringRevisionTarget as ProductAuthoringTarget,
  AuthoringRevisionPatch as ProductAuthoringPatch,
  AuthoringRevisionPatchOptions as ProductAuthoringPatchOptions,
  AuthoringRevisionTransport as ProductAuthoringTransport,
  AuthoringRevisionResponse as ProductAuthoringResponse,
} from "./revision-authoring-client";

/** Keeps the original Product helper API and error codes. */
export function createProductAuthoringClient(options: {
  transport: AuthoringRevisionTransport;
  bootstrapToken: string;
  identity: AuthoringRevisionIdentity;
}) {
  const client = createRevisionAuthoringClient({ ...options, kind: "product" });
  return {
    ...client,
    setEnglish(target: AuthoringRevisionTarget, fields: Partial<Record<EnglishPresentationField, string>>) {
      return client.patch(Object.entries(fields).map(([field, value]) => ({ op: "set", target, field: `translations.en.${field}`, value })));
    },
  };
}
