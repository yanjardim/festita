import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-[var(--radius-control)] px-2.5 py-1 text-xs font-semibold transition-colors",
  {
    variants: {
      variant: {
        default: "bg-[var(--secondary)] text-[var(--foreground)] border border-[var(--border)]",
        fiesta: "bg-[var(--fiesta-tint)] text-[var(--fiesta-deep)] border border-[var(--primary)]/25",
        marigold: "bg-[var(--accent)] text-[var(--accent-foreground)] border border-[var(--border-strong)]",
        going: "bg-[var(--going-tint)] text-[var(--going)] border border-[var(--going)]/30",
        outline: "border border-[var(--border-strong)] text-[var(--foreground)] bg-[var(--card)]",
        destructive: "bg-[var(--destructive)]/15 text-[var(--destructive)] border border-[var(--destructive)]/30",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
