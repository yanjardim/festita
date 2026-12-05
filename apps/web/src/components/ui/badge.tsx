import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold transition-colors",
  {
    variants: {
      variant: {
        default: "bg-[var(--secondary)] text-[var(--foreground)] border border-[var(--border)]",
        fiesta: "bg-[var(--fiesta-tint)] text-[var(--fiesta-deep)] border border-[var(--primary)]/20",
        marigold: "bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs",
        going: "bg-[var(--going-tint)] text-[var(--going)] border border-[var(--going)]/25",
        outline: "border border-[var(--border)] text-[var(--foreground)] bg-[var(--card)]/95 backdrop-blur-xs",
        destructive: "bg-[var(--destructive)]/12 text-[var(--destructive)] border border-[var(--destructive)]/25",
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
