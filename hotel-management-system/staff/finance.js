async function renderBilling(content, paymentOnly = false) {
  const panel = addPanel(content, paymentOnly ? "Payments" : "Billing & invoices", "Invoices and payment records are restricted to authorized financial roles and each guest's own records.");
  const invoices = await loadRowsByRole("invoices", "id,invoice_number,reservation_id,subtotal,tax_amount,total,status,issued_at", "issued_at");
  if (!paymentOnly && ["manager", "accountant", "receptionist"].includes(activeRole)) {
    const reservations = await loadRowsByRole("reservations", "id,check_in,check_out,status,guests(full_name),rooms(room_number)", "check_in");
    const candidates = reservations.filter((reservation) =>
      !invoices.some((invoice) => invoice.reservation_id === reservation.id)
      && !["cancelled", "no_show"].includes(reservation.status)
    );
    if (["manager", "receptionist"].includes(activeRole)) {
      const services = await loadRowsByRole("services", "id,name,unit_price", "name");
      const activeReservations = candidates.filter((item) => ["reserved", "checked_in"].includes(item.status));
      const serviceReservation = makeSelect("Reservation", "serviceReservation", activeReservations.map((item) => [item.id, `${item.guests?.full_name || "Guest"} · ${item.rooms?.room_number || ""} · ${formatDate(item.check_in)}`]));
      const service = makeSelect("Service", "usageService", services.map((item) => [item.id, `${item.name} · ${currency(item.unit_price)}`]));
      const quantity = makeInput("Quantity", "serviceQuantity", "number");
      quantity.input.min = "0.01";
      quantity.input.max = "1000";
      quantity.input.step = "0.01";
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
    const outstanding = invoices.filter((invoice) => ["unpaid", "partially_paid"].includes(invoice.status));
    const invoice = makeSelect("Invoice", "paymentInvoice", outstanding.map((item) => [item.id, `${item.invoice_number} · balance ${currency(item.total)}`]));
    const amount = makeInput("Payment amount", "paymentAmount", "number");
    amount.input.min = "0.01";
    amount.input.step = "0.01";
    const method = makeSelect("Method", "paymentMethod", [["cash", "Cash"], ["card", "Card"], ["bank_transfer", "Bank transfer"], ["online", "Online"]]);
    const reference = makeInput("Reference", "paymentReference", "text", false);
    const paymentForm = addPanel(content, "Record payment", "Payments cannot exceed the remaining invoice balance; the balance is checked in a database transaction.");
    makeForm(paymentForm, [invoice, amount, method, reference], "Record payment", async (form) => {
      const { error } = await sb.rpc("record_payment", {
        p_invoice_id: invoice.input.value,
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
    const paymentRows = await loadRowsByRole("payments", "amount,status");
    const total = paymentRows.filter((item) => item.status === "completed").reduce((sum, item) => sum + Number(item.amount), 0);
    const finance = addPanel(page, "Payment summary", "Completed payment total in the records available to this account.");
    const card = document.createElement("div");
    card.className = "stat-card";
    const title = document.createElement("span");
    title.textContent = "Collected payments";
    const amount = document.createElement("strong");
    amount.textContent = currency(total);
    card.append(title, amount);
    finance.appendChild(card);
  }
}

async function renderAuditLogs(content, title = "Audit logs") {
  const managerView = activeRole === "manager";
  const accountantView = activeRole === "accountant";
  const panel = addPanel(content, title, managerView
    ? "Recent operational activity, excluding authentication events."
    : accountantView ? "Audit history for financial records." : "Append-only event history for important operational record changes.");
  let query = sb.from("audit_logs").select("id,actor_id,action,table_name,record_id,created_at").order("created_at", { ascending: false });
  if (managerView) query = query.neq("table_name", "auth_events").limit(100);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const rows = data || [];
  makeTable(panel, ["Time", "Actor", "Action", "Record type", "Record ID"], rows, (record, row) => {
    cell(row, new Date(record.created_at).toLocaleString());
    cell(row, record.actor_id || "System");
    cell(row, humanize(record.action));
    cell(row, record.table_name);
    cell(row, record.record_id);
  });
}

