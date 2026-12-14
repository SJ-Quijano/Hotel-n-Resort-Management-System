// Provides maintenance maintenance parts behavior and data handling.
// Maintenance: Spare Parts & Inventory (parts, stock movements, low-stock list).
"use strict";

// Updates inventory state state or configuration.
function setInventoryState(message, isError = false) {
  const state = $("inventoryState");
  state.hidden = !message;
  state.textContent = message || "";
  state.classList.toggle("error", isError);
}

// Loads inventory data data and updates the page.
async function loadInventoryData() {
  setInventoryState("Loading spare-parts inventory...");
  const [partsResult, transactionsResult] = await Promise.all([
    sb.from("maintenance_spare_parts")
      .select("id,part_name,category,description,quantity_available,unit_of_measure,minimum_stock_level,supplier,unit_cost,storage_location,date_added,last_updated")
      .order("part_name"),
    sb.from("maintenance_inventory_transactions")
      .select("id,spare_part_id,movement_type,quantity,maintenance_request_id,notes,performed_by,created_at")
      .order("created_at", { ascending: false })
      .limit(250)
  ]);

  const failed = partsResult.error || transactionsResult.error;
  if (failed) {
    data.inventoryError = failed;
    data.spareParts = [];
    data.inventoryTransactions = [];
    console.error("Unable to load Maintenance spare-parts inventory:", failed);
    setInventoryState(`Unable to load spare-parts inventory. Apply the Maintenance inventory migration in Supabase. Details: ${failed.message}`, true);
  } else {
    data.inventoryError = null;
    data.spareParts = partsResult.data || [];
    data.inventoryTransactions = transactionsResult.data || [];
    setInventoryState("");
  }

  populateInventoryControls();
  renderSpareParts();
  renderInventoryHistory();
  renderLowStockParts();
  return !failed;
}

// Populates inventory controls controls or table content.
function populateInventoryControls() {
  const categoryFilter = $("partCategoryFilter");
  const selectedCategory = categoryFilter.value;
  const categories = [...new Set(data.spareParts.map((part) => part.category).filter(Boolean))].sort();
  populateSelect(categoryFilter, categories, "All categories");
  categoryFilter.value = categories.includes(selectedCategory) ? selectedCategory : "";

  const movementPart = $("movementPart");
  const selectedPart = movementPart.value;
  movementPart.replaceChildren();
  const partPlaceholder = node("option", "", data.spareParts.length ? "Choose a spare part" : "No spare parts available");
  partPlaceholder.value = "";
  movementPart.appendChild(partPlaceholder);
  data.spareParts.forEach((part) => {
    const option = node("option", "", `${part.part_name} · ${part.quantity_available} ${part.unit_of_measure}`);
    option.value = part.id;
    movementPart.appendChild(option);
  });
  movementPart.value = data.spareParts.some((part) => String(part.id) === selectedPart) ? selectedPart : "";

  const movementRequest = $("movementRequest");
  const selectedRequest = movementRequest.value;
  movementRequest.replaceChildren();
  const requestPlaceholder = node("option", "", "Choose an open request");
  requestPlaceholder.value = "";
  movementRequest.appendChild(requestPlaceholder);
  data.requests.filter(isOpenRequest).forEach((request) => {
    const option = node("option", "", `${request.id} · ${request.title} · ${request.location}`);
    option.value = request.id;
    movementRequest.appendChild(option);
  });
  movementRequest.value = data.requests.some((request) => String(request.id) === selectedRequest && isOpenRequest(request))
    ? selectedRequest
    : "";
  updateMovementRequestVisibility();
}

// Updates movement request visibility state or display.
function updateMovementRequestVisibility() {
  const needsRequest = $("movementType").value === "out";
  $("movementRequestField").hidden = !needsRequest;
  $("movementRequest").required = needsRequest;
}

