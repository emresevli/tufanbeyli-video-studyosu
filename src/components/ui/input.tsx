import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type, ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(
        "flex h-10 w-full rounded-[8px] border border-border bg-surface px-3.5 py-1 text-[13px] text-foreground placeholder:text-muted-2",
        "hover:border-border-strong",
        "focus:border-primary focus:outline-none focus:ring-3 focus:ring-primary/15",
        "disabled:cursor-not-allowed disabled:opacity-60 disabled:bg-surface-2",
        "aria-[invalid=true]:border-danger aria-[invalid=true]:ring-danger/15",
        className
      )}
      {...props}
    />
  )
);
Input.displayName = "Input";
