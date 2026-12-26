// Roster attendance: who is offered the controls, and what staff see when a mark is refused.
// The real page, form, actions and attendance rules. The database rows, sign-in, transport, UI shells and React's action hook are stand-ins.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";
import { markCapacityControlledAttendance, undoCapacityControlledAttendance } from "../features/keystone/mutations/studioLifecycle";

const require = createRequire(import.meta.url);
const React = require("react");
const ORG = "org_1", COACH = "coach_1";
const text = (node: any): string => Array.isArray(node) ? node.map(text).join("") : node?.props ? text(typeof node.type === "function" ? node.type(node.props) : node.props.children) : typeof node === "string" || typeof node === "number" ? String(node) : "";
/** Every rendered element, with function components called. */
const nodes = (node: any): any[] => Array.isArray(node) ? node.flatMap(nodes) : !node?.props ? [] : typeof node.type === "function" ? nodes(node.type(node.props)) : [node, ...nodes(node.props.children)];
const shell = ({ title, description, summary, action, actions, main, aside, header, meta, label, children }: any) => React.createElement("div", null, header, title, description, meta, summary, action, actions, main, aside, label, children);

const manager = { canManageAllRecords: true }, desk = { canManageCheckIns: true }, coach = { isInstructor: true };

async function roster(role: Record<string, boolean>, { userId = "staff_1", memberStatus = "active", mark = null as any, reply = null as any } = {}) {
  const writes: any[] = [], reread: string[] = [], loaded = new Map<string, any>();
  const studio = { memberStatus, mark, reply };
  const start = new Date(Date.now() - 3600_000);
  const tx = {
    $executeRaw: async () => 1, $queryRaw: async () => [{ locked: true }],
    classBooking: { findFirst: async () => ({
      id: "booking_1", memberId: "member_1", status: "confirmed", member: { organizationId: ORG },
      classInstance: { organizationId: ORG, classScheduleId: "schedule_1", isCancelled: false, date: start, instructor: { isActive: true, user: { id: COACH } }, classSchedule: null },
    }) },
    member: { findFirst: async () => ({ status: studio.memberStatus }) },
    attendanceRecord: {
      findFirst: async () => studio.mark && { id: "mark_1" },
      create: async ({ data }: any) => { writes.push(data); studio.mark = data; return { id: "mark_1" }; },
      deleteMany: async () => { writes.push("undo"); studio.mark = null; return { count: 1 }; },
    },
  };
  const prisma = { $transaction: async (run: any) => run(tx) };
  const actor = { userId, organizationId: ORG, canManageAllRecords: false, isInstructor: false, ...role } as any;
  const ports: Record<string, any> = {
    "react/jsx-runtime": require("react/jsx-runtime"),
    react: { startTransition: (run: any) => run(), useActionState: (run: any, initial: any) => [initial, run, false] },
    "next/link": { __esModule: true, default: "a" },
    "next/cache": { revalidatePath: (route: string) => reread.push(route) },
    "next/navigation": { notFound: () => assert.fail("404"), redirect: (to: string) => assert.fail(`redirect ${to}`) },
    "lucide-react": new Proxy({}, { get: () => () => null }),
    "features/dashboard/components/PageContainer": { PageContainer: shell },
    "components/ui/button": { Button: ({ children, ...props }: any) => React.createElement("button", props, children) },
    "features/platform/components/platform-ui": new Proxy({ humanize: String } as any, { get: (own, name) => own[name] ?? shell }),
    "features/platform/lib/current-user": { requireDashboardUser: async () => ({ id: userId, role }) },
    "features/platform/rosters/components/CancelPastBookingDialog": { CancelPastBookingDialog: () => null },
    "features/platform/lib/studio-graphql": { studioGraphql: async (query: string, input: any) => {
      if (studio.reply) return studio.reply;
      try {
        if (query.includes("markClassAttendance(")) return { success: true, data: await markCapacityControlledAttendance(prisma, { ...input, actor }) };
        if (query.includes("undoClassAttendance(")) return { success: true, data: await undoCapacityControlledAttendance(prisma, { ...input, actor }) };
      } catch (error) { return { success: false, error: (error as Error).message }; }
      const row = { id: "booking_1", status: "confirmed", bookedAt: start.toISOString(), member: { id: "member_1", name: "Avery" }, attendance: studio.mark && { ...studio.mark, markedAt: start.toISOString() } };
      return { success: true, data: { rosterDetail: {
        id: "class_1", date: start.toISOString(), maxCapacity: 8, studioTimezone: "UTC", classSchedule: { id: "schedule_1", name: "Reformer" },
        bookingPages: { confirmed: { rows: [row], total: 1, skip: 0, pageSize: 200 } }, counts: { confirmed: 1, unmarked: studio.mark ? 0 : 1 },
      } } };
    } },
  };
  const load = (name: string): any => {
    if (loaded.has(name)) return loaded.get(name);
    const file = [".ts", ".tsx"].map((extension) => name + extension).find(existsSync);
    assert.ok(file, `no source for ${name}`);
    const out = {};
    loaded.set(name, out);
    const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), { fileName: file, compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } });
    Function("exports", "require", outputText)(out, (id: string) => {
      const local = id.startsWith("@/") ? id.slice(2) : id.startsWith(".") ? path.posix.join(path.posix.dirname(name), id) : null;
      if (Object.hasOwn(ports, local ?? id)) return ports[local ?? id];
      assert.ok(local, `no port for ${id}`);
      return load(local);
    });
    return out;
  };
  const { RosterDetailPage } = load("features/platform/rosters/screens/RosterDetailPage");
  const view = async () => nodes(await RosterDetailPage({ id: "class_1" }));
  const buttons = async () => (await view()).filter((node) => node.type === "button").map((node) => text(node).trim());
  return {
    studio, writes, reread, buttons, actions: load("features/platform/rosters/actions/rosters"),
    page: async () => text(await RosterDetailPage({ id: "class_1" })),
    form: load("features/platform/rosters/components/AttendanceForm").AttendanceForm,
  };
}
const MARKS = ["Attended", "Save late arrival", "Save no-show"];
const fields = (extra: Record<string, string> = {}) => { const form = new FormData(); for (const [key, value] of Object.entries({ bookingId: "booking_1", memberId: "member_1", classScheduleId: "schedule_1", classInstanceId: "class_1", outcome: "attended", ...extra })) form.set(key, value); return form; };

