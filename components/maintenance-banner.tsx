"use client";

import { ConstructionIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { api, type Maintenance } from "@/lib/api";
import { cn } from "@/lib/utils";

// Sent by Admin > Maintenance after a change, so the banner follows at once.
export const MAINTENANCE_CHANGED = "sar:maintenance-changed";

// The phase can change while a page stays open (start or end reached).
const POLL_MS = 60_000;

const WHEN = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZoneName: "short",
});
const TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZoneName: "short" });
const DAY = new Intl.DateTimeFormat("en-GB", { year: "numeric", month: "2-digit", day: "2-digit" });

// A UTC timestamp of the API in the browser's time zone, with the zone name.
export function formatWhen(iso: string): string {
  return WHEN.format(new Date(iso));
}

export function formatWindow(start: string, end: string): string {
  const sameDay = DAY.format(new Date(start)) === DAY.format(new Date(end));
  return `${formatWhen(start)} – ${sameDay ? TIME.format(new Date(end)) : formatWhen(end)}`;
}

// The maintenance an admin announced (here or in the Streamlit app): from the
// moment it is saved until its end, on every page and on login/signup.
export function MaintenanceBanner({ className }: { className?: string }) {
  const [maintenance, setMaintenance] = useState<Maintenance | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .maintenance()
        .then((value) => alive && setMaintenance(value))
        .catch(() => undefined); // the notice must never break a page
    void load();
    const timer = window.setInterval(load, POLL_MS);
    window.addEventListener(MAINTENANCE_CHANGED, load);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener(MAINTENANCE_CHANGED, load);
    };
  }, []);

  if (!maintenance || maintenance.phase === "over") return null;
  const active = maintenance.phase === "active";
  return (
    <Alert
      className={cn("border-amber-500/50 bg-amber-50 text-amber-950 dark:bg-amber-950/40 dark:text-amber-100", className)}
      data-testid="maintenance-banner"
      data-phase={maintenance.phase}
    >
      <ConstructionIcon />
      <AlertTitle>
        {active
          ? `Maintenance in progress until ${formatWhen(maintenance.end)}`
          : `Scheduled maintenance: ${formatWindow(maintenance.start, maintenance.end)}`}
      </AlertTitle>
      <AlertDescription className="text-current">
        {maintenance.block_logins && (
          <p className="font-medium">
            {active ? "Logins are disabled." : "Logins will be disabled during the maintenance."}
          </p>
        )}
        <p className="whitespace-pre-line">{maintenance.message}</p>
      </AlertDescription>
    </Alert>
  );
}

// A login or signup the API refused with 503 because of a maintenance: the
// message with the planned end in the browser's time zone (the API's own
// detail names it in UTC and is the fallback).
export async function explainRefusal(detail: string | undefined): Promise<string> {
  const maintenance = await api.maintenance().catch(() => null);
  if (!maintenance?.logins_blocked) return detail ?? "Login is disabled during the maintenance";
  return `Login is disabled during the maintenance. It is planned to end on ${formatWhen(maintenance.end)}. ${maintenance.message}`;
}
