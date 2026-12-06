"use client";

import dynamic from "next/dynamic";
import { DemoFrame } from "@/components/landing/demo/demo-frame";
import type { TutorChatMessage } from "@/components/landing/demo/tutor-chat-demo";
import { useTranslations } from "@/lib/i18n/client";

function TutorChatDemoLoading() {
  const t = useTranslations("marketing");
  return (
    <div aria-hidden="true">
      <DemoFrame title={t("home.tutorFrameTitle")} bodyClassName="flex min-h-[380px] flex-col p-4 md:p-5">
        <div className="flex flex-1 flex-col justify-end gap-3">
          <div className="h-10 w-3/5 self-end rounded-lg bg-muted" />
          <div className="h-14 w-4/5 self-start rounded-lg bg-muted" />
          <div className="h-10 w-1/2 self-end rounded-lg bg-muted" />
        </div>
        <div className="mt-4 flex items-center justify-end gap-3 border-t border-border/80 pt-3">
          <div className="h-5 w-20 rounded-md bg-muted" />
        </div>
      </DemoFrame>
    </div>
  );
}

const TutorChatDemo = dynamic(
  () => import("@/components/landing/demo/tutor-chat-demo").then((module) => module.TutorChatDemo),
  { ssr: false, loading: TutorChatDemoLoading }
);

export function TutorChatDemoLazy({ messages }: { messages: TutorChatMessage[] }) {
  return <TutorChatDemo messages={messages} />;
}