// Renders the low stock parts view or data.
function renderLowStockParts() {
  const list = $("lowStockPartsList");
  const state = $("inventoryDashboardState");
  list.replaceChildren();
  state.hidden = !data.inventoryError;
  state.textContent = data.inventoryError
    ? "Spare-parts data is unavailable. Open Spare Parts & Inventory for database details."
    : "";
  if (data.inventoryError) return;

  const lowStock = data.spareParts.filter((part) =>
    Number(part.quantity_available) <= Number(part.minimum_stock_level));
  if (!lowStock.length) {
    list.appendChild(node("li", "mt-empty-note", "No spare parts are currently at or below minimum stock."));
    return;
  }
  lowStock.slice(0, 6).forEach((part) => appendDashboardItem(
    list,
    part.part_name,
    `${part.quantity_available} ${part.unit_of_measure} available · minimum ${part.minimum_stock_level}`,
    "LOW STOCK"
  ));
}

// Gets or finds spare part matches.
function getSparePartMatches() {
  const term = $("partSearch").value.trim().toLowerCase();
  const category = $("partCategoryFilter").value;
  const stockFilter = $("partStockFilter").value;
  return data.spareParts.filter((part) => {
    const searchable = [
      part.id, part.part_name, part.category, part.description,
      part.supplier, part.storage_location, part.unit_of_measure
    ].join(" ").toLowerCase();
    const low = Number(part.quantity_available) <= Number(part.minimum_stock_level);
    return (!term || searchable.includes(term)) &&
      (!category || part.category === category) &&
      (!stockFilter || (stockFilter === "low" ? low : !low));
  }).sort((a, b) => String(a.part_name).localeCompare(String(b.part_name)));
}

// Formats cost for display.
function formatCost(value) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: typeof CURRENCY_CODE !== "undefined" ? CURRENCY_CODE : "PHP"
  }).format(Number(value || 0));
}

// Renders the spare parts view or data.
function renderSpareParts() {
  const body = $("sparePartsBody");
  body.replaceChildren();
  const parts = getSparePartMatches();
  if (!parts.length) {
    emptyRow(body, 12, data.spareParts.length
      ? "No spare parts match these filters."
      : "No spare parts have been recorded.");
    return;
  }
  parts.forEach((part) => {
    const row = document.createElement("tr");
    appendCell(row, part.id);
    const nameCell = document.createElement("td");
    nameCell.className = "request-cell";
    nameCell.appendChild(node("strong", "", part.part_name));
    nameCell.appendChild(node("small", "", part.description || "No description"));
    row.appendChild(nameCell);
    appendCell(row, part.category);
    appendCell(row, `${part.quantity_available}`);
    appendCell(row, `${part.minimum_stock_level}`);
    const statusCell = document.createElement("td");
    statusCell.appendChild(badge(
      Number(part.quantity_available) <= Number(part.minimum_stock_level) ? "Low stock" : "In stock",
      "status"
    ));
    row.appendChild(statusCell);
    appendCell(row, part.supplier);
    appendCell(row, formatCost(part.unit_cost));
    appendCell(row, part.storage_location);
    appendCell(row, formatDate(part.date_added));
    appendCell(row, formatDate(part.last_updated));
    const actionCell = document.createElement("td");
    const actions = node("div", "mt-row-actions");
    [["edit-part", "Edit"], ["delete-part", "Delete"]].forEach(([action, label]) => {
      const button = node("button", `mt-icon-button${action === "delete-part" ? " delete" : ""}`, label);
      button.type = "button";
      button.dataset.action = action;
      button.dataset.partId = part.id;
      actions.appendChild(button);
    });
    actionCell.appendChild(actions);
    row.appendChild(actionCell);
    body.appendChild(row);
  });
}