test("front desk staff see who marks attendance instead of buttons the server refuses", async () => {
  const view = await roster(desk);
  assert.deepEqual(await view.buttons(), ["All rosters", "Close class"]);
  assert.match(await view.page(), /The class instructor or a manager marks attendance\./);
  assert.match(await view.page(), /1 client is still unmarked and will be recorded as no-show/);
  assert.deepEqual(await view.actions.markRosterAttendance(fields()), { error: "Attendance management permission required." }, "the server does refuse them");
  assert.deepEqual(view.writes, []);
});

test("front desk staff do not get Undo on a marked client either", async () => {
  assert.deepEqual(await (await roster(desk, { mark: { attended: true } })).buttons(), ["All rosters", "Close class"]);
});

for (const [name, role, userId] of [["a manager", manager, "staff_1"], ["the class instructor", coach, COACH], ["an instructor who also works the desk", { ...coach, ...desk }, COACH]] as const) {
  test(`${name} keeps every attendance control, and marking and undo save`, async () => {
    const view = await roster(role, { userId });
    assert.deepEqual((await view.buttons()).filter((label) => MARKS.includes(label)), MARKS);
    assert.doesNotMatch(await view.page(), /marks attendance\./);
    assert.equal(await view.actions.markRosterAttendance(fields({ outcome: "no-show", notes: "Called in sick" })), undefined);
    assert.equal(view.writes[0].noShowReason, "Called in sick");
    assert.ok((await view.buttons()).includes("Yes, undo check-in"));
    assert.equal(await view.actions.undoRosterAttendance(fields()), undefined);
    assert.equal(view.writes[1], "undo");
  });
}

test("a refused mark returns its reason, saves nothing, and re-reads the roster", async () => {
  const view = await roster(manager, { memberStatus: "suspended" });
  assert.deepEqual(await view.actions.markRosterAttendance(fields()), { error: "Member account is not active." });
  assert.deepEqual(view.writes, []);
  assert.ok(view.reread.includes("/dashboard/platform/rosters/class_1"));
  const other = await roster(coach, { userId: "coach_2", mark: { attended: true } });
  assert.deepEqual(await other.actions.undoRosterAttendance(fields()), { error: "Attendance management permission required." });
});

test("a failed request does not claim the mark was refused or leak its cause", async () => {
  const view = await roster(manager, { reply: { success: false, error: "Request failed: ECONNRESET" } });
  assert.deepEqual(await view.actions.markRosterAttendance(fields()), { error: "Attendance was not confirmed. Check the roster before trying again." });
  assert.deepEqual(await view.actions.undoRosterAttendance(fields()), { error: "The undo was not confirmed. Check the roster before trying again." });
});
