"use client";
import { ScrollBox } from "@/components/shared/scroll-box";
import { TablePagination } from "@/components/shared/table-pagination";
import { useState } from "react";
import { useGetOrderActivityQuery } from "@/redux/features/production/productionApi";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { History, ArrowRight, Users, Search, X } from "lucide-react";
const labels: Record<string, string> = {
  taken: "Images taken",
  held: "Work paused",
  resumed: "Work resumed",
  released: "Images made available",
  submitted: "Work submitted",
  supervisor_submitted: "Work submitted by supervisor",
  reassigned: "Work transferred",
  revision_requested: "Sent back for changes",
  approved: "Images approved",
  locks_repaired: "Work status refreshed",
};
export function ProductionActivity({
  orderId,
  initialImageName = "",
}: {
  orderId: string;
  initialImageName?: string;
}) {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [imageName, setImageName] = useState(initialImageName);
  const {
    currentData: data,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useGetOrderActivityQuery(
    { orderId, page, limit, imageName: imageName || undefined },
    { pollingInterval: 15000 },
  );
  const result = data?.data;
  return (
    <section className="space-y-5" aria-label="Order work history">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 font-semibold">
            <History className="size-4" /> Work history
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            A simple record of who worked on these images and what happened next.
          </p>
        </div>
        <Badge variant="secondary">
          <Users className="mr-1 size-3" />
          {result?.contributorCount ?? "—"} contributors
        </Badge>
      </div>
      <div className="min-w-0 rounded-lg border bg-muted/20 p-3">
        <Label htmlFor="activity-image-filter" className="text-sm">
          Filter by image filename
        </Label>
        <div className="relative mt-2 min-w-0">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="activity-image-filter"
            type="text"
            aria-label="Filter history by exact image filename"
            placeholder="e.g. SPD1308.jpg"
            value={imageName}
            className="h-10 min-w-0 pr-10 pl-9"
            onChange={(e) => {
              setImageName(e.target.value);
              setPage(1);
            }}
          />
          {imageName && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="absolute right-1 top-1/2 size-8 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-label="Clear image filename filter"
              onClick={() => {
                setImageName("");
                setPage(1);
              }}
            >
              <X className="size-4" />
            </Button>
          )}
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground">
          Search the exact filename to see only the activity for that image.
        </p>
      </div>
      {isLoading || (isFetching && !data) ? (
        <Skeleton className="h-32" />
      ) : isError ? (
        <Button variant="outline" onClick={() => refetch()}>
          We could not load this order&apos;s history. Tap to try again
        </Button>
      ) : !result?.events.length ? (
        <div className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
          No recorded events match. Detailed activity is recorded from this
          update onward; earlier work remains in the legacy timeline.
        </div>
      ) : (
        <ol className="space-y-0">
          {result.events.map((event) => {
            const sortedImageNames = [...event.imageNames].sort((a, b) =>
              a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }),
            );
            const visibleImageNames = imageName.trim()
              ? sortedImageNames.filter((name) =>
                  name.toLowerCase().includes(imageName.trim().toLowerCase()),
                )
              : sortedImageNames;

            return (
              <li
                key={event._id}
                className="relative border-l-2 border-border pb-6 pl-5 last:pb-0"
              >
              <span className="absolute -left-[5px] top-1.5 size-2 rounded-full bg-primary" />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">
                  {labels[event.action] || event.action}
                </p>
                <time className="text-xs text-muted-foreground">
                  {new Date(event.createdAt).toLocaleString("en-GB", {
                    timeZone: "Asia/Dhaka",
                  })}
                </time>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                {visibleImageNames.length} image{visibleImageNames.length === 1 ? "" : "s"} · by {event.actorId?.name || "Recorded user"}
              </p>
              {(event.fromStaffId || event.toStaffId) && (
                <p className="mt-2 flex items-center gap-2 text-sm">
                  {event.fromStaffId?.userId?.name ||
                    event.fromStaffId?.staffId ||
                    "Available"}
                  <ArrowRight className="size-3" />
                  {event.toStaffId?.userId?.name ||
                    event.toStaffId?.staffId ||
                    (event.action === "released"
                      ? "Available to take"
                      : labels[event.action])}
                </p>
              )}
              {!!event.completedSteps.length && (
                <p className="mt-2 text-sm">
                  Completed steps: {event.completedSteps.join(", ")}
                </p>
              )}
              {typeof event.note === "string" &&
                event.note.trim() &&
                !["true", "false"].includes(event.note.trim().toLowerCase()) && (
                <p className="mt-2 rounded-md bg-muted p-3 text-sm whitespace-pre-wrap">
                  {event.note}
                </p>
              )}
              <details className="mt-2 text-xs">
                <summary className="cursor-pointer text-muted-foreground">
                  View image names
                </summary>
                <ScrollBox maxHeight="8rem" className="mt-2">
                  <p className="break-all">{visibleImageNames.join(", ")}</p>
                </ScrollBox>
              </details>
              </li>
            );
          })}
        </ol>
      )}
      {result && (
        <TablePagination
          page={result.page}
          limit={limit}
          total={result.total}
          onPageChange={setPage}
          onLimitChange={setLimit}
          isFetching={isFetching}
        />
      )}
    </section>
  );
}
