import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatEventDateShort(iso: string): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(date);
}

export function formatEventTime(iso: string): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function formatEventRange(startsAt: string, endsAt: string | null): string {
  const startDate = formatEventDateShort(startsAt);
  const startTime = formatEventTime(startsAt);
  if (!endsAt) return `${startDate} at ${startTime}`;
  const endTime = formatEventTime(endsAt);
  return `${startDate}, ${startTime}–${endTime}`;
}

export function isHappeningTonight(iso: string): boolean {
  const now = new Date();
  const target = new Date(iso);
  const diffHours = (target.getTime() - now.getTime()) / (1000 * 60 * 60);
  return diffHours >= -3 && diffHours <= 18 && target.getDate() === now.getDate();
}

export function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}
