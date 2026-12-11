import { LayoutGrid, Wrench } from "lucide-react";
import { requireDashboardUser } from "@/features/platform/lib/current-user";
import { PageContainer } from "@/features/dashboard/components/PageContainer";
import { Button } from "@/components/ui/button";
import {
  DataTable, Disclosure, EmptyBlock, FieldInput, FormField, Notice, Panel, PanelBody, PanelHeader, PlatformBody, PlatformHeader, StatusPill, Td, Th, Tr, humanize,
} from "@/features/platform/components/platform-ui";
import { firstParam } from "@/features/platform/lib/search-params";
import { loadRooms, spotServiceAction } from "../actions/rooms";
import { RoomLayoutEditor } from "./RoomLayoutEditor";

export default async function RoomsPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireDashboardUser();
  const params = (await searchParams) ?? {};
  const notice = firstParam(params.notice, 300);
  const error = firstParam(params.error, 300);
  const allowed = Boolean(user.role?.canManageAllRecords || user.role?.canManageFacilities);
  const loaded = allowed ? await loadRooms() : null;
  const rooms: any[] = loaded?.ok ? loaded.rooms : [];
  const header = <PlatformHeader title="Rooms" description="Lay out each room’s machines as clients see them when they book, and take a machine out of service." />;
  const breadcrumbs = [{ type: "link" as const, label: "Dashboard", href: "/dashboard" }, { type: "page" as const, label: "Platform" }, { type: "page" as const, label: "Rooms" }];

  return (
    <PageContainer title="Rooms" header={header} breadcrumbs={breadcrumbs}>
      <PlatformBody>
        {!allowed ? <Notice tone="warning" title="Room permission needed">Your role cannot edit rooms. Ask an owner to turn on facility management for your role.</Notice> : null}
        {loaded && !loaded.ok ? <Notice tone="danger" role="alert">{loaded.error}</Notice> : null}
        {notice ? <Notice tone="positive" role="status">{notice}</Notice> : null}
        {error ? <Notice tone="danger" role="alert">{error}</Notice> : null}
        {loaded?.ok && !rooms.length ? <Panel><EmptyBlock icon={LayoutGrid} title="No rooms yet" description="Rooms are created with each location in Scheduling." /></Panel> : null}
        {rooms.map((room) => (
          <Panel key={room.id}>
            <PanelHeader icon={LayoutGrid} title={room.name} count={room.spots.length} description={`${room.location?.name ?? "No location"}${room.isActive ? "" : " · closed"}`} />
            <PanelBody className="space-y-6">
              <RoomLayoutEditor room={room} />
              {room.spots.length ? (
                <Disclosure summary={<span className="inline-flex items-center gap-1.5"><Wrench className="size-3.5" aria-hidden /> Machines and service state</span>}>
                  <DataTable label={`Machines in ${room.name}`}>
                    <thead><Tr><Th>Machine</Th><Th>Apparatus</Th><Th>State</Th><Th>Action</Th></Tr></thead>
                    <tbody>
                      {room.spots.map((spot: any) => (
                        <Tr key={spot.id}>
                          <Td>{spot.label}</Td>
                          <Td>{humanize(spot.apparatus)}</Td>
                          <Td><StatusPill tone={spot.inService ? "positive" : "warning"}>{spot.inService ? "In service" : `Out of service${spot.outOfServiceUntil ? ` until ${new Date(spot.outOfServiceUntil).toISOString().slice(0, 10)}` : ""}`}</StatusPill>{!spot.inService && spot.notes ? <span className="block text-xs text-muted-foreground">{spot.notes}</span> : null}</Td>
                          <Td>
                            {spot.inService ? (
                              <Disclosure summary="Take out of service">
                                <form action={spotServiceAction} className="grid gap-2">
                                  <input type="hidden" name="spotId" value={spot.id} /><input type="hidden" name="outOfService" value="true" />
                                  <FormField label="Back in service on" optional hint="Leave empty until you bring it back."><FieldInput name="until" type="date" /></FormField>
                                  <FormField label="Note" optional><FieldInput name="notes" maxLength={500} placeholder="Broken spring, waiting for part" /></FormField>
                                  <p className="text-xs text-muted-foreground">Clients booked on this machine are moved to a free one where there is one.</p>
                                  <Button type="submit" size="sm" variant="outline">Take out of service</Button>
                                </form>
                              </Disclosure>
                            ) : (
                              <form action={spotServiceAction}>
                                <input type="hidden" name="spotId" value={spot.id} /><input type="hidden" name="outOfService" value="false" />
                                <Button type="submit" size="sm" variant="outline">Back in service</Button>
                              </form>
                            )}
                          </Td>
                        </Tr>
                      ))}
                    </tbody>
                  </DataTable>
                </Disclosure>
              ) : null}
            </PanelBody>
          </Panel>
        ))}
      </PlatformBody>
    </PageContainer>
  );
}
