import { randomUUID } from "node:crypto";
import Link from "next/link";
import { Banknote, Receipt, Search, Ticket } from "lucide-react";
import { requireDashboardUser } from "@/features/platform/lib/current-user";
import { PageContainer } from "@/features/dashboard/components/PageContainer";
import { Button } from "@/components/ui/button";
import {
  DataTable, Disclosure, EmptyBlock, FieldInput, FormField, KeyValueList, NativeSelect, Notice, Panel, PanelBody, PanelHeader,
  PlatformBody, PlatformHeader, SplitLayout, StatusPill, Td, Th, Tr, humanize,
} from "@/features/platform/components/platform-ui";
import { formatMinorUnits } from "@/features/platform/lib/currency";
import { firstParam } from "@/features/platform/lib/search-params";
import { adjustCreditsAction, feeAction, loadDesk, sellAtDeskAction } from "../actions/desk";

const DESK = "/dashboard/platform/desk";
const FEE_KIND: Record<string, string> = { late_cancel: "Late cancel", no_show: "No-show" };

function Tender({ method = "terminal", reference = "" }: { method?: string; reference?: string }) {
  return (
    <>
      <FormField label="Paid by">
        <NativeSelect name="method" defaultValue={method} required>
          <option value="terminal">Card terminal</option>
          <option value="cash">Cash</option>
          <option value="bank_transfer">Bank transfer</option>
        </NativeSelect>
      </FormField>
      <FormField label="Receipt or reference"><FieldInput name="reference" required maxLength={200} defaultValue={reference} placeholder="Terminal slip, till receipt or transfer ref" /></FormField>
    </>
  );
}