// Renders the inventory history view or data.
function renderInventoryHistory() {
  const body = $("inventoryHistoryBody");
  body.replaceChildren();
  if (!data.inventoryTransactions.length) {
    emptyRow(body, 7, "No spare-parts inventory transactions have been recorded.");
    return;
  }
  data.inventoryTransactions.forEach((transaction) => {
    const part = data.spareParts.find((item) => String(item.id) === String(transaction.spare_part_id));
    const request = data.requests.find((item) => String(item.id) === String(transaction.maintenance_request_id));
    const row = document.createElement("tr");
    appendCell(row, formatDateTime(transaction.created_at));
    appendCell(row, part?.part_name || "Deleted part");
    appendCell(row, transaction.movement_type === "in" ? "Stock in" : "Stock out for repair");
    appendCell(row, `${transaction.quantity}${part?.unit_of_measure ? ` ${part.unit_of_measure}` : ""}`);
    appendCell(row, request ? `${request.id} · ${request.title}` : transaction.maintenance_request_id || "—");
    appendCell(row, transaction.performed_by === currentUser.id ? currentUserName : "Maintenance staff");
    appendCell(row, transaction.notes);
    body.appendChild(row);
  });
}

// Resets spare part form to its default state.
function resetSparePartForm() {
  const form = $("sparePartForm");
  form.reset();
  form.elements.namedItem("id").value = "";
  form.elements.namedItem("partOpeningQuantity").disabled = false;
  $("sparePartFormTitle").textContent = "Add a spare part";
  $("savePartButton").textContent = "＋ Add part";
  $("cancelPartEdit").hidden = true;
}

// Handles edit spare part behavior for this page.
function editSparePart(partId) {
  const part = data.spareParts.find((item) => String(item.id) === String(partId));
  if (!part) return;
  const form = $("sparePartForm");
  form.elements.namedItem("id").value = part.id;
  form.elements.namedItem("part_name").value = part.part_name;
  const category = form.elements.namedItem("category");
  if (![...category.options].some((option) => option.value === part.category)) {
    const option = node("option", "", part.category);
    option.value = part.category;
    category.appendChild(option);
  }
  category.value = part.category;
  form.elements.namedItem("description").value = part.description || "";
  form.elements.namedItem("unit_of_measure").value = part.unit_of_measure;
  form.elements.namedItem("opening_quantity").value = 0;
  form.elements.namedItem("opening_quantity").disabled = true;
  form.elements.namedItem("minimum_stock_level").value = part.minimum_stock_level;
  form.elements.namedItem("supplier").value = part.supplier || "";
  form.elements.namedItem("unit_cost").value = part.unit_cost;
  form.elements.namedItem("storage_location").value = part.storage_location || "";
  $("sparePartFormTitle").textContent = "Edit spare part";
  $("savePartButton").textContent = "Save changes";
  $("cancelPartEdit").hidden = false;
  window.scrollTo({ top: 0, behavior: "smooth" });
  form.elements.namedItem("part_name").focus({ preventScroll: true });
}

