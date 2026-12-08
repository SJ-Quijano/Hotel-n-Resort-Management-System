function roomReadinessLabel(room) {
  const staffStatus = { maintenance: "Under Maintenance", out_of_service: "Out of Service", inactive: "Deactivated" };
  if (staffStatus[room.status]) return staffStatus[room.status];
  if (room.status === "occupied") return "Occupied";
  const cleaningStatus = room.cleaning_status;
  const cleanliness = ["dirty", "cleaning", "clean", "inspected"].includes(cleaningStatus)
    ? cleaningStatus.toUpperCase()
    : null;
  if (room.status === "cleaning" && !["dirty", "cleaning"].includes(cleaningStatus)) return "CLEANING";
  if (room.status === "reserved") return `Reserved${cleanliness ? ` · ${cleanliness}` : ""}`;
  return cleanliness || humanize(room.status);
}

async function renderRooms(content, title = "Room Management") {
  // "Room Types" is its own page for the manager; "Room Management" keeps the rooms.
  const section = title === "Room Types" ? "types" : "rooms";
  const { content: page } = setContentTitle(title, section === "types"
    ? "Manage room types: description, maximum occupancy and the nightly rate that applies to every room of that type."
    : "Add, update, and deactivate rooms and manage their inventory details.");
  const canManage = ["admin", "manager"].includes(activeRole);
  const types = await loadRowsByRole("room_types", "id,name,description,capacity,nightly_rate,active", "name");
  const typeOptions = [["", "Choose a room type"], ...types
    .map((type) => [type.id, `${type.name}${type.active ? "" : " · Deactivated"} · ${currency(type.nightly_rate)}`])];

  if (canManage) {
    if (activeRole === "manager" && section === "types") {
    const typePanel = addPanel(page, "Room types", "Room type descriptions, occupancy limits, and rates apply to every room in that type.");
    const typeName = makeInput("Type name", "typeName");
    const typeDescription = makeInput("Description", "typeDescription", "textarea", false);
    const typeCapacity = makeInput("Maximum occupancy", "typeCapacity", "number");
    typeCapacity.input.min = "1";
    typeCapacity.input.step = "1";
    const typeRate = makeInput("Nightly rate", "typeRate", "number");
    typeRate.input.min = "0";
    typeRate.input.step = "0.01";
    const typeActive = makeSelect("Availability", "typeActive", [["true", "Active"], ["false", "Deactivated"]]);
    let editingTypeId = null;
    const typeForm = makeForm(typePanel, [typeName, typeDescription, typeCapacity, typeRate, typeActive], "Add room type", async (form) => {
      const editing = Boolean(editingTypeId);
      const values = {
        name: typeName.input.value.trim(),
        description: typeDescription.input.value.trim() || null,
        capacity: Number(typeCapacity.input.value),
        base_rate: Number(typeRate.input.value),
        nightly_rate: Number(typeRate.input.value),
        active: typeActive.input.value === "true"
      };
      const result = editing
        ? await sb.from("room_types").update(values).eq("id", editingTypeId)
        : await sb.from("room_types").insert(values);
      if (result.error) {
        notify(result.error.message, "error");
        return;
      }
      notify(editing ? "Room type updated." : "Room type added.");
      form.reset();
      editingTypeId = null;
      typeFormButton.textContent = "Add room type";
      await renderModule(title);
    });
    const typeFormButton = typeForm.querySelector('button[type="submit"]');
    const cancelTypeEdit = document.createElement("button");
    cancelTypeEdit.type = "button";
    cancelTypeEdit.className = "button button-outline button-small";
    cancelTypeEdit.textContent = "Cancel edit";
    cancelTypeEdit.hidden = true;
    cancelTypeEdit.addEventListener("click", () => {
      typeForm.reset();
      editingTypeId = null;
      typeFormButton.textContent = "Add room type";
      cancelTypeEdit.hidden = true;
    });
    typeForm.querySelector(".form-actions").appendChild(cancelTypeEdit);

    const typeRowsPanel = addPanel(page, "Room type list", "");
    makeTable(typeRowsPanel, ["Type", "Description", "Maximum occupancy", "Nightly rate", "Status", "Actions"], types, (type, row) => {
      cell(row, type.name);
      cell(row, type.description);
      cell(row, type.capacity);
      cell(row, currency(type.nightly_rate));
      cell(row, type.active ? "Active" : "Deactivated");
      const actions = document.createElement("td");
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "button button-outline button-small";
      edit.textContent = "Edit";
      edit.addEventListener("click", () => {
        editingTypeId = type.id;
        typeName.input.value = type.name;
        typeDescription.input.value = type.description || "";
        typeCapacity.input.value = type.capacity;
        typeRate.input.value = type.nightly_rate;
        typeActive.input.value = String(type.active);
        typeFormButton.textContent = "Save room type";
        cancelTypeEdit.hidden = false;
        typePanel.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      actions.appendChild(edit);
      row.appendChild(actions);
    });

    }
    if (section === "types") return;

    const roomPanel = addPanel(page, "Add a room", "Room descriptions and amenities are specific to each room. Image uploads are limited to 5 MB.");
    const roomNumber = makeInput("Room number", "roomNumber");
    const roomType = makeSelect("Room type", "roomType", typeOptions);
    const floor = makeInput("Floor", "roomFloor", "number", false);
    const roomStatus = makeSelect("Status", "roomStatus", [
      ["available", "Available"],
      ["reserved", "Reserved"],
      ["occupied", "Occupied"],
      ["cleaning", "Under Cleaning"],
      ["maintenance", "Under Maintenance"],
      ["out_of_service", "Out of Service"],
      ["inactive", "Deactivated"]
    ]);
    const roomDescription = makeInput("Room description", "roomDescription", "textarea", false);
    const amenities = makeInput("Room amenities (comma-separated)", "roomAmenities", "text", false);
    const image = makeInput("Room image", "roomImage", "file", false);
    image.input.accept = "image/jpeg,image/png,image/webp,image/avif";
    const imagePreview = document.createElement("div");
    imagePreview.className = "room-image-preview";
    image.wrapper.appendChild(imagePreview);
    let previewUrl = null;
    image.input.addEventListener("change", () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = null;
      imagePreview.replaceChildren();
      const file = image.input.files?.[0];
      if (!file) return;
      const preview = document.createElement("img");
      previewUrl = URL.createObjectURL(file);
      preview.src = previewUrl;
      preview.alt = "Selected room image preview";
      imagePreview.appendChild(preview);
    });
    let editingRoom = null;
    const roomForm = makeForm(roomPanel, [roomNumber, roomType, floor, roomStatus, roomDescription, amenities, image], "Add room", async (form) => {
      const existing = editingRoom;
      const file = image.input.files?.[0];
      if (file && (!["image/jpeg", "image/png", "image/webp", "image/avif"].includes(file.type) || file.size > 5 * 1024 * 1024)) {
        notify("Choose a JPEG, PNG, WebP, or AVIF image up to 5 MB.", "error");
        return;
      }
      const selectedType = types.find((type) => type.id === roomType.input.value);
      if (!selectedType || (!selectedType.active && selectedType.id !== editingRoom?.room_type_id)) {
        notify("Select an active room type first.", "error");
        return;
      }
      const roomValues = {
        room_number: roomNumber.input.value.trim(),
        room_type_id: roomType.input.value,
        floor: floor.input.value ? Number(floor.input.value) : null,
        status: roomStatus.input.value,
        notes: roomDescription.input.value.trim() || null,
        amenities: amenities.input.value.split(",").map((item) => item.trim()).filter(Boolean)
      };
      const saved = existing
        ? await sb.from("rooms").update(roomValues).eq("id", existing.id).select("id").single()
        : await sb.from("rooms").insert(roomValues).select("id").single();
      if (saved.error) {
        notify(saved.error.message, "error");
        return;
      }
      const roomId = existing?.id || saved.data.id;
      let newImagePath = null;
      let imageCleanupWarning = null;
      if (file) {
        const extension = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif" }[file.type];
        newImagePath = `${roomId}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await sb.storage.from("room-images").upload(newImagePath, file, {
          cacheControl: "3600",
          contentType: file.type,
          upsert: false
        });
        if (uploadError) {
          notify(`Room was saved, but its image could not be uploaded: ${uploadError.message}`, "error");
          await renderModule(title);
          return;
        }
        const { error: imageUpdateError } = await sb.from("rooms").update({ image_path: newImagePath }).eq("id", roomId);
        if (imageUpdateError) {
          const { error: cleanupError } = await sb.storage.from("room-images").remove([newImagePath]);
          const cleanupMessage = cleanupError ? ` Uploaded file cleanup also failed: ${cleanupError.message}` : "";
          notify(`Room was saved, but its image path could not be recorded: ${imageUpdateError.message}.${cleanupMessage}`, "error");
          await renderModule(title);
          return;
        }
        if (existing?.image_path) {
          const { error: removeError } = await sb.storage.from("room-images").remove([existing.image_path]);
          if (removeError) imageCleanupWarning = `Room image updated, but the previous image could not be removed: ${removeError.message}`;
        }
      }
      notify(imageCleanupWarning || (existing ? "Room updated." : "Room added."), imageCleanupWarning ? "error" : "success");
      form.reset();
      editingRoom = null;
      imagePreview.replaceChildren();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = null;
      roomFormButton.textContent = "Add room";
      cancelRoomEdit.hidden = true;
      await renderModule(title);
    });
    const roomFormButton = roomForm.querySelector('button[type="submit"]');
    const cancelRoomEdit = document.createElement("button");
    cancelRoomEdit.type = "button";
    cancelRoomEdit.className = "button button-outline button-small";
    cancelRoomEdit.textContent = "Cancel edit";
    cancelRoomEdit.hidden = true;
    cancelRoomEdit.addEventListener("click", () => {
      roomForm.reset();
      editingRoom = null;
      roomFormButton.textContent = "Add room";
      cancelRoomEdit.hidden = true;
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = null;
      imagePreview.replaceChildren();
    });
    roomForm.querySelector(".form-actions").appendChild(cancelRoomEdit);

    const roomRowsPanel = addPanel(page, "Room inventory", "");
    const rooms = await loadRowsByRole(
      "rooms",
      "id,room_number,floor,status,cleaning_status,notes,amenities,image_path,room_type_id,room_types(name,description,capacity,nightly_rate,active)",
      "room_number"
    );
    const roomCount = document.createElement("p");
    roomCount.className = "muted-note";
    roomCount.textContent = `${rooms.length} room(s)`;
    roomRowsPanel.appendChild(roomCount);
    makeTable(roomRowsPanel, ["Image", "Room ID", "Room number", "Room type", "Rate", "Maximum occupancy", "Description", "Amenities", "Status", "Actions"], rooms, (room, row) => {
      const imageCell = document.createElement("td");
      if (room.image_path) {
        const { data } = sb.storage.from("room-images").getPublicUrl(room.image_path);
        const photo = document.createElement("img");
        photo.className = "room-inventory-image";
        photo.src = data.publicUrl;
        photo.alt = `${room.room_number} room`;
        imageCell.appendChild(photo);
      } else {
        imageCell.textContent = "—";
      }
      row.appendChild(imageCell);
      cell(row, room.id);
      cell(row, room.room_number);
      cell(row, room.room_types?.name);
      cell(row, currency(room.room_types?.nightly_rate));
      cell(row, room.room_types?.capacity);
      cell(row, room.notes || room.room_types?.description);
      cell(row, (room.amenities || []).join(", "));
      cell(row, roomReadinessLabel(room));
      const actions = document.createElement("td");
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "button button-outline button-small";
      edit.textContent = "Edit";
      edit.addEventListener("click", () => {
        editingRoom = room;
        roomNumber.input.value = room.room_number;
        roomType.input.value = room.room_type_id;
        floor.input.value = room.floor ?? "";
        roomStatus.input.value = room.status;
        roomDescription.input.value = room.notes || "";
        amenities.input.value = (room.amenities || []).join(", ");
        image.input.value = "";
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = null;
        imagePreview.replaceChildren();
        if (room.image_path) {
          const { data } = sb.storage.from("room-images").getPublicUrl(room.image_path);
          const currentImage = document.createElement("img");
          currentImage.src = data.publicUrl;
          currentImage.alt = `Current image for room ${room.room_number}`;
          imagePreview.appendChild(currentImage);
        }
        roomFormButton.textContent = "Save room";
        cancelRoomEdit.hidden = false;
        roomPanel.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      actions.appendChild(edit);
      const deactivate = document.createElement("button");
      deactivate.type = "button";
      deactivate.className = "button button-outline button-small";
      deactivate.textContent = room.status === "inactive" ? "Reactivate" : "Deactivate";
      deactivate.addEventListener("click", async () => {
        const nextStatus = room.status === "inactive" ? "available" : "inactive";
        const { error } = await sb.from("rooms").update({ status: nextStatus }).eq("id", room.id);
        if (error) notify(error.message, "error");
        else { notify(room.status === "inactive" ? "Room reactivated." : "Room deactivated."); await renderModule(title); }
      });
      actions.appendChild(deactivate);
      row.appendChild(actions);
    });
  } else {
    const rooms = await loadRowsByRole(
      "rooms",
      "id,room_number,floor,status,cleaning_status,notes,amenities,image_path,room_type_id,room_types(name,description,capacity,nightly_rate,active)",
      "room_number"
    );
    const panel = addPanel(page, "Room inventory", `${rooms.length} room(s)`);
    makeTable(panel, ["Image", "Room ID", "Room number", "Room type", "Rate", "Maximum occupancy", "Description", "Amenities", "Status"], rooms, (room, row) => {
      const imageCell = document.createElement("td");
      if (room.image_path) {
        const { data } = sb.storage.from("room-images").getPublicUrl(room.image_path);
        const photo = document.createElement("img");
        photo.className = "room-inventory-image";
        photo.src = data.publicUrl;
        photo.alt = `${room.room_number} room`;
        imageCell.appendChild(photo);
      } else imageCell.textContent = "—";
      row.appendChild(imageCell);
      cell(row, room.id);
      cell(row, room.room_number);
      cell(row, room.room_types?.name);
      cell(row, currency(room.room_types?.nightly_rate));
      cell(row, room.room_types?.capacity);
      cell(row, room.notes || room.room_types?.description);
      cell(row, (room.amenities || []).join(", "));
      cell(row, roomReadinessLabel(room));
    });
  }
}

async function renderFacilities(content) {
  const { content: page } = setContentTitle("Facilities & amenities", "Manage guest services and amenities offered with stays.");
  const panel = addPanel(page, "Guest services and amenities", "These services can be posted to a guest reservation.");
  const serviceName = makeInput("Service name", "facilityName");
  const serviceDescription = makeInput("Description", "facilityDescription", "textarea", false);
  const servicePrice = makeInput("Unit price", "facilityPrice", "number");
  servicePrice.input.min = "0";
  servicePrice.input.step = "0.01";
  if (activeRole === "manager") makeForm(panel, [serviceName, serviceDescription, servicePrice], "Add service", async (form) => {
    const { error } = await sb.from("services").insert({
      name: serviceName.input.value.trim(),
      description: serviceDescription.input.value.trim() || null,
      unit_price: Number(servicePrice.input.value)
    });
    if (error) notify(error.message, "error");
    else { notify("Service added."); form.reset(); renderModule("Facilities & Amenities"); }
  });
  const services = await loadRowsByRole("services", "id,name,description,unit_price,active", "name");
  const canEdit = ["manager", "admin"].includes(activeRole);
  const headers = canEdit ? ["Service", "Description", "Unit price", "Status", "Actions"] : ["Service", "Description", "Unit price", "Status"];
  makeTable(panel, headers, services, (service, row) => {
    const showRow = () => {
      row.replaceChildren();
      cell(row, service.name);
      cell(row, service.description);
      cell(row, currency(service.unit_price));
      cell(row, service.active ? "Active" : "Inactive");
      if (!canEdit) return;
      const td = document.createElement("td");
      td.style.cssText = "display:flex;gap:6px;flex-wrap:wrap";
      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn-small";
      editBtn.textContent = "Edit";
      editBtn.addEventListener("click", editRow);
      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "btn btn-small";
      toggleBtn.textContent = service.active ? "Deactivate" : "Activate";
      toggleBtn.addEventListener("click", async () => {
        const { error } = await sb.from("services").update({ active: !service.active }).eq("id", service.id);
        if (error) { notify(error.message, "error"); return; }
        notify(service.active ? "Service deactivated. It can no longer be charged." : "Service activated.");
        renderModule("Facilities & Amenities");
      });
      td.append(editBtn, toggleBtn);
      row.appendChild(td);
    };
    const editRow = () => {
      row.replaceChildren();
      const mk = (value, type) => {
        const input = document.createElement("input");
        input.type = type || "text";
        input.value = value ?? "";
        const td = document.createElement("td");
        td.appendChild(input);
        row.appendChild(td);
        return input;
      };
      const nameIn = mk(service.name);
      const descIn = mk(service.description);
      const priceIn = mk(service.unit_price, "number");
      priceIn.min = "0";
      priceIn.step = "0.01";
      cell(row, service.active ? "Active" : "Inactive");
      const td = document.createElement("td");
      td.style.cssText = "display:flex;gap:6px;flex-wrap:wrap";
      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "btn btn-small";
      saveBtn.textContent = "Save";
      saveBtn.addEventListener("click", async () => {
        const name = nameIn.value.trim();
        const price = Number(priceIn.value);
        if (!name || !Number.isFinite(price) || price < 0) { notify("Enter a name and a price of 0 or more.", "error"); return; }
        const { error } = await sb.from("services").update({
          name,
          description: descIn.value.trim() || null,
          unit_price: price
        }).eq("id", service.id);
        if (error) { notify(error.message, "error"); return; }
        notify("Service updated. New charges use the new price; charges already posted keep theirs.");
        renderModule("Facilities & Amenities");
      });
      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "btn btn-small";
      cancelBtn.textContent = "Cancel";
      cancelBtn.addEventListener("click", showRow);
      td.append(saveBtn, cancelBtn);
      row.appendChild(td);
    };
    showRow();
  });
}

async function renderRoomAssignment(content) {
  const panel = addPanel(content, "Room assignment & transfers", "Review each active reservation's room, reservation ID, guest, assignment time, and occupancy schedule.");
  const reservations = await loadRowsByRole("reservations", "id,room_id,check_in,check_out,status,room_assigned_at,guests(full_name),rooms(room_number,status,cleaning_status)", "check_in");
  const rooms = await loadRowsByRole("rooms", "id,room_number,status,cleaning_status,room_types(name)", "room_number");
  const canTransfer = ["admin", "manager", "receptionist"].includes(activeRole);
  makeTable(panel, ["Reservation ID", "Guest", "Stay schedule", "Assigned room", "Room status", "Reservation status", "Assignment date", "Transfer room"], reservations.filter((item) => ["reserved", "checked_in"].includes(item.status)), (reservation, row) => {
    cell(row, reservation.id);
    cell(row, reservation.guests?.full_name);
    cell(row, `${formatDate(reservation.check_in)} – ${formatDate(reservation.check_out)}`);
    cell(row, reservation.rooms?.room_number);
    cell(row, reservation.status === "checked_in" ? "Occupied (current stay)" : roomReadinessLabel(reservation.rooms || { status: "unknown" }));
    cell(row, humanize(reservation.status));
    cell(row, reservation.room_assigned_at ? new Date(reservation.room_assigned_at).toLocaleString() : "—");
    if (canTransfer) {
      const td = document.createElement("td");
      const select = document.createElement("select");
      rooms.filter((room) =>
        (room.status === "available" &&
          (reservation.check_in > todayLocal() || isRoomReadyForCheckIn(room)))
        || String(room.id) === String(reservation.room_id)
      ).forEach((room) => {
        select.appendChild(new Option(`${room.room_number} · ${room.room_types?.name || ""}`, room.id, false, room.id === reservation.room_id));
      });
      select.addEventListener("change", async () => {
        const { error } = await sb.rpc("assign_reservation_room", {
          p_reservation_id: reservation.id,
          p_room_id: select.value
        });
        if (error) {
          notify(error.message, "error");
          select.value = reservation.room_id;
          return;
        }
        notify("Room assignment updated.");
        renderModule("Room Assignment");
      });
      td.appendChild(select);
      row.appendChild(td);
    } else {
      cell(row, "View only");
    }
  });
}

async function renderMaintenance(content) {
  const canReport = ["guest", "receptionist", "housekeeping", "maintenance", "manager", "admin"].includes(activeRole);
  const canManage = ["maintenance", "manager", "admin"].includes(activeRole);
  const rooms = canReport ? await loadRowsByRole("rooms", "id,room_number", "room_number") : [];
  const panel = addPanel(content, "Maintenance requests", "Report and track property repairs. Financial records are not available in this workspace.");
  if (canReport) {
    const title = makeInput("Issue", "maintenanceTitle");
    const room = makeSelect("Room", "maintenanceRoom", [["", "Common area / not room-specific"], ...rooms.map((item) => [item.id, item.room_number])], false);
    const priority = makeSelect("Priority", "maintenancePriority", [["low", "Low"], ["normal", "Normal"], ["high", "High"], ["urgent", "Urgent"]]);
    const description = makeInput("Description", "maintenanceDescription", "textarea", false);
    makeForm(panel, [title, room, priority, description], "Submit request", async (form) => {
      const { error } = await sb.from("maintenance_requests").insert({
        title: title.input.value.trim(), room_id: room.input.value || null,
        priority: priority.input.value, description: description.input.value.trim() || null,
        reported_by: currentUser.id
      });
      if (error) notify(error.message, "error");
      else { notify("Maintenance request submitted."); form.reset(); renderModule("Maintenance Requests"); }
    });
  }
  const rows = await loadRowsByRole("maintenance_requests", "id,title,priority,status,description,created_at,assigned_to,rooms(room_number)", "created_at");
  makeTable(panel, ["Issue", "Room", "Priority", "Reported", "Description", "Status", ...(canManage ? ["Update"] : [])], rows, (request, row) => {
    cell(row, request.title);
    cell(row, request.rooms?.room_number || "Common area");
    cell(row, humanize(request.priority));
    cell(row, new Date(request.created_at).toLocaleDateString());
    cell(row, request.description);
    cell(row, humanize(request.status));
    if (canManage) {
      const td = document.createElement("td");
      const select = makeSelect("", `maintenance-${request.id}`, [["open", "Open"], ["in_progress", "In progress"], ["resolved", "Resolved"]]).input;
      select.value = request.status;
      select.addEventListener("change", async () => {
        const { error } = await sb.from("maintenance_requests").update({
          status: select.value, resolved_at: select.value === "resolved" ? new Date().toISOString() : null
        }).eq("id", request.id);
        if (error) notify(error.message, "error");
        else { notify("Request updated."); renderModule("Maintenance Requests"); }
      });
      td.appendChild(select);
      row.appendChild(td);
    }
  });
}