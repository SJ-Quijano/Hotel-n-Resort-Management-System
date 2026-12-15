// Provides staff portal finance behavior and data handling.
// pop up sa remove sa service charges posted
function confirmDialog({ title, message = "", confirmText = "Confirm", danger = false }) {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.style.cssText = "position:fixed;inset:0;z-index:2000;display:flex;align-items:center;justify-content:center;background:rgba(8,26,34,.5);padding:16px";
    const card = document.createElement("div");
    card.style.cssText = "width:min(420px,100%);padding:24px;border-radius:10px;background:#fff;box-shadow:0 20px 50px rgba(0,0,0,.3)";
    const heading = document.createElement("h3");
    heading.textContent = title;
    heading.style.cssText = "margin:0 0 8px;color:#18313c;font-size:1.2rem";
    const text = document.createElement("p");
    text.textContent = message;
    text.style.cssText = "margin:0 0 18px;font-size:.9rem;color:#35484e;line-height:1.5";
    const row = document.createElement("div");
    row.style.cssText = "display:flex;justify-content:flex-end;gap:8px";
    const finish = (value) => { overlay.remove(); resolve(value); };
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Cancel";
    cancel.style.cssText = "padding:9px 16px;border:1px solid #cfd6d2;border-radius:6px;background:#fff;color:#18313c;font:inherit;cursor:pointer";
    cancel.addEventListener("click", () => finish(false));
    const ok = document.createElement("button");
    ok.type = "button";
    ok.textContent = confirmText;
    ok.style.cssText = `padding:9px 16px;border:0;border-radius:6px;background:${danger ? "#b3261e" : "#122b3a"};color:#fff;font:inherit;cursor:pointer`;
    ok.addEventListener("click", () => finish(true));
    row.append(cancel, ok);
    card.append(heading, text, row);
    overlay.appendChild(card);
    overlay.addEventListener("click", (event) => { if (event.target === overlay) finish(false); });
    overlay.addEventListener("keydown", (event) => { if (event.key === "Escape") finish(false); });
    document.body.appendChild(overlay);
    ok.focus();
  });
}

// Prints receipt content.
async function printReceipt(inv, button) {
  if (typeof printDocument !== "function") { notify("Printing is unavailable: the shared print module is not loaded.", "error"); return; }
  if (button) button.disabled = true;
  try {
    const [invoiceRes, stayRes, payRes, usageRes, svcRes, settingsRes] = await Promise.all([
      sb.from("invoices").select("*").eq("id", inv.id).maybeSingle(),
      sb.from("reservations").select("check_in,check_out,check_in_time,check_out_time,adults,children,nightly_rate,guests(full_name,email,phone),rooms(room_number,room_types(name))").eq("id", inv.reservation_id).maybeSingle(),
      sb.from("payments").select("*").eq("invoice_id", inv.id).order("paid_at", { ascending: true }),
      sb.from("service_usage").select("service_id,quantity,unit_price").eq("invoice_id", inv.id),
      sb.from("services").select("id,name"),
      sb.from("system_settings").select("key,value").in("key", ["hotel_name", "support_email"])
    ]);
    const failure = invoiceRes.error || stayRes.error || payRes.error || usageRes.error || svcRes.error;
    if (failure) { notify(failure.message, "error"); return; }

    const invoice = invoiceRes.data;
    if (!invoice) { notify("This invoice is no longer available.", "error"); return; }
    if (settingsRes.error) console.warn("Unable to load optional hotel contact details for the receipt:", settingsRes.error);
    const settings = new Map((settingsRes.data || []).map((setting) => [setting.key, String(setting.value || "").trim()]));
    const propertyInfo = [
      settings.get("hotel_name") && settings.get("hotel_name").toLowerCase() !== "lunara hotel & resort"
        ? settings.get("hotel_name")
        : "",
      settings.get("support_email") ? `Contact: ${settings.get("support_email")}` : ""
    ].filter(Boolean).join(" · ");
    const stay = stayRes.data;
    const names = new Map((svcRes.data || []).map((s) => [s.id, s.name]));
    const items = (usageRes.data || []).map((u) => ({
      label: `${names.get(u.service_id) || "Service"} x${u.quantity}`,
      amount: Number(u.unit_price) * Number(u.quantity)
    }));
    const servicesSum = items.reduce((sum, item) => sum + item.amount, 0);
    const roomAmount = Math.max(0, Number(invoice.subtotal || 0) - servicesSum);
    const nights = stay ? Math.max(0, Math.round((new Date(`${stay.check_out}T00:00:00`) - new Date(`${stay.check_in}T00:00:00`)) / 86400000)) : 0;
    const transactions = payRes.data || [];
    const payments = transactions.filter((payment) => payment.status === "completed");
    const paid = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const balance = Math.max(Number(invoice.total || 0) - paid, 0);
    const methods = [...new Set(payments.map((payment) => humanize(payment.method)).filter(Boolean))];
    const invoiceStatus = String(invoice.status || "").toLowerCase();

    const charges = [];
    if (roomAmount > 0.005) charges.push([`Room · ${nights} night(s) @ ${currency(stay?.nightly_rate || 0)}`, currency(roomAmount)]);
    items.forEach((item) => charges.push([item.label, currency(item.amount)]));

    printDocument({
      layout: "receipt",
      heading: "Official receipt",
      reference: `Invoice ${invoice.invoice_number || `#${invoice.id}`}${invoice.issued_at ? ` · ${formatManilaDate(invoice.issued_at)}` : ""}`,
      propertyInfo,
      sections: [
        {
          title: "Guest information",
          rows: [
            ["Name", stay?.guests?.full_name || "Guest"],
            ["Email", stay?.guests?.email || "—"],
            ["Contact number", stay?.guests?.phone || "—"],
            ["Room", stay?.rooms ? `${stay.rooms.room_number} · ${stay.rooms.room_types?.name || ""}` : "—"],
            ["Stay", stay ? `${formatDate(stay.check_in)} - ${formatDate(stay.check_out)}` : "—"],
            ...(stay ? [["Guests", `${stay.adults ?? 0} adult(s) · ${stay.children ?? 0} child(ren)`]] : []),
            ...(stay?.check_in_time ? [["Arrival time", String(stay.check_in_time).slice(0, 5)]] : []),
            ...(stay?.check_out_time ? [["Departure time", String(stay.check_out_time).slice(0, 5)]] : [])
          ]
        },
        {
          title: "Transaction details",
          rows: [
            ["Invoice status", humanize(invoice.status)],
            ...(invoice.issued_at ? [["Invoice date", formatManilaDate(invoice.issued_at)]] : [])
          ]
        },
        { title: "Charges", rows: charges.length ? charges : [["Charge details", "Not available"]] },
        {
          title: "Payment summary",
          rows: [
            ["Room subtotal", currency(roomAmount)],
            ["Additional charges", currency(servicesSum)],
            ["Subtotal", currency(invoice.subtotal ?? invoice.total)],
            ...(invoice.discount_amount != null ? [["Discount", currency(invoice.discount_amount)]] : []),
            ...(Number(invoice.tax_amount) > 0 ? [["Tax", currency(invoice.tax_amount)]] : []),
            ["Total amount", currency(invoice.total), true],
            ["Payment method", methods.join(", ") || "No payment recorded"],
            ["Payment status", invoiceStatus === "void" ? "Void" : balance <= 0.005 ? "Paid" : paid > 0 ? "Partially paid" : humanize(invoice.status)],
            ["Amount paid", currency(paid)],
            ["Balance due", currency(balance), true]
          ]
        },
        {
          title: "Payment transactions",
          table: {
            headers: ["Date", "Reference", "Method", "Amount", "Status"],
            rows: transactions.length
              ? transactions.map((payment) => [
                  payment.paid_at ? formatManilaDate(payment.paid_at) : "—",
                  payment.transaction_reference || payment.reference_number || payment.reference || "—",
                  humanize(payment.method),
                  currency(payment.amount),
                  humanize(payment.status)
                ])
              : [["No payment yet", "—", "—", "—", "—"]]
          }
        }
      ],
      footer: balance <= 0.005 ? "PAID IN FULL. Thank you for staying with LUNARA." : "Thank you for staying with LUNARA."
    });
  } catch (error) {
    notify(`Unable to print the receipt: ${error.message}`, "error");
  } finally {
    if (button) button.disabled = false;
  }
}