// Handles spare part submit submission or user actions.
async function handleSparePartSubmit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const values = new FormData(form);
  const id = String(values.get("id") || "");
  const partName = String(values.get("part_name") || "").trim();
  const category = String(values.get("category") || "").trim();
  const unit = String(values.get("unit_of_measure") || "").trim();
  const minimum = Number(values.get("minimum_stock_level"));
  const cost = Number(values.get("unit_cost"));
  const openingQuantity = Number(values.get("opening_quantity"));
  if (!partName || !category || !unit || !Number.isInteger(minimum) || minimum < 0 ||
      !Number.isFinite(cost) || cost < 0 ||
      (!id && (!Number.isInteger(openingQuantity) || openingQuantity < 0))) {
    notify("Enter valid part details, a non-negative stock level, and a valid cost.", "error");
    return;
  }

  const button = $("savePartButton");
  button.disabled = true;
  try {
    if (id) {
      const { data: updated, error } = await sb.from("maintenance_spare_parts")
        .update({
          part_name: partName,
          category,
          description: String(values.get("description") || "").trim() || null,
          unit_of_measure: unit,
          minimum_stock_level: minimum,
          supplier: String(values.get("supplier") || "").trim() || null,
          unit_cost: cost,
          storage_location: String(values.get("storage_location") || "").trim() || null,
          last_updated: new Date().toISOString()
        })
        .eq("id", id)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!updated) throw new Error("No spare part was updated. Check your access and try again.");
    } else {
      const { error } = await sb.rpc("create_maintenance_spare_part", {
        p_part_name: partName,
        p_category: category,
        p_description: String(values.get("description") || "").trim() || null,
        p_unit_of_measure: unit,
        p_minimum_stock_level: minimum,
        p_supplier: String(values.get("supplier") || "").trim() || null,
        p_unit_cost: cost,
        p_storage_location: String(values.get("storage_location") || "").trim() || null,
        p_opening_quantity: openingQuantity
      });
      if (error) throw error;
    }
    const refreshed = await loadInventoryData();
    resetSparePartForm();
    notify(refreshed
      ? (id ? "Spare part updated." : "Spare part added.")
      : "Spare part saved, but inventory could not be refreshed. See the inventory error above.",
    refreshed ? "" : "error");
  } catch (error) {
    console.error("Unable to save the spare part:", error);
    notify(`Unable to save the spare part: ${error.message}`, "error");
  } finally {
    button.disabled = false;
  }
}

// Removes or cancels spare part.
async function deleteSparePart(partId) {
  const part = data.spareParts.find((item) => String(item.id) === String(partId));
  if (!part || !window.confirm(`Delete "${part.part_name}"? Parts with transaction history cannot be deleted.`)) return;
  try {
    const { data: deleted, error } = await sb.from("maintenance_spare_parts")
      .delete()
      .eq("id", partId)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!deleted) throw new Error("The spare part was not deleted. Check your access and try again.");
    const refreshed = await loadInventoryData();
    notify(refreshed ? "Spare part deleted." : "Spare part deleted, but inventory could not be refreshed.", refreshed ? "" : "error");
  } catch (error) {
    console.error("Unable to delete the spare part:", error);
    notify(`Unable to delete the spare part: ${error.message}`, "error");
  }
}

// Handles stock movement submit submission or user actions.
async function handleStockMovementSubmit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const values = new FormData(form);
  const partId = String(values.get("part_id") || "");
  const movementType = String(values.get("movement_type") || "");
  const quantity = Number(values.get("quantity"));
  const requestId = String(values.get("maintenance_request_id") || "");
  if (!partId || !["in", "out"].includes(movementType) || !Number.isInteger(quantity) || quantity <= 0) {
    notify("Choose a part and movement type, then enter a whole quantity greater than zero.", "error");
    return;
  }
  if (movementType === "out" && !requestId) {
    notify("Select an open maintenance request before using spare parts.", "error");
    $("movementRequest").focus();
    return;
  }

  const button = $("recordMovementButton");
  button.disabled = true;
  try {
    const { error } = await sb.rpc("record_maintenance_inventory_transaction", {
      p_spare_part_id: partId,
      p_movement_type: movementType,
      p_quantity: quantity,
      p_maintenance_request_id: requestId || null,
      p_notes: String(values.get("notes") || "").trim() || null
    });
    if (error) throw error;
    const refreshed = await loadInventoryData();
    form.reset();
    updateMovementRequestVisibility();
    const part = data.spareParts.find((item) => String(item.id) === partId);
    if (!refreshed) {
      notify("Stock movement saved, but inventory could not be refreshed. See the inventory error above.", "error");
    } else if (part && Number(part.quantity_available) <= Number(part.minimum_stock_level)) {
      notify(`Low-stock alert: ${part.part_name} has ${part.quantity_available} ${part.unit_of_measure} remaining.`, "error");
    } else {
      notify("Inventory transaction recorded.");
    }
  } catch (error) {
    console.error("Unable to record the Maintenance inventory transaction:", error);
    notify(`Unable to record the stock movement: ${error.message}`, "error");
  } finally {
    button.disabled = false;
  }
}