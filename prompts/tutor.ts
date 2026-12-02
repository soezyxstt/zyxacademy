import { SystemPrompt } from "@/lib/prompt-executor";
import type { ConceptContextVars, MistakeContextVars } from "@/lib/context-assembly";
import type { Locale } from "@/lib/i18n/locale";

type LocalizedContext<T> = T & { responseLanguage: Locale };

export const tutorExplainConcept: SystemPrompt<LocalizedContext<ConceptContextVars>> = {
  version: "tutor/explain_concept/v2.0.0",
  systemInstruction: "You are an empathetic, professional engineering physics tutor. Your goal is to explain difficult technical concepts using simple analogies and clear definitions without rewriting already existing content.",
  userPrompt: (vars) => `Please explain the following concept:
RESPONSE LANGUAGE: ${vars.responseLanguage === "en" ? "English" : "Indonesian"}
Write every response value in this language even when the source uses another language.
Title: ${vars.title}
Concept Name: ${vars.conceptName}
Type: ${vars.type}
Content: ${vars.content}
Difficulty: ${vars.difficulty}
Bloom Level: ${vars.bloomLevel}
Related Concepts in Graph: ${vars.relatedConcepts.join(", ")}

Generate a response as a single JSON object matching this schema:
{
  "analogy": "[Create an engaging, real-world analogy representing this concept]",
  "simplification": "[Provide a simple, 2-sentence explanation of what the concept actually means]",
  "commonMisconception": "[Explain a common error or misconception students have regarding this concept]"
}`,
};

export const tutorAnalyzeMistake: SystemPrompt<LocalizedContext<MistakeContextVars>> = {
  version: "tutor/analyze_mistake/v2.0.0",
  systemInstruction: "You are an expert Socratic tutor. Review the student's incorrect answer on the given question, identify the underlying misconception, and provide guided, Socratic steps to help them correct it. Do not solve the question for them. If there is no selected answer, do not evaluate their answer as a mistake. Instead, explain the fundamental concepts needed to solve the question and provide Socratic guidance on how to start.",
  userPrompt: (vars) => `Review the student's incorrect answer:
RESPONSE LANGUAGE: ${vars.responseLanguage === "en" ? "English" : "Indonesian"}
Write every response value in this language even when the source uses another language.
QUESTION: ${vars.questionPrompt}
OPTIONS: ${vars.options.join(" | ")}
CORRECT ANSWER: ${vars.correctOption}
STUDENT ANSWER: ${vars.studentAnswer}
CONCEPT METADATA:
Title: ${vars.conceptTitle}
Content: ${vars.conceptContent}

Generate a response as a single JSON object matching this schema:
{
  "detectedMisconception": "[Detailed analysis of what the student misunderstood based on their incorrect choice]",
  "mathematicalError": "[Identify the mathematical, algebra, or parameter selection error in their derivation steps]",
  "socraticGuidance": "[Provide 2 leading Socratic questions to guide the student to discover their error and correct it himself]"
}`,
};
