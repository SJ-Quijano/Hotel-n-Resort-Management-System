// Provides housekeeping housekeeping supplies behavior and data handling.
// Housekeeping: Linen & Supplies (inventory items, stock movements, low-stock list).
"use strict";

// Checks whether valid inventory unit is valid or available.
function isValidInventoryUnit(value) {
  const unit = String(value || "").trim();
  return Boolean(unit) && !/^\d/.test(unit);
}

// Formats inventory quantity for display.
function formatInventoryQuantity(quantity, unit) {
  return isValidInventoryUnit(unit) ? `${quantity} ${String(unit).trim()}` : String(quantity);
}

const BASE_CATEGORIES = ["Bedsheets", "Pillowcases", "Towels", "Blankets", "Toiletries", "Cleaning Supplies"];

// Handles ensure category option behavior for this page.
function ensureCategoryOption(name) {
  const select = document.getElementById("inventoryCategory");
  if (!name || [...select.options].some((option) => option.value === name)) return;
  const option = element("option", "", name);
  option.value = name;
  select.insertBefore(option, select.querySelector("option[value='__other__']"));
}

// Handles refresh category options behavior for this page.
function refreshCategoryOptions() {
  BASE_CATEGORIES.forEach(ensureCategoryOption);
  data.inventory.forEach((item) => ensureCategoryOption(item.category));
}

// Renders the inventory view or data.
function renderInventory() {
  refreshCategoryOptions();
  const body = document.getElementById("inventoryBody");
  body.replaceChildren();
  if (!data.inventory.length) {
    emptyRow(body, 8, "No housekeeping inventory items have been recorded.");
    return;
  }
  data.inventory.forEach((item) => {
    const row = document.createElement("tr");
    row.dataset.itemId = item.id;
    appendCell(row, item.item_name);
    appendCell(row, item.category);
    appendCell(row, item.current_stock);
    const unitCell = appendCell(row, isValidInventoryUnit(item.unit) ? String(item.unit).trim() : "");
    if (!isValidInventoryUnit(item.unit)) {
      unitCell.title = `Stored unit label: ${item.unit}. Edit this item to correct it.`;
      unitCell.classList.add("invalid-unit-label");
    }
    appendCell(row, item.minimum_stock);
    const state = Number(item.current_stock) <= Number(item.minimum_stock) ? "LOW STOCK" : "IN STOCK";
    const statusCell = document.createElement("td");
    statusCell.appendChild(statusBadge(state));
    row.appendChild(statusCell);
    const movementCell = document.createElement("td");
    const movement = element("div", "hk-stock-movement");
    const quantity = element("input", "hk-stock-quantity");
    quantity.type = "number";
    quantity.min = "1";
    quantity.step = "1";
    quantity.value = "1";
    quantity.setAttribute("aria-label", `Stock movement quantity for ${item.item_name}`);
    const stockIn = element("button", "hk-button hk-button-primary hk-button-small", "Stock in");
    stockIn.type = "button";
    stockIn.dataset.action = "stock-in";
    stockIn.dataset.itemId = item.id;
    const stockOut = element("button", "hk-button hk-button-secondary hk-button-small", "Stock out");
    stockOut.type = "button";
    stockOut.dataset.action = "stock-out";
    stockOut.dataset.itemId = item.id;
    movement.append(quantity, stockIn, stockOut);
    movementCell.appendChild(movement);
    row.appendChild(movementCell);
    const actions = document.createElement("td");
    const group = element("div", "task-actions");
    const edit = element("button", "hk-button hk-button-secondary hk-button-small", "Edit");
    edit.type = "button";
    edit.dataset.action = "edit-inventory";
    edit.dataset.itemId = item.id;
    const remove = element("button", "hk-button hk-button-danger hk-button-small", "Delete");
    remove.type = "button";
    remove.dataset.action = "delete-inventory";
    remove.dataset.itemId = item.id;
    group.append(edit, remove);
    actions.appendChild(group);
    row.appendChild(actions);
    body.appendChild(row);
  });
}

