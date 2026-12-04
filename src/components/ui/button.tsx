"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  [
    "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[8px] text-[13px] font-medium select-none cursor-pointer",
    "focus-ring [&_svg]:shrink-0",
    "disabled:pointer-events-none disabled:opacity-50 disabled:shadow-none",
  ].join(" "),
  {
    variants: {
      variant: {
        default: "brand-gradient text-white",
        secondary: "bg-surface-3 text-foreground hover:bg-surface-4",
        outline: "border border-border bg-surface text-foreground hover:border-border-strong hover:bg-surface-3",
        ghost: "text-muted hover:text-foreground hover:bg-surface-3",
        danger: "border border-danger/20 bg-danger-soft text-danger hover:border-danger/40",
        success: "border border-success/20 bg-success-soft text-success hover:border-success/40",
      },
      size: {
        default: "h-9 px-4",
        sm: "h-8 px-3 text-[12.5px] rounded-[7px]",
        lg: "h-10 px-5 text-[14px] rounded-[9px]",
        icon: "h-9 w-9",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  }
);

export { buttonVariants };

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, loading, disabled, children, ...props }, ref) => (
    <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} disabled={disabled || loading} {...props}>
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  )
);
Button.displayName = "Button";
