"use client";

import { useEffect, useRef, useState } from "react";

export function useReaderToc(tutorOpen: boolean) {
  const [open, setOpen] = useState(true);
  const restoreAfterTutor = useRef(false);

  useEffect(() => {
    if (tutorOpen && window.innerWidth < 1440 && open) {
      restoreAfterTutor.current = true;
      setOpen(false);
    } else if (!tutorOpen && restoreAfterTutor.current) {
      restoreAfterTutor.current = false;
      setOpen(true);
    }
  }, [open, tutorOpen]);

  return [open, setOpen] as const;
}
