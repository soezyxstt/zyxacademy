import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { loadMessages } from "@/lib/i18n/catalogs";
import { hallQuiz } from "@/tests/fixtures/engineering-3d-hall-review";
import { hallSolution } from "@/tests/fixtures/engineering-3d-hall-solution";
import { HallReviewJourney, type HallJourneyState } from "./journey";

const route = "/visual-fixtures/engineering-3d-hall-review";
const receipt = "engineering-3d-hall-fixture-answer";

function answerIndex(value: unknown) {
  const index = typeof value === "string" && /^\d$/.test(value) ? Number(value) : -1;
  return index >= 0 && index < hallQuiz.options.length ? index : null;
}

async function submitAnswer(discussionPending: boolean, form: FormData) {
  "use server";
  if (process.env.NODE_ENV !== "development") notFound();
  const index = answerIndex(form.get("answer"));
  const destination = discussionPending ? `${route}?discussion=pending` : route;
  if (index !== null) {
    const jar = await cookies();
    jar.set(receipt, String(index), { path: route, httpOnly: true, sameSite: "lax", maxAge: 3600 });
  }
  redirect(destination);
}

export default async function HallReviewFixturePage({ searchParams }: { searchParams: Promise<{ discussion?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const [{ discussion }, jar, messages] = await Promise.all([searchParams, cookies(), loadMessages("en")]);
  const discussionPending = discussion === "pending";
  const selection = answerIndex(jar.get(receipt)?.value);
  let state: HallJourneyState;
  if (selection === null) state = { phase: "taking", submitAction: submitAnswer.bind(null, discussionPending) };
  else if (discussionPending) state = { phase: "pending" };
  else state = { phase: "released", selectedIndex: selection, solution: hallSolution };
  return (
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={messages}>
      <HallReviewJourney state={state} />
    </NextIntlClientProvider>
  );
}