export default async function DeskPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireDashboardUser();
  const params = (await searchParams) ?? {};
  const q = (firstParam(params.q) ?? "").slice(0, 100);
  const memberId = (firstParam(params.member) ?? "").slice(0, 100);
  const notice = firstParam(params.notice);
  const error = firstParam(params.error);
  // A sale whose answer never arrived comes back with its request key, so the retry is the same sale.
  const retryKey = firstParam(params.retryKey) ?? "";
  const retry = /^[A-Za-z0-9-]{12,100}$/.test(retryKey)
    ? { key: retryKey, item: firstParam(params.retryItem) ?? "", method: firstParam(params.retryMethod) ?? "terminal", reference: firstParam(params.retryReference) ?? "" }
    : null;
  const saleKey = (itemId: string) => (retry?.item === itemId ? retry.key : randomUUID());
  const tender = (itemId: string) => (retry?.item === itemId ? <Tender method={retry.method} reference={retry.reference} /> : <Tender />);
  // A search or same-client selection must not turn an unanswered sale into a new one.
  const retryFields = retry && memberId
    ? { member: memberId, error, retryKey, retryItem: retry.item, retryMethod: retry.method, retryReference: retry.reference }
    : null;
  const memberHref = (id: string) => {
    const selection = retryFields && id === memberId ? retryFields : { member: id };
    return `${DESK}?${new URLSearchParams({ q, ...selection })}`;
  };
  const allowed = Boolean(user.role?.canManageAllRecords || user.role?.canManageCheckIns);
  const loaded = allowed ? await loadDesk(user.organization?.id ?? "", q, memberId) : null;
  const data = loaded?.ok ? loaded.data : null;
  const currency = data?.studioSettings?.[0]?.currencyCode || "USD";
  const client = loaded?.ok ? loaded.client : null;
  const credits = loaded?.ok ? loaded.credits : null;
  const fees: any[] = data?.fees ?? [];
  const open = fees.filter((fee) => fee.status === "owed" || fee.status === "assessed");
  const charged = fees.filter((fee) => fee.status === "charged");
  const activeGrants: any[] = (credits?.grants ?? []).filter((grant: any) => grant.state === "active");

  const header = <PlatformHeader title="Front desk" description="Sell a pack or membership paid at the counter, settle fees and correct credits." />;
  const breadcrumbs = [{ type: "link" as const, label: "Dashboard", href: "/dashboard" }, { type: "page" as const, label: "Platform" }, { type: "page" as const, label: "Front desk" }];

  return (
    <PageContainer title="Front desk" header={header} breadcrumbs={breadcrumbs}>
      <PlatformBody>
        {!allowed ? <Notice tone="warning" title="Front desk permission needed">Your role cannot record desk sales. Ask an owner to turn on check-in management for your role.</Notice> : null}
        {loaded && !loaded.ok ? <Notice tone="danger" role="alert">{loaded.error}</Notice> : null}
        {notice ? <Notice tone="positive" role="status">{notice.slice(0, 200)}</Notice> : null}
        {error ? <Notice tone="danger" role="alert">{error.slice(0, 300)}{retry ? " The sale may still have gone through: check the client’s credits below. Recording it again here will not take it twice." : ""}</Notice> : null}

        {data ? (
          <SplitLayout
            main={
              <>
                <Panel>
                  <PanelHeader icon={Search} title="Client" description="Find the client the sale is for." />
                  <PanelBody className="space-y-4">
                    <form action={DESK} className="flex gap-2">
                      <FieldInput name="q" defaultValue={q} placeholder="Name or email" aria-label="Search clients" />
                      {retryFields && Object.entries(retryFields).map(([name, value]) => (
                        <input key={name} type="hidden" name={name} value={value} />
                      ))}
                      <Button type="submit" variant="outline">Search</Button>
                    </form>
                    {q && !(data.members ?? []).length ? <EmptyBlock compact title="No active client matches" description="Clients appear here once they have an account." /> : null}
                    {(data.members ?? []).length ? (
                      <ul className="divide-y rounded-lg border">
                        {data.members.map((member: any) => (
                          <li key={member.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                            <span className="min-w-0"><span className="block truncate font-medium">{member.name}</span><span className="block truncate text-xs text-muted-foreground">{member.email}</span></span>
                            <Button asChild size="sm" variant={member.id === memberId ? "default" : "outline"}><Link href={memberHref(member.id)}>{member.id === memberId ? "Selected" : "Select"}</Link></Button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </PanelBody>
                </Panel>

                {client ? (
                  <Panel>
                    <PanelHeader icon={Banknote} title={`Sell to ${client.name}`} description="The amount taken must equal the listed price. The client gets their credits or membership as soon as the sale is recorded." />
                    <PanelBody className="space-y-3">
                      {(data.classPacks ?? []).map((pack: any) => (
                        <Disclosure key={pack.id} summary={<span className="flex w-full items-center justify-between gap-3"><span>{pack.name} <span className="text-muted-foreground">· {pack.quantity} {humanize(pack.kind).toLowerCase()}</span></span><span className="tabular-nums">{formatMinorUnits(pack.price, currency)}</span></span>}>
                          <form action={sellAtDeskAction} className="grid gap-3 sm:grid-cols-2">
                            <input type="hidden" name="memberId" value={client.id} />
                            <input type="hidden" name="purpose" value="pack" />
                            <input type="hidden" name="itemId" value={pack.id} />
                            <input type="hidden" name="receivedAmount" value={pack.price} />
                            <input type="hidden" name="requestKey" value={saleKey(pack.id)} />
                            {tender(pack.id)}
                            <div className="sm:col-span-2 flex justify-end"><Button type="submit">Record {formatMinorUnits(pack.price, currency)} for {pack.name}</Button></div>
                          </form>
                        </Disclosure>
                      ))}
                      {(data.membershipTiers ?? []).map((tier: any) => {
                        const price = Math.round(Number(tier.monthlyPrice) * 100);
                        return (
                          <Disclosure key={tier.id} summary={<span className="flex w-full items-center justify-between gap-3"><span>{tier.name} <span className="text-muted-foreground">· membership, first period</span></span><span className="tabular-nums">{formatMinorUnits(price, currency)}</span></span>}>
                            <form action={sellAtDeskAction} className="grid gap-3 sm:grid-cols-2">
                              <input type="hidden" name="memberId" value={client.id} />
                              <input type="hidden" name="purpose" value="membership" />
                              <input type="hidden" name="itemId" value={tier.id} />
                              <input type="hidden" name="receivedAmount" value={price} />
                              <input type="hidden" name="requestKey" value={saleKey(tier.id)} />
                              {tender(tier.id)}
                              <div className="sm:col-span-2 flex justify-end"><Button type="submit">Record {formatMinorUnits(price, currency)} for {tier.name}</Button></div>
                            </form>
                          </Disclosure>
                        );
                      })}
                    </PanelBody>
                  </Panel>
                ) : null}

                <Panel>
                  <PanelHeader icon={Receipt} title="Fees" count={open.length} description="Late-cancel and no-show fees. An owed fee blocks the client from booking until it is paid or waived." />
                  {!fees.length ? <EmptyBlock compact title="No fees" /> : (
                    <DataTable label="Fees">
                      <thead><Tr><Th>Client</Th><Th>Fee</Th><Th align="right">Amount</Th><Th>State</Th><Th>Action</Th></Tr></thead>
                      <tbody>
                        {[...open, ...charged].map((fee) => (
                          <Tr key={fee.id}>
                            <Td><span className="block font-medium">{fee.member?.name}</span><span className="block text-xs text-muted-foreground">{fee.member?.email}</span></Td>
                            <Td>{FEE_KIND[fee.kind] ?? "Fee"}<span className="block text-xs text-muted-foreground">{new Date(fee.createdAt).toISOString().slice(0, 10)}{fee.failureMessage ? ` · ${fee.failureMessage}` : ""}</span></Td>
                            <Td align="right">{formatMinorUnits(fee.amount, fee.currencyCode)}</Td>
                            <Td><StatusPill tone={fee.status === "charged" ? "positive" : "warning"}>{humanize(fee.status)}</StatusPill></Td>
                            <Td>
                              {fee.status === "charged" ? (
                                <Disclosure summary="Refund">
                                  <form action={feeAction} className="grid gap-2">
                                    <input type="hidden" name="feeId" value={fee.id} /><input type="hidden" name="operation" value="refund" />
                                    <FormField label="Reason"><FieldInput name="reason" required minLength={3} maxLength={500} /></FormField>
                                    <Button type="submit" size="sm" variant="outline">Refund fee</Button>
                                  </form>
                                </Disclosure>
                              ) : (
                                <div className="grid gap-2">
                                  <Disclosure summary="Take payment">
                                    <form action={feeAction} className="grid gap-2">
                                      <input type="hidden" name="feeId" value={fee.id} /><input type="hidden" name="operation" value="pay" />
                                      <Tender />
                                      <Button type="submit" size="sm">Record payment</Button>
                                    </form>
                                  </Disclosure>
                                  <Disclosure summary="Waive">
                                    <form action={feeAction} className="grid gap-2">
                                      <input type="hidden" name="feeId" value={fee.id} /><input type="hidden" name="operation" value="waive" />
                                      <FormField label="Reason"><FieldInput name="reason" required minLength={3} maxLength={500} /></FormField>
                                      <Button type="submit" size="sm" variant="outline">Waive fee</Button>
                                    </form>
                                  </Disclosure>
                                </div>
                              )}
                            </Td>
                          </Tr>
                        ))}
                      </tbody>
                    </DataTable>
                  )}
                </Panel>
              </>
            }
            aside={
              <Panel>
                <PanelHeader icon={Ticket} title="Credits" description={client ? client.name : memberId ? undefined : "Select a client to see their credits."} />
                {client && credits ? (
                  <PanelBody className="space-y-4">
                    <KeyValueList items={["group", "private", "duet"].map((kind) => ({ label: humanize(kind), value: credits.balances?.[kind]?.unlimited ? "Unlimited" : credits.balances?.[kind]?.remaining ?? 0 }))} />
                    {activeGrants.length ? (
                      <ul className="divide-y rounded-lg border text-sm">
                        {activeGrants.map((grant: any) => (
                          <li key={grant.id} className="px-3 py-2"><span className="block font-medium">{grant.name}</span><span className="block text-xs text-muted-foreground">{grant.remaining === -1 ? "Unlimited" : `${grant.remaining} of ${grant.quantity} left`}{grant.expiresAt ? ` · expires ${new Date(grant.expiresAt).toISOString().slice(0, 10)}` : ""}</span></li>
                        ))}
                      </ul>
                    ) : <p className="text-sm text-muted-foreground">No active credits.</p>}
                    {user.role?.canManageAllRecords ? (
                      <Disclosure summary="Add or remove credits">
                        <form action={adjustCreditsAction} className="grid gap-3">
                          <input type="hidden" name="memberId" value={client.id} />
                          <input type="hidden" name="requestKey" value={randomUUID()} />
                          <FormField label="Apply to">
                            <NativeSelect name="grantId" defaultValue="">
                              <option value="">New complimentary credits</option>
                              {activeGrants.filter((grant: any) => grant.remaining !== -1).map((grant: any) => <option key={grant.id} value={grant.id}>{grant.name} ({grant.remaining} left)</option>)}
                            </NativeSelect>
                          </FormField>
                          <FormField label="Credits" hint="Use a negative number to remove credits from an existing pack."><FieldInput name="delta" type="number" required defaultValue={1} min={-500} max={500} /></FormField>
                          <FormField label="Type for new credits"><NativeSelect name="kind" defaultValue="group"><option value="group">Group class</option><option value="private">Private</option><option value="duet">Duet</option></NativeSelect></FormField>
                          <FormField label="Reason"><FieldInput name="reason" required minLength={3} maxLength={500} /></FormField>
                          <Button type="submit" variant="outline">Save credits</Button>
                        </form>
                      </Disclosure>
                    ) : null}
                  </PanelBody>
                ) : memberId ? (
                  <PanelBody>
                    <Notice tone="warning" role="alert" title="Credits unavailable" action={
                      <a className="font-medium underline underline-offset-4" href={memberHref(memberId)}>Try again</a>
                    }>
                      {client ? "This client’s credits could not be loaded." : "The selected client’s details could not be loaded. You can also search for the client again."}
                    </Notice>
                  </PanelBody>
                ) : <EmptyBlock compact title="No client selected" />}
              </Panel>
            }
          />
        ) : null}
      </PlatformBody>
    </PageContainer>
  );
}
