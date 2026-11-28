import type { AssessmentUiSpec } from "@/lib/assessment-ui-sdk/schema";
import type {
  OpsAiWorkStep,
  OpsAiCitation,
  OpsAiActionProposalV2,
  OpsAiErrorData,
} from "./chat-contract";
import type { OpsFollowup } from "./followups";

export interface OpsAiMessageV2 {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  uiSpec?: AssessmentUiSpec;
  createdAt: number;
  workSteps?: OpsAiWorkStep[];
  citations?: OpsAiCitation[];
  proposals?: OpsAiActionProposalV2[];
  followups?: OpsFollowup[];
  error?: OpsAiErrorData;
}
