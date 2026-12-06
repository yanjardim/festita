import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full font-semibold transition-colors",
  {
    variants: {
      variant: {
        default: "bg-[var(--secondary)] text-[var(--foreground)] border border-[var(--border)]",
        fiesta: "bg-[var(--fiesta-tint)] text-[var(--fiesta-deep)] border border-[var(--primary)]/20",
        marigold:
          "bg-[var(--accent)] text-[var(--accent-foreground)] border border-transparent shadow-xs",
        marigoldTint:
          "bg-[var(--marigold-tint)] text-[var(--marigold-ink)] border border-[var(--accent)]/40",
        going: "bg-[var(--going-tint)] text-[var(--going)] border border-[var(--going)]/25",
        outline: "border border-[var(--border)] text-[var(--foreground)] bg-[var(--card)]/95 backdrop-blur-xs",
        destructive: "bg-[var(--destructive)]/12 text-[var(--destructive)] border border-[var(--destructive)]/25",
      },
      size: {
        default: "px-2.5 py-1 text-xs leading-4",
        sm: "px-2.5 py-1 text-[11px] leading-4",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, size, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant, size }), className)} {...props} />;
}
