"use client";

import { RefreshCwIcon } from "lucide-react";
import { useEffect, useMemo } from "react";
import { AdminError } from "@/components/admin/admin-error";
import { useAdminData } from "@/components/admin/use-admin-data";
import { PageTitle } from "@/components/analyze/file-picker";
import { formatWhen } from "@/components/maintenance-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type ActiveSession } from "@/lib/api";

const REFRESH_MS = 60_000;

const SOURCES: Record<ActiveSession["source"], string> = {
  streamlit: "Streamlit app",
  web: "Web frontend",
};

const loadSessions = api.admin.sessions;

// Who is logged in right now, in this frontend and in the Streamlit app
// (shared state, sarfile_analyzer_ng's presence.py). Neither notices a
// closed browser tab, so a session counts while it was active within the
// last `minutes`.
export function ActiveSessionsAdmin() {
  const { data, error, reload } = useAdminData(loadSessions);

  useEffect(() => {
    const timer = window.setInterval(() => void reload(), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [reload]);

  const users = useMemo(() => new Set(data?.sessions.map((s) => s.username)).size, [data]);

  return (
    <div className="space-y-6">
      <PageTitle title="Active Sessions" description="Who is logged in right now" />
      <Card data-testid="active-sessions">
        <CardHeader>
          <CardTitle>Logged in right now</CardTitle>
          <CardDescription>
            Users of this frontend and of the Streamlit app who were active within the last{" "}
            {data ? data.minutes : "…"} minutes and did not log out. A closed browser tab is not
            noticed, so a session drops out of the list that long after its last activity; last
            activity is accurate to about a minute. The time span is set in Settings.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? <AdminError error={error} /> : null}
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm" data-testid="active-sessions-summary">
              {data ? `${users} user(s), ${data.sessions.length} session(s)` : "…"}
            </span>
            <Button variant="outline" size="sm" className="ml-auto" onClick={() => void reload()}>
              <RefreshCwIcon /> Refresh
            </Button>
          </div>
          {!data ? (
            error == null && <Skeleton className="h-32 w-full" />
          ) : data.sessions.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nobody is logged in right now.</p>
          ) : (
            <div className="max-h-[480px] overflow-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>User</TableHead>
                    <TableHead>Interface</TableHead>
                    <TableHead>Logged in since</TableHead>
                    <TableHead>Last activity</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.sessions.map((session, index) => (
                    <TableRow key={index} data-testid="session-row" data-user={session.username}>
                      <TableCell>{session.username}</TableCell>
                      <TableCell>
                        <Badge variant={session.source === "web" ? "secondary" : "outline"}>
                          {SOURCES[session.source] ?? session.source}
                        </Badge>
                      </TableCell>
                      <TableCell>{formatWhen(session.login_at)}</TableCell>
                      <TableCell>{formatWhen(session.last_seen)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
