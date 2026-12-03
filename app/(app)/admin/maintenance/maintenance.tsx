"use client";

import { SaveIcon, Trash2Icon } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { AdminError } from "@/components/admin/admin-error";
import { message } from "@/components/admin/use-admin-data";
import { PageTitle } from "@/components/analyze/file-picker";
import { MAINTENANCE_CHANGED, formatWhen, formatWindow } from "@/components/maintenance-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { api, type Maintenance } from "@/lib/api";

const MAX_MESSAGE = 1000;

const PHASES: Record<Maintenance["phase"], string> = {
  scheduled: "scheduled",
  active: "in progress",
  over: "over – no longer shown",
};

// <input type="datetime-local"> works in the browser's time zone without one
// in its value: "2026-12-05T18:00".
function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function nextFullHour(): Date {
  const date = new Date();
  date.setMinutes(0, 0, 0);
  date.setHours(date.getHours() + 1);
  return date;
}

const loadMaintenance = api.admin.maintenance;

// The one announced maintenance, shared with the Streamlit app
// (Maintenance task) and /api/v1. Stored in UTC, entered and shown here in
// the browser's time zone.
export function MaintenanceAdmin() {
  // not useAdminData: there "nothing stored" (null) looks like "still loading"
  const [state, setState] = useState<{ loaded: boolean; data: Maintenance | null; error: unknown }>({
    loaded: false,
    data: null,
    error: null,
  });
  const reload = useCallback(async () => {
    try {
      const data = await loadMaintenance();
      setState({ loaded: true, data, error: null });
    } catch (error) {
      setState((current) => ({ ...current, loaded: true, error }));
    }
  }, []);
  useEffect(() => {
    // initial load; state updates happen after the request resolves
    void reload();
  }, [reload]);
  const { loaded, data, error } = state;
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    try {
      await action();
      window.dispatchEvent(new Event(MAINTENANCE_CHANGED));
      toast.success(success);
      await reload();
    } catch (err) {
      toast.error(message(err));
    } finally {
      setBusy(false);
    }
  }

  if (error && !data) return <AdminError error={error} />;

  return (
    <div className="space-y-6">
      <PageTitle
        title="Maintenance"
        description="Announce a maintenance to all users of the web frontend and the Streamlit app"
      />
      {!loaded ? (
        <Skeleton className="h-64 w-full max-w-2xl" />
      ) : (
        <MaintenanceForm
          // fresh form state after every change
          key={data ? `${data.updated_at}${data.start}${data.end}` : "none"}
          stored={data}
          busy={busy}
          onSave={(input) => run(() => api.admin.setMaintenance(input), "Maintenance saved")}
          onDelete={() => run(api.admin.deleteMaintenance, "Maintenance deleted")}
        />
      )}
    </div>
  );
}

function MaintenanceForm({
  stored,
  busy,
  onSave,
  onDelete,
}: {
  stored: Maintenance | null;
  busy: boolean;
  onSave: (input: { message: string; start: string; end: string; block_logins: boolean }) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const defaultStart = stored ? new Date(stored.start) : nextFullHour();
  const defaultEnd = stored ? new Date(stored.end) : new Date(defaultStart.getTime() + 3_600_000);
  const [text, setText] = useState(stored?.message ?? "");
  const [start, setStart] = useState(toLocalInput(defaultStart));
  const [end, setEnd] = useState(toLocalInput(defaultEnd));
  const [blockLogins, setBlockLogins] = useState(stored?.block_logins ?? false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // the values carry no time zone: the browser reads them as local time
    void onSave({
      message: text,
      start: new Date(start).toISOString(),
      end: new Date(end).toISOString(),
      block_logins: blockLogins,
    });
  }

  return (
    <Card className="max-w-2xl" data-testid="maintenance-admin">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {stored ? "Current maintenance" : "No maintenance announced"}
          {stored && (
            <Badge variant={stored.phase === "over" ? "secondary" : "default"} data-testid="maintenance-phase">
              {PHASES[stored.phase]}
            </Badge>
          )}
        </CardTitle>
        <CardDescription>
          {stored ? (
            <>
              {formatWindow(stored.start, stored.end)}
              {stored.updated_at && (
                <>
                  {" "}
                  · last changed by {stored.updated_by || "unknown"} on {formatWhen(stored.updated_at)}
                </>
              )}
            </>
          ) : (
            "The notice shows from saving until the end of the maintenance, on the login page, too. Users who are logged in already keep working."
          )}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="maintenance-message">Message</Label>
            <Textarea
              id="maintenance-message"
              required
              maxLength={MAX_MESSAGE}
              placeholder="e.g. Update of the analyzer and the server OS."
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="maintenance-start">Start</Label>
              <Input
                id="maintenance-start"
                type="datetime-local"
                required
                value={start}
                onChange={(event) => setStart(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="maintenance-end">End</Label>
              <Input
                id="maintenance-end"
                type="datetime-local"
                required
                min={start}
                value={end}
                onChange={(event) => setEnd(event.target.value)}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">Times in your time zone: {zone}</p>
          <label className="flex items-center gap-2 text-sm">
            <input
              id="maintenance-block"
              type="checkbox"
              checked={blockLogins}
              onChange={(event) => setBlockLogins(event.target.checked)}
            />
            Block logins of users who are not admins during the maintenance
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={busy}>
              <SaveIcon /> Save maintenance
            </Button>
            {stored &&
              (confirmDelete ? (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={busy}
                  onClick={() => void onDelete()}
                  data-testid="confirm-delete-maintenance"
                >
                  <Trash2Icon /> Really delete
                </Button>
              ) : (
                <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setConfirmDelete(true)}>
                  <Trash2Icon /> Delete maintenance
                </Button>
              ))}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
