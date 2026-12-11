"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { saveRoomLayoutAction, type LayoutSpot } from "../actions/rooms";

const APPARATUS = ["reformer", "tower", "chair", "cadillac", "barrel", "mat", "other"];
type Tool = "machine" | "teacher" | "door" | "erase";
type Point = { x: number; y: number } | null;

/** Click a cell to place or remove a machine; numbers follow reading order unless set by hand. */
export function RoomLayoutEditor({ room }: { room: { id: string; name: string; layout: { width: number; height: number; instructor: Point; door: Point }; spots: Array<LayoutSpot & { id: string; inService: boolean }> } }) {
  const [width, setWidth] = useState(room.layout.width);
  const [height, setHeight] = useState(room.layout.height);
  const [teacher, setTeacher] = useState<Point>(room.layout.instructor);
  const [door, setDoor] = useState<Point>(room.layout.door);
  const [spots, setSpots] = useState<LayoutSpot[]>(room.spots.map(({ id, number, label, apparatus, x, y }) => ({ id, number, label, apparatus, x, y })));
  const [tool, setTool] = useState<Tool>("machine");
  const [apparatus, setApparatus] = useState("reformer");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const at = (x: number, y: number) => spots.find((spot) => spot.x === x && spot.y === y);

  const click = (x: number, y: number) => {
    setMessage(null);
    const existing = at(x, y);
    if (tool === "teacher") { if (!existing) setTeacher(teacher?.x === x && teacher?.y === y ? null : { x, y }); return; }
    if (tool === "door") { if (!existing) setDoor(door?.x === x && door?.y === y ? null : { x, y }); return; }
    if (tool === "erase" || existing) { setSpots(spots.filter((spot) => spot !== existing)); return; }
    if (teacher?.x === x && teacher?.y === y) setTeacher(null);
    if (door?.x === x && door?.y === y) setDoor(null);
    const number = Math.max(0, ...spots.map((spot) => spot.number)) + 1;
    setSpots([...spots, { number, label: null, apparatus, x, y }]);
  };

  const save = () => startTransition(async () => {
    const inside = spots.filter((spot) => spot.x < width && spot.y < height);
    const result = await saveRoomLayoutAction(room.id, { width, height, instructor: teacher && teacher.x < width && teacher.y < height ? teacher : null, door: door && door.x < width && door.y < height ? door : null }, inside);
    setMessage(result.ok ? { ok: true, text: "Room saved." } : { ok: false, text: result.error });
    if (result.ok) router.refresh();
  });

  const size = (value: string, max: number) => Math.min(Math.max(Number.parseInt(value, 10) || 1, 1), max);
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end gap-3 text-sm">
        <label className="grid gap-1">Columns<input className="h-9 w-20 rounded-md border bg-background px-2" type="number" min={1} max={20} value={width} onChange={(event) => setWidth(size(event.target.value, 20))} /></label>
        <label className="grid gap-1">Rows<input className="h-9 w-20 rounded-md border bg-background px-2" type="number" min={1} max={20} value={height} onChange={(event) => setHeight(size(event.target.value, 20))} /></label>
        <label className="grid gap-1">Click places
          <select className="h-9 rounded-md border bg-background px-2" value={tool} onChange={(event) => setTool(event.target.value as Tool)}>
            <option value="machine">Machine</option><option value="teacher">Teacher position</option><option value="door">Door</option><option value="erase">Remove</option>
          </select>
        </label>
        {tool === "machine" ? (
          <label className="grid gap-1">Apparatus
            <select className="h-9 rounded-md border bg-background px-2 capitalize" value={apparatus} onChange={(event) => setApparatus(event.target.value)}>
              {APPARATUS.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
        ) : null}
      </div>
      <div className="grid gap-1.5 rounded-lg border bg-muted/30 p-3" style={{ gridTemplateColumns: `repeat(${width}, minmax(0, 3.25rem))` }} role="group" aria-label={`Floor plan of ${room.name}`}>
        {Array.from({ length: height }).flatMap((_, y) => Array.from({ length: width }).map((__, x) => {
          const spot = at(x, y);
          const mark = teacher?.x === x && teacher?.y === y ? "Teacher" : door?.x === x && door?.y === y ? "Door" : "";
          return (
            <button key={`${x}:${y}`} type="button" onClick={() => click(x, y)} aria-label={spot ? `Machine ${spot.number}, ${spot.apparatus}. Click to remove` : mark ? `${mark}. Click to clear` : `Empty cell, column ${x + 1} row ${y + 1}`}
              className={`grid aspect-square place-items-center rounded-md border text-xs font-semibold tabular-nums ${spot ? "border-foreground bg-background" : mark ? "border-dashed bg-background text-[10px] uppercase text-muted-foreground" : "border-dashed border-muted-foreground/30 text-transparent hover:border-muted-foreground"}`}>
              {spot ? <span className="grid leading-tight"><span>{spot.number}</span><span className="text-[9px] font-normal capitalize text-muted-foreground">{spot.apparatus.slice(0, 4)}</span></span> : mark || "+"}
            </button>
          );
        }))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{spots.filter((spot) => spot.x < width && spot.y < height).length} machines. A machine with upcoming bookings can’t be removed; mark it out of service instead.</p>
        <Button type="button" onClick={save} disabled={pending}>{pending ? "Saving…" : "Save room"}</Button>
      </div>
      {message ? <p role={message.ok ? "status" : "alert"} className={`text-sm ${message.ok ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400"}`}>{message.text}</p> : null}
    </div>
  );
}
