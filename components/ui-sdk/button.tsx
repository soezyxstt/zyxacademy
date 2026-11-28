"use client";

import type { ComponentProps } from "react";
import type { VariantProps } from "class-variance-authority";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { buttonVariants } from "@/components/ui/button";

/** Existing Zyx appearance with the SDK's pending, focus and activation behavior. */
export function Button({ variant, size, className, ...props }: Omit<ComponentProps<typeof SdkButton>, "className"> & VariantProps<typeof buttonVariants> & { className?: string }) {
  return <SdkButton {...props} data-variant={variant ?? "default"} data-size={size ?? "default"} className={buttonVariants({ variant, size, className })} />;
}