// Renders the inventory history view or data.
function renderInventoryHistory() {
  const body = document.getElementById("inventoryHistoryBody");
  body.replaceChildren();
  if (!data.inventoryHistory.length) {
    emptyRow(body, 6, "No stock movements have been recorded.");
    return;
  }
  data.inventoryHistory.forEach((record) => {
    const item = data.inventory.find((entry) => String(entry.id) === String(record.item_id));
    const row = document.createElement("tr");
    appendCell(row, `${displayDate(record.created_at)} · ${displayTime(record.created_at)}`);
    appendCell(row, item?.item_name || "Deleted item");
    appendCell(row, record.movement_type === "in" ? "Stock in" : "Stock out");
    appendCell(row, formatInventoryQuantity(record.quantity, item?.unit));
    appendCell(row, record.performed_by === currentUser.id ? currentUser.email || "You" : "Housekeeping staff");
    appendCell(row, record.notes);
    body.appendChild(row);
  });
}

// Renders the low stock view or data.
function renderLowStock() {
  const list = document.getElementById("lowStockList");
  list.replaceChildren();
  const inventoryState = document.getElementById("inventoryState");
  if (inventoryState.classList.contains("error")) {
    list.appendChild(element("li", "hk-empty-note", "Inventory is unavailable. See Linen & Supplies for connection details."));
    return;
  }
  const lowStock = data.inventory.filter((item) => Number(item.current_stock) <= Number(item.minimum_stock));
  if (!lowStock.length) {
    list.appendChild(element("li", "hk-empty-note", "No housekeeping supplies are currently at or below minimum stock."));
    return;
  }
  lowStock.forEach((item) => {
    const entry = document.createElement("li");
    const copy = element("div", "hk-activity-copy");
    copy.append(
      element("strong", "", item.item_name),
      element("small", "", `${formatInventoryQuantity(item.current_stock, item.unit)} on hand · minimum ${formatInventoryQuantity(item.minimum_stock, item.unit)}`)
    );
    entry.appendChild(copy);
    list.appendChild(entry);
  });
}

// Handles edit inventory item behavior for this page.
function editInventoryItem(itemId) {
  const item = data.inventory.find((entry) => String(entry.id) === String(itemId));
  if (!item) return;
  const form = document.getElementById("inventoryForm");
  form.dataset.editingId = item.id;
  form.elements.namedItem("item_name").value = item.item_name;
  ensureCategoryOption(item.category);
  form.elements.namedItem("category").value = item.category;
  form.elements.namedItem("unit").value = isValidInventoryUnit(item.unit) ? item.unit : "";
  form.elements.namedItem("opening_stock").value = 0;
  form.elements.namedItem("opening_stock").disabled = true;
  form.elements.namedItem("minimum_stock").value = item.minimum_stock;
  document.getElementById("inventoryFormTitle").textContent = "Edit inventory item";
  document.getElementById("inventorySubmit").textContent = "Save changes";
  document.getElementById("inventoryCancel").hidden = false;
  window.scrollTo({ top: 0, behavior: "smooth" });
  form.elements.namedItem("item_name").focus({ preventScroll: true });
}

// Resets inventory form to its default state.
function resetInventoryForm() {
  const form = document.getElementById("inventoryForm");
  form.reset();
  delete form.dataset.editingId;
  form.elements.namedItem("opening_stock").disabled = false;
  document.getElementById("inventoryFormTitle").textContent = "Add an inventory item";
  document.getElementById("inventorySubmit").textContent = "＋ Add item";
  document.getElementById("inventoryCancel").hidden = true;
}

