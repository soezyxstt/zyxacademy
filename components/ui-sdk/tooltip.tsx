"use client";

import type { ComponentProps } from "react";
import { TooltipContent as SdkTooltipContent } from "@ui-sdk/react/tooltip";
import { cn } from "@/lib/utils";

export { Tooltip, TooltipTrigger } from "@ui-sdk/react/tooltip";

export function TooltipContent({ className, ...props }: Omit<ComponentProps<typeof SdkTooltipContent>, "className"> & { className?: string }) {
  return <SdkTooltipContent {...props} className={cn("z-50 max-w-xs rounded-md bg-foreground px-3 py-1.5 text-body-xs text-background shadow-md", className)} />;
}
