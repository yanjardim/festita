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
    <div
      className={cn("relative -mx-4 my-4 flex items-center sm:-mx-5", className)}
      aria-hidden="true"
    >
      <div className="-ml-2.5 h-5 w-5 shrink-0 rounded-full border border-[var(--border)] bg-[var(--background)]" />
      <div className="festita-perforation flex-1" />
      <div className="-mr-2.5 h-5 w-5 shrink-0 rounded-full border border-[var(--border)] bg-[var(--background)]" />
    </div>
  );
}