// Handles inventory submit submission or user actions.
async function handleInventorySubmit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const values = new FormData(form);
  const itemName = String(values.get("item_name") || "").trim();
  const category = String(values.get("category") || "").trim();
  const unit = String(values.get("unit") || "").trim();
  const minimumStock = Number(values.get("minimum_stock"));
  const editingId = form.dataset.editingId;
  const openingStock = Number(values.get("opening_stock"));
  if (!itemName || !category || !isValidInventoryUnit(unit) || !Number.isInteger(minimumStock) || minimumStock < 0 ||
      (!editingId && (!Number.isInteger(openingStock) || openingStock < 0))) {
    notify("Enter an item, category, a unit label that does not start with a quantity, and valid non-negative stock quantities.", "error");
    return;
  }

  const button = document.getElementById("inventorySubmit");
  button.disabled = true;
  try {
    if (editingId) {
      const { data: updated, error } = await sb.from("housekeeping_inventory_items")
        .update({ item_name: itemName, category, unit, minimum_stock: minimumStock, updated_at: new Date().toISOString() })
        .eq("id", editingId)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!updated) throw new Error("No inventory item was updated. Check your access and try again.");
    } else {
      const { error } = await sb.rpc("create_housekeeping_inventory_item", {
        p_item_name: itemName,
        p_category: category,
        p_unit: unit,
        p_minimum_stock: minimumStock,
        p_opening_stock: openingStock
      });
      if (error) throw error;
    }
    await loadFeatureData();
    resetInventoryForm();
    notify(editingId ? "Inventory item updated." : "Inventory item added.");
  } catch (error) {
    reportError(error, "Unable to save the inventory item:");
  } finally {
    button.disabled = false;
  }
}

// Removes or cancels inventory item.
async function deleteInventoryItem(itemId) {
  const item = data.inventory.find((entry) => String(entry.id) === String(itemId));
  if (!item || !window.confirm(`Delete ${item.item_name}? Items with stock history cannot be deleted.`)) return;
  try {
    const { data: deleted, error } = await sb.from("housekeeping_inventory_items")
      .delete()
      .eq("id", itemId)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!deleted) throw new Error("The item was not deleted. Check your access and try again.");
    await loadFeatureData();
    const state = document.getElementById("inventoryState");
    if (state.classList.contains("error")) {
      notify("Supply item deleted, but the list could not be refreshed. See the Linen & Supplies message.", "error");
      return;
    }
    notify("Inventory item deleted.");
  } catch (error) {
    if (error && (error.code === "23503" || /foreign key/i.test(error.message || ""))) {
      notify("This item has stock history, so it can't be deleted. Its history is kept for your records.", "error");
      return;
    }
    reportError(error, "Unable to delete the inventory item:");
  }
}

// Gets user confirmation for inventory movement.
function confirmInventoryMovement(movementType, itemName, quantityLabel) {
  const dialog = document.getElementById("inventoryMovementDialog");
  const title = document.getElementById("inventoryMovementTitle");
  const message = document.getElementById("inventoryMovementMessage");
  const confirmButton = document.getElementById("inventoryMovementConfirm");
  const movementLabel = movementType === "in" ? "Stock in" : "Stock out";
  title.textContent = `Confirm ${movementLabel.toLowerCase()}`;
  message.textContent = movementType === "in"
    ? `Add ${quantityLabel} to ${itemName}?`
    : `Remove ${quantityLabel} from ${itemName}?`;
  confirmButton.textContent = movementLabel;
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "confirm"), { once: true });
    dialog.showModal();
  });
}

// Handles record inventory movement behavior for this page.
async function recordInventoryMovement(button) {
  const row = button.closest("tr");
  const quantity = Number(row.querySelector(".hk-stock-quantity").value);
  if (!Number.isInteger(quantity) || quantity <= 0) {
    notify("Enter a stock movement quantity greater than zero.", "error");
    return;
  }
  const item = data.inventory.find((entry) => String(entry.id) === String(button.dataset.itemId));
  if (!item) {
    notify("This inventory item is no longer available.", "error");
    return;
  }
  const movementType = button.dataset.action === "stock-in" ? "in" : "out";
  const quantityLabel = formatInventoryQuantity(quantity, item.unit);
  button.disabled = true;
  if (!(await confirmInventoryMovement(movementType, item.item_name, quantityLabel))) {
    button.disabled = false;
    return;
  }
  try {
    const { error } = await sb.rpc("record_housekeeping_inventory_movement", {
      p_item_id: button.dataset.itemId,
      p_movement_type: movementType,
      p_quantity: quantity,
      p_notes: null
    });
    if (error) throw error;
    await loadFeatureData();
    notify(`${movementType === "in" ? "Stock in" : "Stock out"} recorded for ${item.item_name}.`);
  } catch (error) {
    reportError(error, "Unable to record the stock movement:");
    button.disabled = false;
  }
}