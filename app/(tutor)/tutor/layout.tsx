import type { ReactNode } from "react";

// The parent (tutor) layout already requires the tutor role with
// allowAdmin false, which is stricter than an allowAdmin true check here,
// so this segment needs no second session or role lookup.
export default function TutorLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
