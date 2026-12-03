import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { loadMessages } from "@/lib/i18n/catalogs";
import { hallOrientation, hallQuiz, oppositeHallOrientation, type HallOrientation } from "@/tests/fixtures/engineering-3d-hall-review";
import { resolveHallSolution } from "@/tests/fixtures/engineering-3d-hall-solution";
import { HallReviewJourney, type HallJourneyState } from "./journey";

const route = "/visual-fixtures/engineering-3d-hall-review";

function setupHref(preset: HallOrientation, pending = false, nextAttempt = false) {
  const query = new URLSearchParams();
  if (preset === "reverse") query.set("orientation", preset);
  if (pending) query.set("discussion", "pending");
  if (nextAttempt) query.set("new", "1");
  return query.size ? `${route}?${query}` : route;
}

function receiptName(preset: HallOrientation) {
  return `engineering-3d-hall-fixture-answer-${preset}`;
}

function answerIndex(value: unknown) {
  const index = typeof value === "string" && /^\d$/.test(value) ? Number(value) : -1;
  return index >= 0 && index < hallQuiz.options.length ? index : null;
}

async function submitAnswer(preset: HallOrientation, discussionPending: boolean, form: FormData) {
  "use server";
  if (process.env.NODE_ENV !== "development") notFound();
  const index = answerIndex(form.get("answer"));
  const orientation = hallOrientation(form.get("orientation"));
  if (index === null) redirect(setupHref(preset, discussionPending, true));
  const jar = await cookies();
  jar.set(receiptName(preset), `${index}:${orientation}`, { path: route, httpOnly: true, sameSite: "lax", maxAge: 3600 });
  redirect(setupHref(preset, discussionPending));
}

export default async function HallReviewFixturePage({ searchParams }: { searchParams: Promise<{ discussion?: string; orientation?: string; new?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const [{ discussion, orientation: initialOrientation, new: nextAttempt }, jar, messages] = await Promise.all([searchParams, cookies(), loadMessages("en")]);
  const preset = hallOrientation(initialOrientation);
  const discussionPending = discussion === "pending";
  const [selected, submittedOrientation] = (jar.get(receiptName(preset))?.value ?? "").split(":");
  const selection = nextAttempt === "1" ? null : answerIndex(selected);
  let state: HallJourneyState;
  if (selection === null) {
    state = { phase: "taking", orientation: preset, submitAction: submitAnswer.bind(null, preset, discussionPending) };
  } else if (discussionPending) {
    state = { phase: "pending" };
  } else {
    const orientation = hallOrientation(submittedOrientation);
    state = {
      phase: "released",
      orientation,
      selectedIndex: selection,
      solution: resolveHallSolution(orientation),
      otherSetupHref: setupHref(oppositeHallOrientation(orientation), false, true),
    };
  }
  return (
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={messages}>
      <HallReviewJourney state={state} />
    </NextIntlClientProvider>
  );
}
