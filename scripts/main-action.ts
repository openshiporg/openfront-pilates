/**
 * The studio's main money workflow, end to end over the public GraphQL endpoint, as the people who
 * really do each step: a visitor, three clients and the owner at the front desk. Nothing is written
 * to the database directly. Run it against a deployment that has been through onboarding:
 *
 *   PILATES_URL=https://<site> PILATES_STAFF_EMAIL=<owner email> PILATES_STAFF_PASSWORD=<password> \
 *     npx tsx scripts/main-action.ts
 *
 * Optional: PILATES_CLASS_LEAD_MINUTES (default 10), PILATES_PAY_WAIT_MINUTES (default 15).
 *
 * What it does:
 *   1. A visitor reads the prices and the timetable.
 *   2. Client A creates an account, buys a class pack by card, picks a machine and attends.
 *   3. Client B buys an unlimited membership at the desk, books and does not turn up.
 *   4. Client C buys a pack at the desk, books, moves machine and cancels inside the late window.
 *   5. Staff close the class: no-show fee, instructor pay line. The fee blocks client B from booking
 *      until the desk takes payment for it.
 *   6. Staff open, lock, pay and export the pay run.
 *
 * The card step opens the payment provider's hosted checkout. The script prints the address and
 * waits until a person pays there (card 4242 4242 4242 4242 on a deployment that uses the
 * provider's test keys); the hosted page checks for a human, so the script does not fill it in.
 * When the site has no card payments, or with PILATES_PACK_AT_DESK=1, client A buys at the desk
 * instead and the output says so.
 * Each run creates new records and prints their ids.
 */
import { randomUUID } from "node:crypto";

const BASE = (process.env.PILATES_URL ?? "").replace(/\/$/, "");
const STAFF_EMAIL = process.env.PILATES_STAFF_EMAIL ?? "";
const STAFF_PASSWORD = process.env.PILATES_STAFF_PASSWORD ?? "";
if (!BASE || !STAFF_EMAIL || !STAFF_PASSWORD) throw new Error("Set PILATES_URL, PILATES_STAFF_EMAIL and PILATES_STAFF_PASSWORD.");
const PAY_WAIT_MINUTES = Math.min(Number(process.env.PILATES_PAY_WAIT_MINUTES) || 15, 60);
// The class added for this run starts this many minutes from now; the card payment has to fit before it.
const PACK_AT_DESK = process.env.PILATES_PACK_AT_DESK === "1";
const CLASS_LEAD_MINUTES = Number(process.env.PILATES_CLASS_LEAD_MINUTES) || 10;

const run = randomUUID().slice(0, 8);
const key = (what: string) => `${what}:${randomUUID()}`;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const note = (step: string, detail: string) => console.log(`✓ ${step}: ${detail}`);
const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

class Client {
  cookie = "";
  constructor(public who: string) {}
  /** One request. A dropped database connection reads as a server error and is tried again. */
  async gql<T = any>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
      let message = "";
      let body: any = null;
      try {
        const res = await fetch(`${BASE}/api/graphql`, { method: "POST", headers: { "content-type": "application/json", ...(this.cookie ? { cookie: this.cookie } : {}) }, body: JSON.stringify({ query, variables }) });
        for (const c of res.headers.getSetCookie?.() ?? []) {
          const [pair] = c.split(";");
          const name = pair.split("=")[0];
          this.cookie = [...this.cookie.split("; ").filter((x) => x && !x.startsWith(`${name}=`)), pair].join("; ");
        }
        body = await res.json().catch(() => ({ errors: [{ message: `HTTP ${res.status}` }] }));
        message = body.errors?.length ? body.errors.map((e: any) => e.message).join("; ") : "";
      } catch (error) {
        message = `HTTP 599 ${(error as Error).message}`;
      }
      const dropped = /database server|connection pool|closed the connection|expired transaction|Transaction not found|Transaction API error|HTTP 5\d\d/i.test(message);
      if (dropped && attempt < 5) { await sleep(3000); continue; }
      if (message) throw new Error(`${this.who}: ${message}`);
      return body.data as T;
    }
  }
  async refused(query: string, variables: Record<string, unknown>, pattern: RegExp) {
    try { await this.gql(query, variables); } catch (error) {
      if (pattern.test((error as Error).message)) return (error as Error).message.replace(`${this.who}: `, "");
      throw error;
    }
    throw new Error(`${this.who}: expected a refusal matching ${pattern}`);
  }
  async signIn(email: string, password: string) {
    const d = await this.gql(`mutation($e: String!, $p: String!) { authenticateUserWithPassword(email: $e, password: $p) { ... on UserAuthenticationWithPasswordSuccess { item { id } } ... on UserAuthenticationWithPasswordFailure { message } } }`, { e: email, p: password });
    const r = d.authenticateUserWithPassword;
    if (!r?.item) throw new Error(`${this.who}: sign-in failed for ${email}: ${r?.message ?? ""}`);
    return r.item.id as string;
  }
}

