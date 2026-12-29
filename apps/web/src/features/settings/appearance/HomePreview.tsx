// Home in Appearance's preview, small: the picture behind all of it, the assistant with her message box over the
// projects, and cards whose colours carry the theme and the accent.
import type { Workspace } from "@workstation/protocol";
import { cn, StatusIcon } from "@workstation/ui";
import { FolderIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Avatar } from "@/components/faces/Avatar.tsx";
import { useHome } from "@/features/pages/home/home.ts";
import { Scene } from "@/features/pages/home/Scene.tsx";

export function HomePreview({
  profile,
}: {
  profile: Workspace["profile"] | undefined;
}) {
  const { scene } = useHome();
  return (
    <div className="relative min-w-0 flex-1 bg-background">
      {scene === "none" ? null : (
        <div className="absolute inset-0">
          <Scene scene={scene} />
        </div>
      )}
      <div className="relative grid h-full content-start gap-3 overflow-y-auto p-4 @md:grid-cols-2">
        <div className="flex min-w-0 flex-col items-center gap-2 pt-3 text-xs">
          {profile === undefined ? null : (
            <Avatar
              avatar={profile.avatar}
              color={profile.color}
              className="size-12"
            />
          )}
          <span className="text-center text-base font-semibold tracking-tight">
            Start with Website
          </span>
          <div className="flex h-9 w-full max-w-64 items-center rounded-xl bg-background px-3 text-muted-foreground shadow-sm ring-1 ring-foreground/10">
            <span className="truncate">Ask {profile?.name ?? "Athena"}…</span>
          </div>
          <div className="mt-2 w-full">
            {["Website", "Garden", "Notes"].map((name, index) => (
              <Row key={name}>
                <FolderIcon
                  className={cn(
                    "size-3.5",
                    index === 0 ? "text-primary" : "text-muted-foreground",
                  )}
                />
                <span className="min-w-0 flex-1 truncate">{name}</span>
                {index === 0 ? <StatusIcon status="waiting" dot /> : null}
              </Row>
            ))}
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <Card title="Needs you">
            <Row>
              <StatusIcon status="waiting" />
              <span className="min-w-0 flex-1 truncate">
                Which opening is better?
              </span>
              <span className="rounded-md bg-primary px-2 py-0.5 font-medium text-primary-foreground">
                Answer
              </span>
            </Row>
            <Row>
              <StatusIcon status="failed" />
              <span className="truncate">Faster settings</span>
            </Row>
          </Card>
          <Card title="Coming up">
            <Row>
              <span className="text-muted-foreground">9:00</span>
              <span className="truncate">
                Morning summary,{" "}
                <span className="text-primary underline underline-offset-2">
                  scheduled
                </span>
              </span>
            </Row>
          </Card>
          <Card title="Working now">
            <Row>
              <StatusIcon status="working" />
              <span className="truncate">Fix the export button</span>
            </Row>
            <Row>
              <StatusIcon status="done" />
              <span className="truncate">Safari export fallback</span>
            </Row>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl bg-card/95 p-3 text-xs">
      <span className="pb-1 font-medium">{title}</span>
      {children}
    </div>
  );
}

function Row({ children }: { children: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-2 py-0.5">{children}</span>
  );
}
