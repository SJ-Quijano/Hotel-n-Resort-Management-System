async function renderBilling(content, paymentOnly = false) {
  const panel = addPanel(content, paymentOnly ? "Payments" : "Billing & invoices", "Invoices and payment records are restricted to authorized financial roles and each guest's own records.");
  const invoices = await loadRowsByRole("invoices", "id,invoice_number,reservation_id,subtotal,tax_amount,total,status,issued_at", "issued_at");
  if (!paymentOnly && ["manager", "accountant", "receptionist"].includes(activeRole)) {
    const reservations = await loadRowsByRole("reservations", "id,check_in,check_out,status,guests(full_name),rooms(room_number)", "check_in");
    const candidates = reservations.filter((reservation) =>
      !invoices.some((invoice) => invoice.reservation_id === reservation.id)
      && !["cancelled", "no_show"].includes(reservation.status)
    );
    if (["manager", "accountant", "receptionist"].includes(activeRole)) {
      const services = await loadRowsByRole("services", "id,name,unit_price", "name");
      if (activeRole !== "accountant") {
      // Every confirmed or in-house stay, with or without an invoice. Guests staying now come first.
      const activeReservations = reservations
        .filter((item) => ["reserved", "checked_in"].includes(item.status))
        .sort((a, b) => (a.status === "checked_in" ? 0 : 1) - (b.status === "checked_in" ? 0 : 1));
      const serviceReservation = makeSelect("Reservation", "serviceReservation", activeReservations.map((item) => [item.id, `${item.guests?.full_name || "Guest"} · ${item.rooms?.room_number || ""} · ${formatDate(item.check_in)}${item.status === "checked_in" ? " · In house" : ""}`]));
      const service = makeSelect("Service", "usageService", services.map((item) => [item.id, `${item.name} · ${currency(item.unit_price)}`]));
      const quantity = makeInput("Quantity", "serviceQuantity", "number");
      quantity.input.min = "1";
      quantity.input.max = "1000";
      quantity.input.step = "1";
      quantity.input.value = "1";
      const usagePanel = addPanel(content, "Post a guest service", "The database uses the configured service price, not a price supplied by the browser.");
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
      const chargePanel = addPanel(content, "Service charges posted", "Everything charged to guests' stays so far, newest first.");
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
        const td = cell(row, "");
        if (["manager", "admin"].includes(activeRole) && !c.invoice_id) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "btn btn-small";
          btn.textContent = "Remove";
          btn.addEventListener("click", async () => {
            if (!window.confirm("Remove this service charge?")) return;
            const { error } = await sb.rpc("delete_service_usage", { p_id: c.id });
            if (error) { notify(error.message, "error"); return; }
            notify("Service charge removed.");
            await renderModule("Billing");
          });
          td.appendChild(btn);
        }
      });

      // Invoice extras: services posted after the room invoice was issued
      const extrasTotals = new Map();
      chargeRows.filter((c) => !c.invoice_id).forEach((c) => {
        extrasTotals.set(c.reservation_id, (extrasTotals.get(c.reservation_id) || 0) + Number(c.unit_price) * Number(c.quantity));
      });
      const extraStays = reservations.filter((r) => extrasTotals.has(r.id) && invoices.some((inv) => inv.reservation_id === r.id));
      const extrasPanel = addPanel(content, "Invoice extras", "Services posted after the room invoice was issued. This creates a second invoice containing only those services.");
      if (!extraStays.length) {
        const note = document.createElement("p");
        note.className = "muted-note";
        note.textContent = "No unbilled extras. Every posted service is already on an invoice.";
        extrasPanel.appendChild(note);
      } else {
        const extrasStay = makeSelect("Reservation", "extrasStay", extraStays.map((r) => [r.id, `${r.guests?.full_name || "Guest"} · Room ${r.rooms?.room_number || "—"} · ${currency(extrasTotals.get(r.id))} unbilled`]));
        makeForm(extrasPanel, [extrasStay], "Create extras invoice", async () => {
          const { data, error } = await sb.rpc("create_extras_invoice", { p_reservation_id: extrasStay.input.value });
          if (error) { notify(error.message, "error"); return; }
          notify("Extras invoice created. Record the payment next.");
          await renderModule("Billing");
        });
      }
    }
    const panelCreate = addPanel(content, "Issue invoice", "Invoice totals are calculated by the database from the booked rate and recorded service usage.");
    const reservation = makeSelect("Reservation", "invoiceReservation", candidates.map((item) => [item.id, `${item.guests?.full_name || "Guest"} · ${item.rooms?.room_number || ""} · ${formatDate(item.check_in)}`]));
    makeForm(panelCreate, [reservation], "Create invoice", async () => {
      const { data, error } = await sb.rpc("create_invoice", {
        p_reservation_id: reservation.input.value
      });
      if (error) notify(error.message, "error");
      else { notify(`Invoice created: ${data}`); renderModule(paymentOnly ? "Payment" : "Billing"); }
    });
  }
  if (paymentOnly && ["accountant", "receptionist"].includes(activeRole)) {
    const [paidRows, stayRows] = await Promise.all([
      loadRowsByRole("payments", "invoice_id,amount,status", "paid_at"),
      loadRowsByRole("reservations", "id,guests(full_name),rooms(room_number)", "check_in")
    ]);
    const paidBy = new Map();
    paidRows.filter((p) => p.status === "completed").forEach((p) => paidBy.set(p.invoice_id, (paidBy.get(p.invoice_id) || 0) + Number(p.amount)));
    const balanceOf = (inv) => Math.max(0, Number(inv.total) - (paidBy.get(inv.id) || 0));
    const stayOf = (inv) => stayRows.find((r) => r.id === inv.reservation_id);
    const outstanding = invoices.filter((inv) => ["unpaid", "partial", "partially_paid"].includes(inv.status) && balanceOf(inv) > 0);
    const invoice = makeSelect("Invoice", "paymentInvoice", outstanding.map((item) => [item.id, `${item.invoice_number} · ${stayOf(item)?.guests?.full_name || "Guest"} · balance ${currency(balanceOf(item))}`]));
    const amount = makeInput("Payment amount", "paymentAmount", "number");
    amount.input.min = "0.01";
    amount.input.step = "0.01";
    const syncAmount = () => {
      const inv = outstanding.find((item) => String(item.id) === String(invoice.input.value));
      if (!inv) return;
      amount.input.value = balanceOf(inv).toFixed(2);
      amount.input.max = balanceOf(inv).toFixed(2);
    };
    invoice.input.addEventListener("change", syncAmount);
    syncAmount();
    const method = makeSelect("Method", "paymentMethod", [["cash", "Cash"], ["card", "Card"], ["bank_transfer", "Bank transfer"], ["online", "Online"]]);
    const reference = makeInput("Reference", "paymentReference", "text", false);
    const paymentForm = addPanel(content, "Record payment", "Payments cannot exceed the remaining invoice balance; the balance is checked in a database transaction.");
    makeForm(paymentForm, [invoice, amount, method, reference], "Record payment", async (form) => {
      const { error } = await sb.rpc("record_payment", {
        p_invoice_id: Number(invoice.input.value),
        p_amount: Number(amount.input.value),
        p_method: method.input.value,
        p_reference: reference.input.value.trim() || null
      });
      if (error) notify(error.message, "error");
      else { notify("Payment recorded."); form.reset(); renderModule("Payment"); }
    });
  }
  const shown = paymentOnly
    ? await loadRowsByRole("payments", "id,invoice_id,amount,method,reference,status,paid_at,invoices(invoice_number)", "paid_at")
    : invoices;
  makeTable(panel, paymentOnly
    ? ["Invoice", "Amount", "Method", "Reference", "Status", "Received"]
    : ["Invoice", "Reservation", "Subtotal", "Tax", "Total", "Status", "Issued"], shown, (record, row) => {
    if (paymentOnly) {
      cell(row, record.invoices?.invoice_number);
      cell(row, currency(record.amount));
      cell(row, humanize(record.method));
      cell(row, record.reference);
      cell(row, humanize(record.status));
      cell(row, new Date(record.paid_at).toLocaleString());
    } else {
      cell(row, record.invoice_number);
      cell(row, record.reservation_id);
      cell(row, currency(record.subtotal));
      cell(row, currency(record.tax_amount));
      cell(row, currency(record.total));
      cell(row, humanize(record.status));
      cell(row, new Date(record.issued_at).toLocaleDateString());
    }
  });
}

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
    cell(row, new Date(record.created_at).toLocaleDateString());
  });
}