const BOOK = `mutation($c: ID!, $s: ID, $k: String) { bookClass(classInstanceId: $c, spotId: $s, idempotencyKey: $k) { bookingId status spot { id label } creditsRemaining } }`;
const AVAILABILITY = `query($c: ID!) { classAvailability(classInstanceId: $c) }`;
const SELL = `mutation($d: JSON!) { sellAtDesk(data: $d) }`;

async function signUp(label: string, name: string) {
  const client = new Client(label);
  const email = `${name.toLowerCase().replace(/[^a-z]+/g, ".")}.${run}@example.com`;
  const password = `Studio-${randomUUID()}`;
  await client.gql(`mutation($d: RegisterMemberInput!) { registerMember(data: $d) { id } }`, { d: { name, email, password, phone: `+1415555${String(Math.floor(Math.random() * 9000) + 1000)}` } });
  const userId = await client.signIn(email, password);
  return { client, email, userId };
}

async function main() {
  const visitor = new Client("visitor");
  const staff = new Client("front desk");
  await staff.signIn(STAFF_EMAIL, STAFF_PASSWORD);

  // 1. Visitor: prices and timetable.
  const { storefrontOrganization: organizationId } = await visitor.gql(`query { storefrontOrganization }`);
  if (!organizationId) throw new Error("The site has no storefront organization. Run onboarding first.");
  const { classPacks } = await visitor.gql(`query($o: ID!) { classPacks(where: { organization: { id: { equals: $o } }, isActive: { equals: true } }, orderBy: [{ price: asc }]) { id name kind quantity price introOnly } }`, { o: organizationId });
  const groupPack = classPacks.find((p: any) => p.kind === "group" && !p.introOnly);
  if (!groupPack) throw new Error("No class pack is on sale. Run onboarding first.");
  const { publicStudioClassInstances: upcoming } = await visitor.gql(`query($f: DateTime) { publicStudioClassInstances(from: $f, limit: 5) { id startsAt schedule { name } } }`, { f: new Date().toISOString() });
  note("Visitor", `${classPacks.length} packs on sale (${groupPack.name} ${money(groupPack.price)}); ${upcoming.length} upcoming classes listed`);

  // Staff put a class on the timetable that starts in a few minutes, so it can be taught and closed in this run.
  const { classSchedules } = await staff.gql(`query { classSchedules(where: { isActive: { equals: true } }, take: 200) { id name classType { capacityMode requiresIntro } } }`);
  const candidates = classSchedules.filter((s: any) => s.classType?.capacityMode === "pick_a_spot" && !s.classType?.requiresIntro);
  if (!candidates.length) throw new Error("No pick-a-machine class schedule exists. Run onboarding first.");
  const startsAt = new Date(Date.now() + CLASS_LEAD_MINUTES * 60_000);
  let instance: any = null;
  let scheduleName = "";
  const refusals = new Set<string>();
  for (const schedule of candidates) {
    try {
      instance = (await staff.gql(`mutation($d: JSON!) { saveStudioClassInstance(data: $d) { id date } }`, { d: { classSchedule: { connect: { id: schedule.id } }, date: startsAt.toISOString() } })).saveStudioClassInstance;
      scheduleName = schedule.name;
      break;
    } catch (error) { refusals.add((error as Error).message.replace("front desk: ", "")); }
  }
  if (!instance) throw new Error(`No class could be added now: ${[...refusals].join(" | ")}`);
  note("Staff", `added ${scheduleName} at ${startsAt.toISOString()} · class ${instance.id}`);
  const open = (await visitor.gql(AVAILABILITY, { c: instance.id })).classAvailability;
  const free = open.spots.filter((s: any) => s.state === "free");
  if (free.length < 4) throw new Error("The class has fewer than four free machines");
  note("Visitor", `room ${open.room?.name}: ${open.spots.length} machines, ${free.length} free`);

  // 2. Client A: account, pack by card, pick a machine.
  const a = await signUp("client A", "Avery Collins");
  await a.client.refused(BOOK, { c: instance.id, s: free[0].id, k: key("book") }, /class pack|credits|membership/i);
  let paidBy = "card";
  let packPayment = "";
  try {
    if (PACK_AT_DESK) throw new Error("Card payments skipped for this run");
    const checkout = (await a.client.gql(`mutation($p: ID!) { startPackCheckout(classPackId: $p) { id checkoutUrl amount } }`, { p: groupPack.id })).startPackCheckout;
    const sessionId = new URL(checkout.checkoutUrl).pathname.split("/").filter((part) => part.startsWith("cs_"))[0];
    console.log(`PAY ${money(checkout.amount)} for ${groupPack.name} here, then this run continues:\n${checkout.checkoutUrl}`);
    const deadline = Date.now() + PAY_WAIT_MINUTES * 60_000;
    let state = "pending";
    while (Date.now() < deadline) {
      await sleep(5000);
      state = (await a.client.gql(`mutation($s: String!) { completePackCheckout(providerSessionId: $s) { state grantId } }`, { s: sessionId })).completePackCheckout.state;
      if (state !== "pending") break;
    }
    if (state !== "granted") throw new Error(`Card checkout ended as ${state}`);
    packPayment = `checkout ${sessionId.slice(0, 18)}…`;
  } catch (error) {
    if (!/provider|not available|not configured|Card payments/i.test((error as Error).message)) throw error;
    // No card payments on this site: the client pays at the desk, which is the path the studio then uses.
    const { members } = await staff.gql(`query($e: String!) { members(where: { email: { equals: $e } }) { id } }`, { e: a.email });
    const sale = (await staff.gql(SELL, { d: { purpose: "pack", memberId: members[0].id, classPackId: groupPack.id, receivedAmount: groupPack.price, method: "terminal", reference: `Terminal slip ${run}-A`, idempotencyKey: key("desk") } })).sellAtDesk;
    paidBy = "desk terminal";
    packPayment = `payment ${sale.paymentId}`;
  }
  const creditsA = (await a.client.gql(`query { myCredits }`)).myCredits;
  if (creditsA.balances.group.remaining !== groupPack.quantity) throw new Error(`Client A has ${creditsA.balances.group.remaining} credits, expected ${groupPack.quantity}`);
  const bookedA = (await a.client.gql(BOOK, { c: instance.id, s: free[0].id, k: key("book") })).bookClass;
  if (bookedA.status !== "confirmed" || bookedA.spot?.id !== free[0].id) throw new Error("Client A was not booked on the chosen machine");
  note("Client A", `${a.email} bought ${groupPack.name} by ${paidBy} (${packPayment}), grant ${creditsA.grants[0].id}; booked ${bookedA.spot.label} · booking ${bookedA.bookingId}; ${bookedA.creditsRemaining} credits left`);

  // The same machine cannot be sold twice.
  const { members: staffMembers } = await staff.gql(`query($e: [String!]) { members(where: { email: { in: $e } }) { id email } }`, { e: [a.email] });
  const memberA = staffMembers[0].id;

  // 3. Client B: unlimited membership at the desk, books, will not turn up.
  const b = await signUp("client B", "Blake Moreno");
  const memberB = (await staff.gql(`query($e: String!) { members(where: { email: { equals: $e } }) { id } }`, { e: b.email })).members[0].id;
  const { membershipTiers } = await staff.gql(`query { membershipTiers(where: { classCreditsPerMonth: { equals: -1 } }, orderBy: [{ monthlyPrice: desc }], take: 5) { id name monthlyPrice } }`);
  const tier = membershipTiers[0];
  if (!tier) throw new Error("No unlimited membership tier exists. Run onboarding first.");
  const tierPrice = Math.round(Number(tier.monthlyPrice) * 100);
  const membershipSale = (await staff.gql(SELL, { d: { purpose: "membership", memberId: memberB, membershipTierId: tier.id, receivedAmount: tierPrice, method: "cash", reference: `Till receipt ${run}-B`, idempotencyKey: key("desk") } })).sellAtDesk;
  await b.client.refused(BOOK, { c: instance.id, s: free[0].id, k: key("book") }, /taken|another machine/i);
  const bookedB = (await b.client.gql(BOOK, { c: instance.id, s: free[1].id, k: key("book") })).bookClass;
  note("Client B", `${b.email} bought ${tier.name} at the desk for ${money(tierPrice)} cash (payment ${membershipSale.paymentId}, membership ${membershipSale.membershipId}); refused ${free[0].label} (taken), booked ${bookedB.spot.label} · booking ${bookedB.bookingId}`);

  // 4. Client C: pack at the desk, books, moves machine, cancels late.
  const c = await signUp("client C", "Casey Nguyen");
  const memberC = (await staff.gql(`query($e: String!) { members(where: { email: { equals: $e } }) { id } }`, { e: c.email })).members[0].id;
  const deskKey = key("desk");
  const deskSale = { purpose: "pack", memberId: memberC, classPackId: groupPack.id, receivedAmount: groupPack.price, method: "bank_transfer", reference: `Transfer ${run}-C`, idempotencyKey: deskKey };
  const saleC = (await staff.gql(SELL, { d: deskSale })).sellAtDesk;
  const again = (await staff.gql(SELL, { d: deskSale })).sellAtDesk;
  if (!again.reused || again.paymentId !== saleC.paymentId) throw new Error("A repeated desk sale was recorded twice");
  const bookedC = (await c.client.gql(BOOK, { c: instance.id, s: free[2].id, k: key("book") })).bookClass;
  await c.client.gql(`mutation($b: ID!, $s: ID!) { changeBookingSpot(bookingId: $b, spotId: $s) }`, { b: bookedC.bookingId, s: free[3].id });
  const quote = (await c.client.gql(`query($b: ID!) { quoteCancellation(bookingId: $b) }`, { b: bookedC.bookingId })).quoteCancellation;
  const cancelled = (await c.client.gql(`mutation($b: ID!) { cancelClassBooking(bookingId: $b) { booking { id status lateCancelled } message } }`, { b: bookedC.bookingId })).cancelClassBooking;
  const creditsC = (await c.client.gql(`query { myCredits }`)).myCredits;
  note("Client C", `${c.email} bought ${groupPack.name} at the desk by bank transfer (payment ${saleC.paymentId}; repeat reused it); booked ${bookedC.spot.label}, moved to ${free[3].label}; cancel quote: "${quote.message}"; cancelled (${cancelled.booking.status}, late ${cancelled.booking.lateCancelled}); ${creditsC.balances.group.remaining} of ${groupPack.quantity} credits left`);
  const adjusted = (await staff.gql(`mutation($m: ID!, $g: ID, $k: String!) { adjustCredits(memberId: $m, grantId: $g, delta: 1, reason: "Goodwill: machine fault on arrival", idempotencyKey: $k) }`, { m: memberC, g: saleC.grantId, k: key("adjust") })).adjustCredits;
  note("Staff", `returned one credit to client C with a reason · ${JSON.stringify(adjusted).slice(0, 140)}`);

  // 5. The class runs. Staff mark client A in, then close the class.
  const wait = startsAt.getTime() + 5000 - Date.now();
  if (wait > 0) { console.log(`… waiting ${Math.ceil(wait / 1000)}s for the class to start`); await sleep(wait); }
  const attendance = (await staff.gql(`mutation($b: ID!) { markClassAttendance(bookingId: $b, outcome: "attended") { id } }`, { b: bookedA.bookingId })).markClassAttendance;
  const roster = (await staff.gql(`query($c: ID!) { rosterDetail(classInstanceId: $c) }`, { c: instance.id })).rosterDetail;
  const closed = (await staff.gql(`mutation($c: ID!) { closeClass(classInstanceId: $c) }`, { c: instance.id })).closeClass;
  const twice = (await staff.gql(`mutation($c: ID!) { closeClass(classInstanceId: $c) }`, { c: instance.id })).closeClass;
  if (closed.attended !== 1 || closed.noShows !== 1 || !twice.alreadyClosed) throw new Error(`Close class gave ${JSON.stringify(closed)} then ${JSON.stringify(twice)}`);
  note("Staff", `roster loaded (${roster ? "ok" : "empty"}); marked client A attended (record ${attendance.id}); closed the class: ${closed.attended} attended, ${closed.noShows} no-show; closing again changed nothing`);

  const { fees } = await staff.gql(`query($m: ID!) { fees(where: { member: { id: { equals: $m } } }) { id kind amount status failureMessage } }`, { m: memberB });
  const fee = fees.find((f: any) => f.kind === "no_show");
  if (!fee || fee.status !== "owed") throw new Error(`Expected an owed no-show fee for client B, got ${JSON.stringify(fees)}`);
  const next = (await visitor.gql(`query($f: DateTime) { publicStudioClassInstances(from: $f, limit: 50) { id startsAt schedule { name } } }`, { f: new Date(Date.now() + 26 * 3_600_000).toISOString() })).publicStudioClassInstances;
  let blocked = "";
  let rebooked: any = null;
  let nextClass: any = null;
  for (const candidate of next) {
    const availability = (await b.client.gql(AVAILABILITY, { c: candidate.id })).classAvailability;
    const spot = availability.spots.find((s: any) => s.state === "free");
    if (availability.capacityMode !== "pick_a_spot" || !spot) continue;
    try {
      blocked = await b.client.refused(BOOK, { c: candidate.id, s: spot.id, k: key("book") }, /fee owed/i);
    } catch { continue; }
    nextClass = { ...candidate, spot };
    break;
  }
  if (!nextClass) throw new Error("No later class was found to prove the owed fee blocks booking");
  const paidFee = (await staff.gql(`mutation($f: ID!, $r: String) { payFee(feeId: $f, method: "terminal", reference: $r) }`, { f: fee.id, r: `Terminal slip ${run}-fee` })).payFee;
  try {
    rebooked = (await b.client.gql(BOOK, { c: nextClass.id, s: nextClass.spot.id, k: key("book") })).bookClass;
  } catch (error) {
    // Paying the fee lifts the block; a class type's own rule (an intro class first, say) may still apply.
    if (/fee owed/i.test((error as Error).message)) throw error;
    rebooked = { refusedFor: (error as Error).message };
  }
  note("Fee", `client B's no-show fee ${fee.id} ${money(fee.amount)} was owed (no card on file); booking refused: "${blocked}"; desk took payment (status ${paidFee.status}, payment ${paidFee.paymentId}); client B then ${rebooked.bookingId ? `booked ${nextClass.schedule?.name} · booking ${rebooked.bookingId}` : `was no longer blocked by the fee (${rebooked.refusedFor})`}`);

  // 6. Payroll: the closed class wrote the instructor's pay line.
  const workspace = (await staff.gql(`query { payrollWorkspace }`)).payrollWorkspace;
  const line = workspace.lines.find((l: any) => l.classInstanceId === instance.id);
  if (!line) throw new Error("Closing the class wrote no pay line");
  const from = new Date(startsAt); from.setUTCHours(0, 0, 0, 0);
  const to = new Date(from.getTime() + 24 * 3_600_000);
  const payRun = (await staff.gql(`mutation($f: String!, $t: String!) { openPayrollRun(from: $f, to: $t) }`, { f: from.toISOString(), t: to.toISOString() })).openPayrollRun;
  await staff.gql(`mutation($r: ID!) { lockPayrollRun(runId: $r) }`, { r: payRun.id });
  const paidRun = (await staff.gql(`mutation($r: ID!, $p: JSON!) { markPayrollPaid(runId: $r, payouts: $p) }`, { r: payRun.id, p: [{ instructorId: line.instructorId, method: "bank_transfer", reference: `Payroll ${run}` }] })).markPayrollPaid;
  const exported = (await staff.gql(`query($r: ID!) { exportPayrollRun(runId: $r) }`, { r: payRun.id })).exportPayrollRun;
  note("Payroll", `pay line ${line.id} ${money(line.amount)} (${line.rule}); run ${payRun.id} opened, locked and paid (status ${paidRun.status}); export ${exported.filename}, ${exported.csv.split("\n").length - 1} line(s)`);

  // Staff views used by the dashboard still read.
  await staff.gql(`query { roomsWorkspace }`);
  await staff.gql(`query($m: ID!) { myCredits(memberId: $m) }`, { m: memberA });
  console.log(`\nDone. Class ${instance.id} · clients ${a.email}, ${b.email}, ${c.email}`);
}

main().catch((error) => { console.error(`✗ ${error.message}`); process.exit(1); });