// Downloads csv data for the user.
function downloadCsv(name, headers, rows) {
  const esc = (value) => {
    let text = String(value ?? "");
    if (typeof value === "string" && /^[=+\-@]/.test(text)) text = `'${text}`; // stop spreadsheet formulas
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const csv = [headers, ...rows].map((row) => row.map(esc).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Renders the payment void approvals view or data.
async function renderPaymentVoidApprovals(content, payments) {
  const requests = await loadRowsByRole(
    "payment_void_requests",
    "id,payment_id,requested_by,reason,created_at,status",
    "created_at"
  );
  const pending = requests.filter((request) => request.status === "pending");
  const requesterIds = [...new Set(pending.map((request) => request.requested_by).filter(Boolean))];
  const staffResult = requesterIds.length
    ? await sb.from("profiles").select("id,full_name,email").in("id", requesterIds)
    : { data: [], error: null };
  if (staffResult.error) console.error("Unable to load payment void requesters:", staffResult.error);
  const staffNames = new Map((staffResult.data || []).map((staff) => [staff.id, staff.full_name || staff.email || "Accountant"]));
  const panel = addPanel(content, "Payment void approvals", "Approve or reject Accountant requests. Approved payments remain in the audit history as void.");
  makeTable(panel, ["Payment", "Amount", "Method", "Requested by", "Reason", "Requested", "Decision"], pending, (request, row) => {
    const payment = payments.find((item) => String(item.id) === String(request.payment_id));
    cell(row, payment?.invoices?.invoice_number || `Payment ${request.payment_id}`);
    cell(row, payment ? currency(payment.amount) : "—");
    cell(row, payment ? humanize(payment.method) : "—");
    cell(row, staffNames.get(request.requested_by) || "Accountant");
    cell(row, request.reason);
    cell(row, formatManilaDateTime(request.created_at));
    const actions = document.createElement("td");
    const group = document.createElement("div");
    group.className = "action-button-box";
    [[true, "Approve"], [false, "Reject"]].forEach(([approve, label]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `button ${approve ? "button-primary" : "button-outline"} button-small`;
      button.textContent = label;
      button.addEventListener("click", async () => {
        const confirmed = await confirmDialog({
          title: approve ? "Approve payment void?" : "Reject payment void?",
          message: approve
            ? "This marks the payment void and recalculates the invoice balance. The payment record will not be deleted."
            : "The payment remains completed and unchanged.",
          confirmText: approve ? "Approve void" : "Reject request",
          danger: approve
        });
        if (!confirmed) return;
        button.disabled = true;
        const { error } = await sb.rpc("decide_payment_void", {
          p_request_id: request.id,
          p_approve: approve,
          p_decision_note: null
        });
        if (error) {
          button.disabled = false;
          notify(error.message, "error");
          return;
        }
        notify(approve ? "Payment void approved." : "Payment void request rejected.");
        await renderModule("Payment");
      });
      group.appendChild(button);
    });
    actions.appendChild(group);
    row.appendChild(actions);
  });
}


// Renders the billing view or data.
async function renderBilling(content, paymentOnly = false) {
  const panel = addPanel(content, paymentOnly ? "Payments" : "Billing & invoices");
  const invoices = await loadRowsByRole("invoices", "id,invoice_number,reservation_id,subtotal,tax_amount,total,status,issued_at", "issued_at");
  if (!paymentOnly && ["manager", "accountant", "receptionist"].includes(activeRole)) {
    const reservations = await loadRowsByRole("reservations", "id,check_in,check_out,status,guests(full_name),rooms(room_number)", "check_in");
    const candidates = reservations.filter((reservation) =>
      !invoices.some((invoice) => invoice.reservation_id === reservation.id)
      && !["cancelled", "no_show"].includes(reservation.status)
    );
    if (["manager", "accountant", "receptionist"].includes(activeRole)) {
      const services = await loadRowsByRole("services", "id,name,unit_price", "name");
      if (activeRole === "receptionist") {
      // Every confirmed or in-house stay, with or without an invoice. Guests staying now come first.
      const activeReservations = reservations
        .filter((item) => ["reserved", "checked_in"].includes(item.status))
        .sort((a, b) => (a.status === "checked_in" ? 0 : 1) - (b.status === "checked_in" ? 0 : 1));
      const serviceReservation = makeSelect("Reservation", "serviceReservation", activeReservations.map((item) => [item.id, `${String(item.id).slice(0, 8).toUpperCase()} · ${item.guests?.full_name || "Guest"} · ${item.rooms?.room_number || ""} · ${formatDate(item.check_in)}${item.status === "checked_in" ? " · In house" : ""}`]));
      const service = makeSelect("Service", "usageService", services.map((item) => [item.id, `${item.name} · ${currency(item.unit_price)}`]));
      const quantity = makeInput("Quantity", "serviceQuantity", "number");
      quantity.input.min = "1";
      quantity.input.max = "1000";
      quantity.input.step = "1";
      quantity.input.value = "1";
      const usagePanel = addPanel(content, "Post a guest service");
      makeForm(usagePanel, [serviceReservation, service, quantity], "Add service usage", async (form) => {
        const { error } = await sb.rpc("record_service_usage", {
          p_reservation_id: serviceReservation.input.value,
          p_service_id: service.input.value,
          p_quantity: Number(quantity.input.value)
        });
        if (error) notify(error.message, "error");
        else { notify("Service usage recorded."); form.reset(); renderModule("Billing"); }
      });
      }
      const chargePanel = addPanel(content, "Service charges posted");
      const chargeRows = (await loadRowsByRole("service_usage", "id,reservation_id,service_id,quantity,unit_price,used_at,invoice_id", "used_at"))
        .sort((a, b) => new Date(b.used_at) - new Date(a.used_at));
      makeTable(chargePanel, ["Guest", "Room", "Service", "Qty", "Price", "Total", "Posted", "Billed", ""], chargeRows, (c, row) => {
        const stay = reservations.find((x) => x.id === c.reservation_id);
        const svc = services.find((x) => x.id === c.service_id);
        cell(row, stay?.guests?.full_name || "Guest");
        cell(row, stay?.rooms?.room_number || "—");
        cell(row, svc?.name || "Service");
        cell(row, c.quantity);
        cell(row, currency(c.unit_price));
        cell(row, currency(Number(c.unit_price) * Number(c.quantity)));
        cell(row, formatDate(c.used_at));
        cell(row, c.invoice_id ? "Invoiced" : "Not yet");
        const td = document.createElement("td");
        row.appendChild(td);
        if (["manager", "admin"].includes(activeRole) && !c.invoice_id) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "button button-outline button-small";
          btn.textContent = "Remove";
          btn.addEventListener("click", async () => {
            const ok = await confirmDialog({
              title: "Remove this charge?",
              message: `${svc?.name || "Service"} × ${c.quantity} for ${stay?.guests?.full_name || "the guest"} will be removed. This cannot be undone.`,
              confirmText: "Remove",
              danger: true
            });
            if (!ok) return;
            const { error } = await sb.rpc("delete_service_usage", { p_id: c.id });
            if (error) { notify(error.message, "error"); return; }
            notify("Service charge removed.");
            await renderModule("Billing");
          });
          td.appendChild(btn);
        }
      });

      if (activeRole !== "manager") {
      // Invoice extras: services posted after the room invoice was issued
      const extrasTotals = new Map();
      chargeRows.filter((c) => !c.invoice_id).forEach((c) => {
        extrasTotals.set(c.reservation_id, (extrasTotals.get(c.reservation_id) || 0) + Number(c.unit_price) * Number(c.quantity));
      });
      const extraStays = reservations.filter((r) => extrasTotals.has(r.id) && invoices.some((inv) => inv.reservation_id === r.id));
      const extrasPanel = addPanel(content, "Invoice extras");
      if (!extraStays.length) {
        const note = document.createElement("p");
        note.className = "muted-note";
        note.textContent = "No unbilled extras. Every posted service is already on an invoice.";
        extrasPanel.appendChild(note);
      } else {
        const extrasStay = makeSelect("Reservation", "extrasStay", extraStays.map((r) => [r.id, `${String(r.id).slice(0, 8).toUpperCase()} · ${r.guests?.full_name || "Guest"} · Room ${r.rooms?.room_number || "—"} · ${currency(extrasTotals.get(r.id))} unbilled`]));
        makeForm(extrasPanel, [extrasStay], "Create extras invoice", async () => {
          const { data, error } = await sb.rpc("create_extras_invoice", { p_reservation_id: extrasStay.input.value });
          if (error) { notify(error.message, "error"); return; }
          notify("Extras invoice created. Record the payment next.");
          await renderModule("Billing");
        });
      }
      }
    }
    if (activeRole !== "manager") {
      const panelCreate = addPanel(content, "Issue invoice");
      const reservation = makeSelect("Reservation", "invoiceReservation", candidates.map((item) => [item.id, `${String(item.id).slice(0, 8).toUpperCase()} · ${item.guests?.full_name || "Guest"} · ${item.rooms?.room_number || ""} · ${formatDate(item.check_in)}`]));
      makeForm(panelCreate, [reservation], "Create invoice", async () => {
        const { data, error } = await sb.rpc("create_invoice", {
          p_reservation_id: reservation.input.value
        });
        if (error) notify(error.message, "error");
        else { notify(`Invoice created: ${data}`); renderModule(paymentOnly ? "Payment" : "Billing"); }
      });
    }
  }

  // Date filter, CSV export and receipts for Billing & invoices / Payments
  const allRows = paymentOnly
    ? await loadRowsByRole("payments", "id,invoice_id,amount,method,status,paid_at,received_by,invoices(invoice_number)", "paid_at")
    : invoices;
  const pendingVoidPaymentIds = new Set();
  const dateOf = (record) => (paymentOnly ? record.paid_at : record.issued_at);
  const dayOf = (iso) => {
    return manilaDateString(new Date(iso));
  };

  if (paymentOnly && activeRole === "accountant") {
    const voidRequests = await loadRowsByRole("payment_void_requests", "payment_id,status", "created_at");
    voidRequests.filter((request) => request.status === "pending")
      .forEach((request) => pendingVoidPaymentIds.add(String(request.payment_id)));
    const cashPayments = allRows.filter((payment) => payment.status === "completed" && payment.method === "cash");
    const staffIds = [...new Set(cashPayments.map((payment) => payment.received_by).filter(Boolean))];
    const staffResult = staffIds.length
      ? await sb.from("profiles").select("id,full_name,email").in("id", staffIds)
      : { data: [], error: null };
    if (staffResult.error) console.error("Unable to load payment staff names:", staffResult.error);
    const staffNames = new Map((staffResult.data || []).map((staff) => [staff.id, staff.full_name || staff.email || "Staff"]));
    const dailyByStaff = new Map();
    cashPayments.forEach((payment) => {
      if (!payment.paid_at) return;
      const date = dayOf(payment.paid_at);
      const staffId = payment.received_by || "unknown";
      const key = `${date}|${staffId}`;
      const entry = dailyByStaff.get(key) || { date, staffId, total: 0, count: 0 };
      entry.total += Number(payment.amount || 0);
      entry.count += 1;
      dailyByStaff.set(key, entry);
    });
    const cashPanel = addPanel(content, "Daily cash summary", "Cash payments received by date and staff member.");
    makeTable(cashPanel, ["Date", "Staff member", "Payments", "Cash received"],
      [...dailyByStaff.values()].sort((a, b) => b.date.localeCompare(a.date) || a.staffId.localeCompare(b.staffId)),
      (entry, row) => {
        cell(row, formatDate(entry.date));
        cell(row, staffNames.get(entry.staffId) || (entry.staffId === "unknown" ? "Staff not recorded" : `Staff ${entry.staffId.slice(0, 8)}`));
        cell(row, entry.count);
        cell(row, currency(entry.total));
      });

    const [paidRows, reservations] = await Promise.all([
      Promise.resolve(allRows),
      loadRowsByRole("reservations", "id,check_out,status,guests(full_name,email),rooms(room_number)", "check_out")
    ]);
    const paidByInvoice = new Map();
    paidRows.filter((payment) => payment.status === "completed").forEach((payment) => {
      paidByInvoice.set(payment.invoice_id, (paidByInvoice.get(payment.invoice_id) || 0) + Number(payment.amount || 0));
    });
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Manila",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(new Date());
    const stayByReservation = new Map(reservations.map((reservation) => [reservation.id, reservation]));
    const outstandingBalances = invoices.filter((invoice) => invoice.status !== "void")
      .map((invoice) => ({
        invoice,
        stay: stayByReservation.get(invoice.reservation_id),
        paid: paidByInvoice.get(invoice.id) || 0,
        balance: Math.max(0, Number(invoice.total || 0) - (paidByInvoice.get(invoice.id) || 0))
      }))
      .filter((entry) => entry.balance > 0)
      .sort((a, b) => Number(b.stay?.check_out === today) - Number(a.stay?.check_out === today)
        || String(a.stay?.check_out || "").localeCompare(String(b.stay?.check_out || "")));
    const balancesPanel = addPanel(content, "Outstanding guest balances", "Guests with unpaid balances; check-outs today are listed first.");
    makeTable(balancesPanel, ["Invoice", "Guest", "Room", "Check-out", "Total", "Paid", "Balance"], outstandingBalances, (entry, row) => {
      cell(row, entry.invoice.invoice_number);
      cell(row, entry.stay?.guests?.full_name || "Guest");
      cell(row, entry.stay?.rooms?.room_number || "—");
      cell(row, entry.stay?.check_out === today ? `${formatDate(entry.stay.check_out)} · Today` : formatDate(entry.stay?.check_out));
      cell(row, currency(entry.invoice.total));
      cell(row, currency(entry.paid));
      cell(row, currency(entry.balance));
    });

  }

  if (paymentOnly && activeRole === "manager") await renderPaymentVoidApprovals(content, allRows);

  const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const yearsInData = [...new Set(allRows.map((record) => dateOf(record)).filter(Boolean).map((iso) => dayOf(iso).slice(0, 4)).concat(todayLocal().slice(0, 4)))].sort().reverse();
  const monthFilter = makeSelect("Month", "billMonth", [["", "All months"], ...monthNames.map((name, index) => [String(index + 1).padStart(2, "0"), name])], false);
  const yearFilter = makeSelect("Year", "billYear", [["", "All years"], ...yearsInData.map((year) => [year, year])], false);
  const clearDates = document.createElement("button");
  clearDates.type = "button";
  clearDates.className = "button button-outline button-small";
  clearDates.textContent = "Clear filter";
  const dateBar = document.createElement("div");
  dateBar.className = "toolbar";
  const exportBtn = document.createElement("button");
  exportBtn.type = "button";
  exportBtn.className = "button button-outline button-small";
  exportBtn.textContent = "Export CSV";
  dateBar.append(monthFilter.wrapper, yearFilter.wrapper, clearDates, exportBtn);
  let currentRows = allRows;
  exportBtn.addEventListener("click", () => {
    if (!currentRows.length) { notify("Nothing to export for this filter.", "error"); return; }
    const stamp = manilaDateString();
    if (paymentOnly) {
      downloadCsv(`payments-${stamp}.csv`, ["Invoice", "Amount", "Method", "Status", "Received"],
        currentRows.map((r) => [r.invoices?.invoice_number, Number(r.amount), humanize(r.method), humanize(r.status), formatManilaDateTime(r.paid_at)]));
    } else {
      downloadCsv(`invoices-${stamp}.csv`, ["Invoice", "Reservation", "Subtotal", "Total", "Status", "Issued"],
        currentRows.map((r) => [r.invoice_number, String(r.reservation_id).slice(0, 8).toUpperCase(), Number(r.subtotal), Number(r.total), humanize(r.status), formatManilaDate(r.issued_at)]));
    }
  });
  panel.appendChild(dateBar);
  const tableHost = document.createElement("div");
  panel.appendChild(tableHost);

  const drawTable = () => {
    tableHost.replaceChildren();
    const shown = allRows.filter((record) => {
      if (!dateOf(record)) return true;
      const day = dayOf(dateOf(record));
      return (!yearFilter.input.value || day.slice(0, 4) === yearFilter.input.value)
        && (!monthFilter.input.value || day.slice(5, 7) === monthFilter.input.value);
    });
    currentRows = shown;
    const count = document.createElement("p");
    count.className = "muted-note";
    count.textContent = `${shown.length} record(s)`;
    tableHost.appendChild(count);
    const tableHeaders = paymentOnly
      ? ["Invoice", "Amount", "Method", "Status", "Received", ...(activeRole === "accountant" ? ["Action"] : [])]
      : ["Invoice", "Reservation", "Subtotal", "Total", "Status", "Issued", "Receipt"];
    makeTable(tableHost, tableHeaders, shown, (record, row) => {
      if (paymentOnly) {
        cell(row, record.invoices?.invoice_number);
        cell(row, currency(record.amount));
        cell(row, humanize(record.method));
        cell(row, humanize(record.status));
        cell(row, formatManilaDateTime(record.paid_at));
        if (activeRole === "accountant") {
          const action = document.createElement("td");
          if (record.status === "void") {
            action.textContent = "Voided";
          } else if (record.status === "completed" && pendingVoidPaymentIds.has(String(record.id))) {
            action.textContent = "Void pending";
          } else if (record.status === "completed") {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "button button-outline button-small";
            button.textContent = "Request void";
            button.addEventListener("click", async () => {
              const askReason = window.ReservationDeskCore?.askReason;
              if (!askReason) return notify("The reason dialog is unavailable. Reload the page and try again.", "error");
              const reason = await askReason(`Explain why payment ${record.id} should be voided. A manager must approve the request.`);
              if (reason === null) return;
              button.disabled = true;
              const { error } = await sb.rpc("request_payment_void", { p_payment_id: record.id, p_reason: reason });
              if (error) {
                button.disabled = false;
                notify(error.message, "error");
                return;
              }
              notify("Void request sent to a manager for approval.");
              await renderModule("Payment");
            });
            action.appendChild(button);
          } else {
            action.textContent = "—";
          }
          row.appendChild(action);
        }
      } else {
        cell(row, record.invoice_number);
        cell(row, String(record.reservation_id).slice(0, 8).toUpperCase());
        cell(row, currency(record.subtotal));
        cell(row, currency(record.total));
        cell(row, humanize(record.status));
        cell(row, formatManilaDate(record.issued_at));
        const receiptCell = document.createElement("td");
        const receiptBtn = document.createElement("button");
        receiptBtn.type = "button";
        receiptBtn.className = "button button-outline button-small";
        receiptBtn.textContent = "Print receipt";
        receiptBtn.addEventListener("click", () => printReceipt(record, receiptBtn));
        receiptCell.appendChild(receiptBtn);
        row.appendChild(receiptCell);
      }
    });
  };
  [monthFilter.input, yearFilter.input].forEach((input) => input.addEventListener("change", drawTable));
  clearDates.addEventListener("click", () => {
    monthFilter.input.value = "";
    yearFilter.input.value = "";
    drawTable();
  });
  drawTable();
}


// Renders the feedback view or data.
async function renderFeedback(content, title = "Guest feedback") {
  const panel = addPanel(content, title, "Guest reviews help the team understand and improve each stay.");
  if (activeRole === "guest") {
    const rating = makeSelect("Rating", "feedbackRating", [["5", "5 · Excellent"], ["4", "4 · Very good"], ["3", "3 · Good"], ["2", "2 · Fair"], ["1", "1 · Poor"]]);
    const comments = makeInput("Comments", "feedbackComments", "textarea", false);
    makeForm(panel, [rating, comments], "Submit feedback", async (form) => {
      const { data: guest, error: guestError } = await sb.from("guests").select("id").eq("profile_id", currentUser.id).single();
      if (guestError) { notify(guestError.message, "error"); return; }
      const { error } = await sb.from("feedback").insert({
        guest_id: guest.id, rating: Number(rating.input.value), comments: comments.input.value.trim() || null
      });
      if (error) notify(error.message, "error");
      else { notify("Thank you for your feedback."); form.reset(); }
    });
  }
  const rows = await loadRowsByRole("feedback", "id,rating,comments,created_at,guests(full_name)", "created_at");
  makeTable(panel, ["Guest", "Rating", "Comments", "Date"], rows, (record, row) => {
    cell(row, record.guests?.full_name || "Guest");
    cell(row, `${record.rating} / 5`);
    cell(row, record.comments);
    cell(row, formatManilaDate(record.created_at));
  });

  if (!["manager", "admin"].includes(activeRole)) return;
  const complaints = await loadRowsByRole(
    "guest_complaints",
    "id,guest_profile_id,guest_name,room_number,category,description,status,staff_reply,resolution_note,assigned_to,is_escalated,escalation_reason,created_at,resolved_at",
    "created_at"
  );
  const assignedIds = [...new Set(complaints.map((item) => item.assigned_to).filter(Boolean))];
  const handlers = assignedIds.length
    ? await sb.from("profiles").select("id,full_name,email").in("id", assignedIds)
    : { data: [], error: null };
  if (handlers.error) console.error("Unable to load complaint handlers:", handlers.error);
  const handlerNames = new Map((handlers.data || []).map((profile) => [profile.id, profile.full_name || profile.email || "Staff"]));
  const overdueAfter = 24 * 60 * 60 * 1000;
  const overdue = (item) => item.status !== "resolved" && Date.now() - Date.parse(item.created_at) >= overdueAfter;
  const escalated = complaints.filter((item) => item.is_escalated || overdue(item));
  const resolvedTimes = complaints
    .filter((item) => item.status === "resolved" && item.resolved_at)
    .map((item) => Math.max(0, Date.parse(item.resolved_at) - Date.parse(item.created_at)) / 60000);
  const averageMinutes = resolvedTimes.length
    ? Math.round(resolvedTimes.reduce((sum, value) => sum + value, 0) / resolvedTimes.length)
    : null;

  const reportPanel = addPanel(content, "Complaint reports", "Common issues, repeat rooms, escalation and resolution time.");
  const complaintFrom = makeInput("From", "complaintReportFrom", "date", false);
  const complaintTo = makeInput("To", "complaintReportTo", "date", false);
  const exportComplaints = document.createElement("button");
  exportComplaints.type = "button";
  exportComplaints.className = "button button-outline button-small";
  exportComplaints.textContent = "Export complaint report";
  const complaintReportToolbar = document.createElement("div");
  complaintReportToolbar.className = "toolbar";
  complaintReportToolbar.append(complaintFrom.wrapper, complaintTo.wrapper, exportComplaints);
  reportPanel.appendChild(complaintReportToolbar);
  exportComplaints.addEventListener("click", () => {
    const from = complaintFrom.input.value;
    const to = complaintTo.input.value;
    if (from && to && from > to) {
      notify("The report start date must be on or before its end date.", "error");
      return;
    }
    const filtered = complaints.filter((item) => {
      const date = String(item.created_at || "").slice(0, 10);
      return (!from || date >= from) && (!to || date <= to);
    });
    if (!filtered.length) {
      notify("No complaints match that date range.", "error");
      return;
    }
    downloadCsv(`complaints-${from || "all"}-to-${to || "all"}.csv`,
      ["Complaint ID", "Guest", "Room", "Category", "Description", "Status", "Staff reply", "Resolution", "Submitted", "Resolved"],
      filtered.map((item) => [item.id, item.guest_name, item.room_number, humanize(item.category), item.description,
        humanize(item.status), item.staff_reply, item.resolution_note, item.created_at, item.resolved_at]));
  });
  const metrics = document.createElement("div");
  metrics.className = "stat-grid";
  const addMetric = (label, value) => {
    const item = document.createElement("article");
    item.className = "stat-card";
    const title = document.createElement("span");
    title.textContent = label;
    const number = document.createElement("strong");
    number.textContent = value;
    item.append(title, number);
    metrics.appendChild(item);
  };
  addMetric("All complaints", String(complaints.length));
  addMetric("Escalated / overdue", String(escalated.length));
  addMetric("Average resolution", averageMinutes === null ? "—" : `${(averageMinutes / 60).toFixed(1)} h`);
  reportPanel.appendChild(metrics);

  const categoryCounts = new Map();
  const roomCounts = new Map();
  complaints.forEach((item) => {
    categoryCounts.set(item.category, (categoryCounts.get(item.category) || 0) + 1);
    if (item.room_number) roomCounts.set(item.room_number, (roomCounts.get(item.room_number) || 0) + 1);
  });
  const reports = document.createElement("p");
  reports.className = "muted-note";
  const commonCategory = [...categoryCounts].sort((a, b) => b[1] - a[1])[0];
  const repeatRooms = [...roomCounts].filter(([, count]) => count > 1).sort((a, b) => b[1] - a[1]);
  reports.textContent = `Most reported: ${commonCategory ? `${humanize(commonCategory[0])} (${commonCategory[1]})` : "—"}. Repeat-problem rooms: ${repeatRooms.length ? repeatRooms.map(([room, count]) => `${room} (${count})`).join(", ") : "—"}.`;
  reportPanel.appendChild(reports);

  const allComplaintsPanel = addPanel(content, "All complaints", "Every complaint with its current owner and status.");
  makeTable(allComplaintsPanel, ["Guest / Room", "Category", "Issue", "Submitted", "Status", "Handled by"], complaints, (item, row) => {
    cell(row, `${item.guest_name || "Guest"}${item.room_number ? ` · Room ${item.room_number}` : ""}`);
    cell(row, humanize(item.category));
    cell(row, item.description);
    cell(row, formatDate(item.created_at));
    cell(row, humanize(item.status));
    cell(row, handlerNames.get(item.assigned_to) || "Unassigned");
  });

  const escalationPanel = addPanel(content, "Escalated complaints", "Staff complaints, billing disputes, and complaints open for at least 24 hours.");
  const actionPanel = addPanel(content, "Complaint details", "Review the complaint and record a staff response.");
  actionPanel.hidden = true;
  makeTable(escalationPanel, ["Guest / Room", "Category", "Issue", "Status", "Handled by", "Escalation", "Action"], escalated, (item, row) => {
    cell(row, `${item.guest_name || "Guest"}${item.room_number ? ` · Room ${item.room_number}` : ""}`);
    cell(row, humanize(item.category));
    cell(row, item.description);
    cell(row, humanize(item.status));
    cell(row, handlerNames.get(item.assigned_to) || "Unassigned");
    cell(row, item.escalation_reason || (overdue(item) ? "Over 24 hours" : "—"));
    const action = document.createElement("td");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button button-outline button-small";
    button.textContent = "Handle";
    button.addEventListener("click", () => {
      actionPanel.replaceChildren();
      const heading = document.createElement("h3");
      heading.textContent = `${item.guest_name || "Guest"}${item.room_number ? ` · Room ${item.room_number}` : ""} · ${humanize(item.category)}`;
      const description = document.createElement("p");
      description.textContent = item.description;
      actionPanel.append(heading, description);
      const status = makeSelect("Status", `managerComplaintStatus-${item.id}`, [
        ["submitted", "Submitted"], ["in_progress", "In Progress"], ["resolved", "Resolved"]
      ]);
      status.input.value = item.status;
      const reply = makeInput("Reply to guest", `managerComplaintReply-${item.id}`, "textarea", false);
      reply.input.value = item.staff_reply || "";
      const resolution = makeInput("Resolution note (required to resolve)", `managerComplaintResolution-${item.id}`, "textarea", false);
      resolution.input.value = item.resolution_note || "";
      makeForm(actionPanel, [status, reply, resolution], "Save complaint update", async () => {
        if (status.input.value === "resolved" && !resolution.input.value.trim()) {
          notify("Add a resolution note before closing this complaint.", "error");
          resolution.input.focus();
          return;
        }
        const { error } = await sb.from("guest_complaints").update({
          status: status.input.value,
          staff_reply: reply.input.value.trim() || item.staff_reply,
          resolution_note: status.input.value === "resolved" ? resolution.input.value.trim() : item.resolution_note,
          assigned_to: currentUser.id,
          resolved_at: status.input.value === "resolved" ? new Date().toISOString() : null,
          updated_at: new Date().toISOString()
        }).eq("id", item.id);
        if (error) return notify(error.message, "error");
        notify("Complaint update saved.");
        await renderModule("Customer Feedback");
      });
      actionPanel.hidden = false;
      actionPanel.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    action.appendChild(button);
    row.appendChild(action);
  });
}

// Renders the reports view or data.
async function renderReports(content, title = "Reports") {
  const { content: page } = setContentTitle(title, "Live operational summaries.");
  const definitions = activeRole === "guest"
    ? [["My reservations", "reservations", "id,status", (rows) => String(rows.length)]]
    : activeRole === "housekeeping"
      ? [["My housekeeping tasks", "housekeeping_tasks", "id,status", (rows) => String(rows.length)]]
      : activeRole === "maintenance"
        ? [["My maintenance assignments", "maintenance_requests", "id,status", (rows) => String(rows.length)]]
        : activeRole === "accountant"
        ? [
          ["Invoices issued", "invoices", "id,status", (rows) => String(rows.filter((item) => item.status !== "void").length)],
          ["Unpaid or part-paid", "invoices", "id,status", (rows) => String(rows.filter((item) => ["unpaid", "partial", "partially_paid"].includes(item.status)).length)]
        ]
        : [
          ["Rooms", "rooms", "id", (rows) => String(rows.length)],
          ["Reservations", "reservations", "id,status", (rows) => String(rows.length)],
          ["Open maintenance", "maintenance_requests", "id,status", (rows) => String(rows.filter((item) => ["open", "in_progress"].includes(item.status)).length)]
        ];
  const stats = document.createElement("div");
  stats.className = "stat-grid";
  for (const [label, table, selection, summarize] of definitions) {
    if (table === "maintenance_requests" && !["admin", "manager", "maintenance"].includes(activeRole)) continue;
    let records;
    if (activeRole === "maintenance" && table === "maintenance_requests") {
      const { data, error } = await sb.from(table).select(selection).eq("assigned_to", currentUser.id);
      if (error) throw new Error(error.message);
      records = data || [];
    } else {
      records = await loadRowsByRole(table, selection);
    }
    const card = document.createElement("div");
    card.className = "stat-card";
    const text = document.createElement("span");
    text.textContent = label;
    const value = document.createElement("strong");
    value.textContent = summarize(records);
    card.append(text, value);
    stats.appendChild(card);
  }
  const summary = addPanel(page, "Operations summary");
  summary.appendChild(stats);
  if (["admin", "manager", "accountant"].includes(activeRole)) {
    // Completed payments only. Paged loader, so a long payment history is never cut off.
    const payments = await loadAllRows("payments", "amount,paid_at", (query) => query.eq("status", "completed"), "paid_at");
    const dayOf = (iso) => {
      return manilaDateString(new Date(iso));
    };
    const byMonth = new Map();
    payments.forEach((item) => {
      if (!item.paid_at) return;
      const key = dayOf(item.paid_at).slice(0, 7);
      const entry = byMonth.get(key) || [0, 0];
      entry[0] += Number(item.amount);
      entry[1] += 1;
      byMonth.set(key, entry);
    });
    const thisYear = todayLocal().slice(0, 4);
    const years = [...new Set([...byMonth.keys()].map((key) => key.slice(0, 4)).concat(thisYear))].sort().reverse();
    const sumOf = (keys) => keys.reduce((acc, key) => {
      const entry = byMonth.get(key) || [0, 0];
      return [acc[0] + entry[0], acc[1] + entry[1]];
    }, [0, 0]);

    // Month by month, for the chosen year
    const monthPanel = addPanel(page, "Payments per month");
    const yearField = makeSelect("Year", "payYear", years.map((year) => [year, year]), false);
    yearField.input.value = thisYear;
    const toolbar = document.createElement("div");
    toolbar.className = "toolbar";
    toolbar.appendChild(yearField.wrapper);
    const exportMonths = document.createElement("button");
    exportMonths.type = "button";
    exportMonths.className = "button button-outline button-small";
    exportMonths.textContent = "Export CSV";
    toolbar.appendChild(exportMonths);
    let monthRows = [];
    const monthBox = document.createElement("div");
    monthPanel.append(toolbar, monthBox);
    const drawMonths = () => {
      monthBox.replaceChildren();
      const year = yearField.input.value;
      const keys = Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`);
      const rows = keys.map((key, index) => {
        const [total, count] = byMonth.get(key) || [0, 0];
        return { label: formatManilaDate(new Date(Date.UTC(Number(year), index, 1, 12)), { month: "long" }), total, count };
      });
      const [yearTotal, yearCount] = sumOf(keys);
      rows.push({ label: `Total for ${year}`, total: yearTotal, count: yearCount });
      monthRows = rows;
      makeTable(monthBox, ["Month", "Payments", "Collected"], rows, (item, row) => {
        cell(row, item.label);
        cell(row, String(item.count));
        cell(row, currency(item.total));
      });
    };
    yearField.input.addEventListener("change", drawMonths);
    exportMonths.addEventListener("click", () => {
      downloadCsv(`payments-per-month-${yearField.input.value}.csv`, ["Month", "Payments", "Collected"],
        monthRows.map((item) => [item.label, item.count, Number(item.total.toFixed(2))]));
    });
    drawMonths();

    // Year by year
    const yearPanel = addPanel(page, "Payments per year");
    const yearRows = years.map((year) => {
      const [total, count] = sumOf([...byMonth.keys()].filter((key) => key.startsWith(year)));
      return { label: year, total, count };
    });
    const [allTotal, allCount] = sumOf([...byMonth.keys()]);
    yearRows.push({ label: "All time", total: allTotal, count: allCount });
    makeTable(yearPanel, ["Year", "Payments", "Collected"], yearRows, (item, row) => {
      cell(row, item.label);
      cell(row, String(item.count));
      cell(row, currency(item.total));
    });

    // Invoices that still have a balance
    const owedPanel = addPanel(page, "Unpaid invoices");
    const [allInvoices, allPaid, stays] = await Promise.all([
      loadAllRows("invoices", "id,invoice_number,reservation_id,total,status,issued_at", (query) => query.neq("status", "void"), "issued_at"),
      loadAllRows("payments", "invoice_id,amount", (query) => query.eq("status", "completed"), "paid_at"),
      loadAllRows("reservations", "id,guests(full_name),rooms(room_number)", (query) => query, "check_in")
    ]);
    const paidMap = new Map();
    allPaid.forEach((p) => paidMap.set(p.invoice_id, (paidMap.get(p.invoice_id) || 0) + Number(p.amount)));
    const owed = allInvoices
      .map((inv) => ({ inv, paid: paidMap.get(inv.id) || 0, stay: stays.find((r) => r.id === inv.reservation_id) }))
      .filter((item) => Number(item.inv.total) - item.paid > 0);
    makeTable(owedPanel, ["Invoice", "Guest", "Room", "Total", "Paid", "Balance", "Issued"], owed, (item, row) => {
      cell(row, item.inv.invoice_number);
      cell(row, item.stay?.guests?.full_name || "Guest");
      cell(row, item.stay?.rooms?.room_number || "—");
      cell(row, currency(item.inv.total));
      cell(row, currency(item.paid));
      cell(row, currency(Number(item.inv.total) - item.paid));
      cell(row, formatManilaDate(item.inv.issued_at));
    });

    if (activeRole === "manager") {
      const reportPanel = addPanel(page, "Occupancy and revenue by date");
      const start = makeInput("From", "occupancyRevenueFrom", "date", false);
      const end = makeInput("To", "occupancyRevenueTo", "date", false);
      const defaultStart = new Date(`${todayLocal()}T00:00:00`);
      defaultStart.setDate(defaultStart.getDate() - 6);
      start.input.value = `${defaultStart.getFullYear()}-${String(defaultStart.getMonth() + 1).padStart(2, "0")}-${String(defaultStart.getDate()).padStart(2, "0")}`;
      end.input.value = todayLocal();
      const runReport = document.createElement("button");
      runReport.type = "button";
      runReport.className = "button button-outline button-small";
      runReport.textContent = "Apply dates";
      const exportReport = document.createElement("button");
      exportReport.type = "button";
      exportReport.className = "button button-outline button-small";
      exportReport.textContent = "Export CSV";
      const dateToolbar = document.createElement("div");
      dateToolbar.className = "toolbar";
      dateToolbar.append(start.wrapper, end.wrapper, runReport, exportReport);
      reportPanel.appendChild(dateToolbar);
      const reportTable = document.createElement("div");
      reportPanel.appendChild(reportTable);
      const [reservations, rooms] = await Promise.all([
        loadAllRows("reservations", "room_id,check_in,check_out,status", (query) => query, "check_in"),
        loadAllRows("rooms", "id,status", (query) => query, "id")
      ]);
      const serviceableRooms = rooms.filter((room) => !["maintenance", "out_of_service", "inactive"].includes(room.status)).length;
      let reportRows = [];
      const drawOccupancyReport = () => {
        const from = start.input.value;
        const to = end.input.value;
        if (!from || !to || from > to) {
          notify("Choose a valid date range.", "error");
          return;
        }
        const cursor = new Date(`${from}T00:00:00`);
        const last = new Date(`${to}T00:00:00`);
        reportRows = [];
        while (cursor <= last) {
          const date = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}`;
          const occupied = new Set(reservations
            .filter((reservation) => ["reserved", "checked_in", "checked_out"].includes(reservation.status)
              && reservation.check_in <= date && date < reservation.check_out)
            .map((reservation) => String(reservation.room_id))).size;
          const collected = payments
            .filter((payment) => payment.paid_at && dayOf(payment.paid_at) === date)
            .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
          reportRows.push({ date, occupied, capacity: serviceableRooms, occupancy: serviceableRooms ? `${Math.round(occupied / serviceableRooms * 100)}%` : "—", collected });
          cursor.setDate(cursor.getDate() + 1);
        }
        reportTable.replaceChildren();
        makeTable(reportTable, ["Date", "Rooms occupied", "Serviceable rooms", "Occupancy", "Payments received"], reportRows, (item, row) => {
          cell(row, formatDate(item.date));
          cell(row, item.occupied);
          cell(row, item.capacity);
          cell(row, item.occupancy);
          cell(row, currency(item.collected));
        });
      };
      runReport.addEventListener("click", drawOccupancyReport);
      exportReport.addEventListener("click", () => {
        if (!reportRows.length) return notify("Apply a valid date range before exporting.", "error");
        downloadCsv(`occupancy-revenue-${start.input.value}-to-${end.input.value}.csv`,
          ["Date", "Rooms occupied", "Serviceable rooms", "Occupancy", "Payments received"],
          reportRows.map((item) => [item.date, item.occupied, item.capacity, item.occupancy, Number(item.collected.toFixed(2))]));
      });
      drawOccupancyReport();
    }
  }
}

// Renders the accountant audit report view or data.
async function renderAccountantAuditReport(panel) {
  panel.classList.add("accountant-audit-report");
  const actionText = { INSERT: "Added", UPDATE: "Changed", DELETE: "Removed" };
  const tableText = { payments: "Payment", invoices: "Invoice", service_usage: "Service charge", services: "Service" };

  const describe = (record) => {
    const details = record.details || {};
    const money = (value) => (value === undefined || value === null ? "" : currency(value));
    if (record.table_name === "payments") return [money(details.amount), details.method ? humanize(details.method) : "", details.invoice_id ? `invoice #${details.invoice_id}` : ""].filter(Boolean).join(" · ");
    if (record.table_name === "invoices") return [details.invoice_number, money(details.total), details.status ? humanize(details.status) : ""].filter(Boolean).join(" · ");
    if (record.table_name === "service_usage") return [details.quantity ? `Qty ${details.quantity}` : "", details.unit_price !== undefined ? `at ${money(details.unit_price)}` : "", details.invoice_id ? `invoice #${details.invoice_id}` : "not invoiced"].filter(Boolean).join(" · ");
    if (record.table_name === "services") return [details.name, money(details.unit_price), details.active === false ? "Inactive" : ""].filter(Boolean).join(" · ");
    return "";
  };

  const filter = makeSelect("Date range", "auditLogDateFilter", [
    ["today", "Today"], ["week", "This week"], ["month", "This month"], ["custom", "Custom"]
  ], false);
  filter.input.value = "month";
  const from = makeInput("From", "auditLogFrom", "date", false);
  const to = makeInput("To", "auditLogTo", "date", false);
  const customRange = document.createElement("div");
  customRange.className = "accountant-custom-range";
  customRange.append(from.wrapper, to.wrapper);
  customRange.hidden = false;

  const apply = document.createElement("button");
  apply.type = "button";
  apply.className = "button button-outline button-small";
  apply.textContent = "Apply";
  const exportButton = document.createElement("button");
  exportButton.type = "button";
  exportButton.className = "button button-outline button-small";
  exportButton.textContent = "Export CSV";
  const printButton = document.createElement("button");
  printButton.type = "button";
  printButton.className = "button button-outline button-small";
  printButton.textContent = "Print report";

  const toolbar = document.createElement("div");
  toolbar.className = "toolbar accountant-audit-toolbar";
  toolbar.append(filter.wrapper, customRange, apply, exportButton, printButton);
  panel.appendChild(toolbar);

  const stats = document.createElement("div");
  stats.className = "stat-grid";
  panel.appendChild(stats);
  const recordPanel = document.createElement("section");
  recordPanel.className = "accountant-audit-breakdown";
  const recordHeading = document.createElement("h2");
  recordHeading.textContent = "Activities by record type and action";
  const recordBody = document.createElement("div");
  recordPanel.append(recordHeading, recordBody);

  const userPanel = document.createElement("section");
  userPanel.className = "accountant-audit-breakdown";
  const userHeading = document.createElement("h2");
  userHeading.textContent = "Activities by user";
  const userBody = document.createElement("div");
  userPanel.append(userHeading, userBody);

  const logPanel = document.createElement("section");
  logPanel.className = "accountant-audit-breakdown";
  const logHeading = document.createElement("h2");
  logHeading.textContent = "Activity log";
  const logBody = document.createElement("div");
  logPanel.append(logHeading, logBody);
  panel.append(recordPanel, userPanel, logPanel);

  let selectedRange = null;
  let auditRows = [];
  let csvRows = [];
  let recordBreakdown = [];
  let userBreakdown = [];
  let summaryCards = [];

  const noActivity = document.createElement("p");
  noActivity.className = "accountant-audit-empty";
  noActivity.textContent = "No activity in this date range.";
  noActivity.hidden = true;
  panel.insertBefore(noActivity, stats);

  const monthBounds = (today) => {
    const start = `${today.slice(0, 7)}-01`;
    const year = Number(start.slice(0, 4));
    const month = Number(start.slice(5, 7));
    const next = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
    return [start, next];
  };

  const presetLabel = () => {
    if (filter.input.value === "today") return "Today";
    if (filter.input.value === "week") return "This week";
    if (filter.input.value === "month") return "This month";
    return "Custom";
  };

  const getRange = () => {
    if (!from.input.value || !to.input.value) return { error: "Choose both a From and To date." };
    if (from.input.value > to.input.value) return { error: "From date must be on or before To date." };
    const label = presetLabel();
    return {
      start: from.input.value,
      endExclusive: calendarDateOffset(to.input.value, 1),
      label: `${label} · ${formatDate(from.input.value)} to ${formatDate(to.input.value)}`
    };
  };

  const syncPresetDates = () => {
    const today = manilaDateString();
    if (filter.input.value === "today") {
      from.input.value = today;
      to.input.value = today;
    } else if (filter.input.value === "week") {
      const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
      from.input.value = calendarDateOffset(today, -((weekday + 6) % 7));
      to.input.value = today;
    } else if (filter.input.value === "month") {
      const [start, next] = monthBounds(today);
      from.input.value = start;
      to.input.value = calendarDateOffset(next, -1);
    }
  };

  const nameOf = (record, names) => {
    const id = record.actor_id || record.user_id;
    if (!id) return "System";
    return names.get(id) || "Deleted user";
  };

  const draw = async () => {
    const range = getRange();
    if (range.error) {
      notify(range.error, "error");
      return;
    }
    selectedRange = range;
    stats.replaceChildren();
    recordBody.replaceChildren();
    userBody.replaceChildren();
    logBody.replaceChildren();

    try {
      const startIso = manilaMidnightIso(range.start);
      const endIso = manilaMidnightIso(range.endExclusive);
      const [logs, payments, invoices, serviceUsage] = await Promise.all([
        loadAllRows("audit_logs", "id,actor_id,user_id,action,table_name,record_id,details,created_at", (q) => q
          .in("table_name", ["invoices", "payments", "service_usage", "services"])
          .gte("created_at", startIso)
          .lt("created_at", endIso), "created_at"),
        loadAllRows("payments", "id,amount,status,paid_at", (q) => q
          .gte("paid_at", startIso)
          .lt("paid_at", endIso), "paid_at"),
        loadAllRows("invoices", "id,status,issued_at", (q) => q
          .gte("issued_at", startIso)
          .lt("issued_at", endIso), "issued_at"),
        loadAllRows("service_usage", "id,used_at", (q) => q
          .gte("used_at", startIso)
          .lt("used_at", endIso), "used_at")
      ]);

      auditRows = logs;
      const names = new Map();
      const { data: people, error: peopleError } = await sb.rpc("get_financial_audit_users");
      if (peopleError) throw new Error(`Unable to load audit user names: ${peopleError.message}`);
      (people || []).forEach((person) => {
        const name = String(person.full_name || "").trim();
        const role = String(person.role_name || "").trim();
        names.set(person.user_id, name
          ? `${name}${role ? ` (${humanize(role)})` : ""}`
          : "Deleted user");
      });

      const completedPayments = payments.filter((payment) => payment.status === "completed");
      const voidedPayments = payments.filter((payment) => payment.status === "void");
      const totalCollected = completedPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
      summaryCards = [
        ["Total activities", String(auditRows.length)],
        ["Payments recorded", String(payments.length)],
        ["Total collected", currency(totalCollected)],
        ["Voided payments", String(voidedPayments.length)],
        ["Invoices issued (record count)", String(invoices.length)],
        ["Service charges added (record count)", String(serviceUsage.length)]
      ];
      summaryCards.forEach(([label, value]) => {
        const card = document.createElement("div");
        card.className = "stat-card";
        const text = document.createElement("span");
        text.textContent = label;
        const strong = document.createElement("strong");
        strong.textContent = value;
        card.append(text, strong);
        stats.appendChild(card);
      });

      recordBreakdown = ["invoices", "payments", "service_usage", "services"].map((tableName) => {
        const counts = { Added: 0, Changed: 0, Removed: 0 };
        auditRows.filter((record) => record.table_name === tableName).forEach((record) => {
          const action = actionText[String(record.action).toUpperCase()] || "Changed";
          counts[action] += 1;
        });
        return { label: tableText[tableName], ...counts, total: counts.Added + counts.Changed + counts.Removed };
      });
      makeTable(recordBody, ["Record type", "Added", "Changed", "Removed", "Total"], recordBreakdown, (item, row) => {
        cell(row, item.label);
        cell(row, String(item.Added));
        cell(row, String(item.Changed));
        cell(row, String(item.Removed));
        cell(row, String(item.total));
      });

      const userCounts = new Map();
      auditRows.forEach((record) => {
        const name = nameOf(record, names);
        userCounts.set(name, (userCounts.get(name) || 0) + 1);
      });
      userBreakdown = [...userCounts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
      makeTable(userBody, ["User", "Activities"], userBreakdown, (item, row) => {
        cell(row, item.name);
        cell(row, String(item.count));
      });

      csvRows = auditRows.map((record) => {
        const name = nameOf(record, names);
        return [
          formatManilaDateTime(record.created_at),
          name,
          actionText[String(record.action).toUpperCase()] || humanize(record.action),
          `${tableText[record.table_name] || humanize(record.table_name)} ${record.record_id ? "#" + record.record_id : ""}`.trim(),
          describe(record)
        ];
      });
      const activityCount = auditRows.length + payments.length + invoices.length + serviceUsage.length;
      noActivity.hidden = activityCount !== 0;
      makeTable(logBody, ["Time", "Who", "Action", "What", "Details"], auditRows.map((record) => ({ record, name: nameOf(record, names) })), (item, row) => {
        cell(row, formatManilaDateTime(item.record.created_at));
        cell(row, item.name);
        cell(row, actionText[String(item.record.action).toUpperCase()] || humanize(item.record.action));
        cell(row, `${tableText[item.record.table_name] || humanize(item.record.table_name)} ${item.record.record_id ? "#" + item.record.record_id : ""}`.trim());
        cell(row, describe(item.record));
      });
    } catch (error) {
      notify(`Unable to load the audit report: ${error.message}`, "error");
    }
  };

  filter.input.addEventListener("change", () => {
    if (filter.input.value === "custom") {
      customRange.hidden = false;
      return;
    }
    syncPresetDates();
    draw();
  });

  from.input.addEventListener("change", () => {
    filter.input.value = "custom";
  });
  to.input.addEventListener("change", () => {
    filter.input.value = "custom";
  });
  apply.addEventListener("click", draw);

  syncPresetDates();

  exportButton.addEventListener("click", async () => {
    const range = getRange();
    if (range.error) return notify(range.error, "error");
    await draw();
    downloadCsv(`accountant-audit-log-${range.start}-to-${to.input.value}.csv`, ["Time", "Who", "Action", "What", "Details"], csvRows);
  });

  printButton.addEventListener("click", async () => {
    const range = getRange();
    if (range.error) return notify(range.error, "error");
    if (typeof printDocument !== "function") return notify("Printing is unavailable: the shared print module is not loaded.", "error");
    await draw();
    const generator = document.getElementById("userName")?.textContent || currentUser?.email || "Accountant";
    printDocument({
      heading: "Accountant audit report",
      reference: selectedRange.label,
      sections: [
        { title: "Report details", rows: [["Date range", selectedRange.label], ["Generated by", generator], ["Generated at", formatManilaDateTime(new Date())]] },
        { title: "Summary", rows: summaryCards.map(([label, value]) => [label, value]) },
        { title: "Activities by record type and action", table: { headers: ["Record type", "Added", "Changed", "Removed", "Total"], rows: recordBreakdown.map((item) => [item.label, item.Added, item.Changed, item.Removed, item.total]) } },
        { title: "Activities by user", table: { headers: ["User", "Activities"], rows: userBreakdown.map((item) => [item.name, item.count]) } }
      ],
      footer: "LUNARA · Hotel & Resort · Financial Audit Log"
    });
  });

  await draw();
}

// Renders the audit logs view or data.
async function renderAuditLogs(content, title = "Audit logs") {
  const managerView = activeRole === "manager";
  const accountantView = activeRole === "accountant";
  const panel = addPanel(content, title, managerView
    ? "Recent operational activity, excluding authentication events."
    : accountantView ? "Audit history and financial summary for the selected date range." : "Append-only event history for important operational record changes.");
  if (accountantView) {
    await renderAccountantAuditReport(panel);
    return;
  }
  let query = sb.from("audit_logs").select("id,actor_id,user_id,action,table_name,record_id,details,created_at").order("created_at", { ascending: false });
  if (managerView) query = query.neq("table_name", "auth_events").limit(100);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const rows = data || [];

  // Who did it: names when the role may read profiles, otherwise a short id
  const ids = [...new Set(rows.map((r) => r.actor_id || r.user_id).filter(Boolean))];
  const names = new Map();
  if (ids.length) {
    const { data: people } = await sb.from("profiles").select("id,full_name,email").in("id", ids);
    (people || []).forEach((p) => names.set(p.id, p.full_name || p.email));
  }
  const whoOf = (r) => {
    const id = r.actor_id || r.user_id;
    if (!id) return "System";
    return names.get(id) || `User ${String(id).slice(0, 8)}`;
  };

  const actionText = { INSERT: "Added", UPDATE: "Changed", DELETE: "Removed" };
  const tableText = { payments: "Payment", invoices: "Invoice", service_usage: "Service charge", services: "Service", discounts: "Discount" };
  const describe = (r) => {
    const d = r.details || {};
    const money = (v) => (v === undefined || v === null ? "" : currency(v));
    if (r.table_name === "payments") return [money(d.amount), d.method ? humanize(d.method) : "", d.invoice_id ? `invoice #${d.invoice_id}` : ""].filter(Boolean).join(" · ");
    if (r.table_name === "invoices") return [d.invoice_number, money(d.total), d.status ? humanize(d.status) : ""].filter(Boolean).join(" · ");
    if (r.table_name === "service_usage") return [d.quantity ? `Qty ${d.quantity}` : "", d.unit_price !== undefined ? `at ${money(d.unit_price)}` : "", d.invoice_id ? `invoice #${d.invoice_id}` : "not invoiced"].filter(Boolean).join(" · ");
    if (r.table_name === "services") return [d.name, money(d.unit_price), d.active === false ? "Inactive" : ""].filter(Boolean).join(" · ");
    return "";
  };

  makeTable(panel, ["Time", "Who", "Action", "What", "Details"], rows, (record, row) => {
    cell(row, formatManilaDateTime(record.created_at));
    cell(row, whoOf(record));
    cell(row, actionText[record.action] || humanize(record.action));
    cell(row, `${tableText[record.table_name] || humanize(record.table_name)} ${record.record_id ? "#" + record.record_id : ""}`.trim());
    cell(row, describe(record));
  });
}