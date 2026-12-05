import * as React from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--card)] text-[var(--card-foreground)] shadow-[var(--shadow-card)]",
        className,
      )}
      {...props}
    />
  );
}

export function TicketCard({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("festita-ticket overflow-hidden", className)} {...props} />;
}

export function TicketDivider({ className }: { className?: string }) {
  return (
    <div className={cn("relative my-4 flex items-center", className)} aria-hidden="true">
      <div className="-ml-5 h-5 w-5 rounded-full border-r border-[var(--border)] bg-[var(--background)]" />
      <div className="festita-perforation flex-1" />
      <div className="-mr-5 h-5 w-5 rounded-full border-l border-[var(--border)] bg-[var(--background)]" />
    </div>
  );
}