async function renderReports(content, title = "Reports") {
  const { content: page } = setContentTitle(title, "Live operational summaries. Results are limited to records your role is permitted to view.");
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
  const summary = addPanel(page, "Operations summary", "Counts reflect currently visible records.");
  summary.appendChild(stats);
  if (["admin", "manager", "accountant"].includes(activeRole)) {
    // Completed payments only. Paged loader, so a long payment history is never cut off.
    const payments = await loadAllRows("payments", "amount,paid_at", (query) => query.eq("status", "completed"), "paid_at");
    const dayOf = (iso) => {
      const date = new Date(iso);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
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
    const monthPanel = addPanel(page, "Payments per month", "Completed payments received in each month of the chosen year.");
    const yearField = makeSelect("Year", "payYear", years.map((year) => [year, year]), false);
    yearField.input.value = thisYear;
    const toolbar = document.createElement("div");
    toolbar.className = "toolbar";
    toolbar.appendChild(yearField.wrapper);
    const monthBox = document.createElement("div");
    monthPanel.append(toolbar, monthBox);
    const drawMonths = () => {
      monthBox.replaceChildren();
      const year = yearField.input.value;
      const keys = Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`);
      const rows = keys.map((key, index) => {
        const [total, count] = byMonth.get(key) || [0, 0];
        return { label: new Date(Number(year), index, 1).toLocaleDateString(undefined, { month: "long" }), total, count };
      });
      const [yearTotal, yearCount] = sumOf(keys);
      rows.push({ label: `Total for ${year}`, total: yearTotal, count: yearCount });
      makeTable(monthBox, ["Month", "Payments", "Collected"], rows, (item, row) => {
        cell(row, item.label);
        cell(row, String(item.count));
        cell(row, currency(item.total));
      });
    };
    yearField.input.addEventListener("change", drawMonths);
    drawMonths();

    // Year by year
    const yearPanel = addPanel(page, "Payments per year", "Completed payments received in each year, newest first.");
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
    const owedPanel = addPanel(page, "Unpaid invoices", "Invoices with a balance still to collect, oldest first.");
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
      cell(row, new Date(item.inv.issued_at).toLocaleDateString());
    });
  }
}

async function renderAuditLogs(content, title = "Audit logs") {
  const managerView = activeRole === "manager";
  const accountantView = activeRole === "accountant";
  const panel = addPanel(content, title, managerView
    ? "Recent operational activity, excluding authentication events."
    : accountantView ? "Audit history for financial records." : "Append-only event history for important operational record changes.");
  let query = sb.from("audit_logs").select("id,actor_id,user_id,action,table_name,record_id,details,created_at").order("created_at", { ascending: false });
  if (managerView) query = query.neq("table_name", "auth_events").limit(100);
  if (accountantView) query = query.in("table_name", ["invoices", "payments", "service_usage", "services", "discounts"]).limit(200);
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
    cell(row, new Date(record.created_at).toLocaleString());
    cell(row, whoOf(record));
    cell(row, actionText[record.action] || humanize(record.action));
    cell(row, `${tableText[record.table_name] || humanize(record.table_name)} ${record.record_id ? "#" + record.record_id : ""}`.trim());
    cell(row, describe(record));
  });
}