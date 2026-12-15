const bookingState = {
  user: null,
  room: null,
  search: null,
  contact: null,
  profile: null
};
const BOOKING_DRAFT_KEY = "lunara_booking_draft";

/* ---------- dates ---------- */
function localDateOffset(days) {
  return calendarDateOffset(manilaDateString(), days);
}

function dateOffsetFrom(value, days) {
  return calendarDateOffset(value, days);
}

function currentYearBookingLimits() {
  const year = Number(manilaDateString().slice(0, 4));
  const lastCheckout = `${year}-12-31`;
  return {
    year,
    lastCheckIn: dateOffsetFrom(lastCheckout, -1),
    lastCheckout
  };
}

function isWithinBookingYear(value, maximum) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && value <= maximum;
}

function nightsBetween(checkIn, checkOut) {
  const [inYear, inMonth, inDay] = checkIn.split("-").map(Number);
  const [outYear, outMonth, outDay] = checkOut.split("-").map(Number);
  return (Date.UTC(outYear, outMonth - 1, outDay) - Date.UTC(inYear, inMonth - 1, inDay)) / 86400000;
}

function formatBookingDate(value) {
  return formatManilaDate(value);
}

/* ---------- small helpers ---------- */
function bookingCurrency(value) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: CURRENCY_CODE
  }).format(Number(value));
}

function setText(id, value) {
  document.getElementById(id).textContent = value;
}

function showBookingStatus(message, type = "error") {
  const status = document.getElementById("bookingStatus");
  status.textContent = message;
  status.className = `booking-status visible${type === "error" ? " error" : " success"}`;
}

function clearBookingStatus() {
  const status = document.getElementById("bookingStatus");
  status.textContent = "";
  status.className = "booking-status";
}

function saveBookingDraft() {
  const draft = {
    search: bookingState.search,
    roomId: String(bookingState.room.id)
  };
  try {
    sessionStorage.setItem(BOOKING_DRAFT_KEY, JSON.stringify(draft));
    return true;
  } catch (storageError) {
    showBookingStatus("Your search and room selection could not be saved for account creation. Please enable session storage and try again.");
    console.error("Unable to save booking draft:", storageError);
    return false;
  }
}

function readBookingDraft() {
  try {
    const saved = sessionStorage.getItem(BOOKING_DRAFT_KEY);
    return saved ? JSON.parse(saved) : null;
  } catch (storageError) {
    console.error("Unable to read booking draft:", storageError);
    return null;
  }
}

function clearBookingDraft() {
  try {
    sessionStorage.removeItem(BOOKING_DRAFT_KEY);
  } catch (storageError) {
    console.error("Unable to clear booking draft:", storageError);
  }
}

async function requireGuestAccount() {
  const { data, error } = await sb.auth.getSession();
  if (error) {
    showBookingStatus(`Unable to check your sign-in: ${error.message}`);
    return false;
  }
  bookingState.user = data.session?.user || null;
  if (bookingState.user) return requireGuestRole();

  window.location.assign("../auth/signup.html?next=book.html");
  return false;
}

function blockBooking(message) {
  const app = document.getElementById("bookingApp");
  app.hidden = false;
  app.querySelectorAll("button, input, select, textarea").forEach((control) => {
    control.disabled = true;
  });
  showBookingStatus(message);
}

async function requireGuestRole() {
  const { data: role, error } = await sb.rpc("current_role");
  if (error) {
    blockBooking("We couldn’t verify your account type. Please sign in again before booking.");
    console.error("Unable to verify booking account role:", error);
    return false;
  }
  if (role === "guest") return true;

  await RoleGuard.redirectByRole();
  return false;
}

// The steps and the progress list are in the HTML; each carries a data-step name.
async function showBookingStep(name) {
  if (name === "guest" && !await requireGuestAccount()) return;
  document.querySelectorAll(".booking-step").forEach((section) => {
    section.hidden = section.dataset.step !== name;
  });
  document.querySelectorAll(".booking-steps li").forEach((item) => {
    item.classList.toggle("active", item.dataset.step === name);
    if (name === "complete") item.classList.add("completed");
  });
  clearBookingStatus();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* ---------- after a booking: back home automatically ---------- */
// A visitor goes to the home page; a signed-in guest goes to their own dashboard.
const RETURN_HOME_SECONDS = 8;
let returnTimer = null;

function stopReturnCountdown() {
  if (returnTimer) window.clearInterval(returnTimer);
  returnTimer = null;
  document.getElementById("redirectNote").hidden = true;
  document.getElementById("stayHere").hidden = true;
}

function startReturnCountdown() {
  const seconds = document.getElementById("redirectSeconds");
  const unit = document.getElementById("redirectUnit");
  let left = RETURN_HOME_SECONDS;
  const showLeft = () => {
    seconds.textContent = left;
    unit.textContent = left === 1 ? "second" : "seconds";
  };
  setText("redirectWhere", bookingState.user ? "your dashboard" : "the home page");
  showLeft();
  document.getElementById("redirectNote").hidden = false;
  document.getElementById("stayHere").hidden = false;
  returnTimer = window.setInterval(() => {
    left -= 1;
    if (left <= 0) {
      window.clearInterval(returnTimer);
      returnTimer = null;
      window.location.assign(document.getElementById("doneLink").href);
      return;
    }
    showLeft();
  }, 1000);
}

/* ---------- confirmation email ---------- */
// The reservation is already saved when this runs, so an email problem never cancels the booking.
// The edge function emails the address stored on the reservation; the page only sends the reservation id.
async function sendConfirmationEmail(reservationId) {
  const note = document.getElementById("emailNote");
  note.hidden = false;
  note.textContent = "Sending your confirmation email…";
  try {
    const { data, error } = await sb.functions.invoke("booking-confirmation", { body: { reservation_id: reservationId } });
    if (error || !data?.sent) throw new Error(error?.message || data?.error || "The email was not sent.");
    note.textContent = `A confirmation email was sent to ${data.to}. If you don’t see it, check your spam folder.`;
  } catch (emailError) {
    console.error("Confirmation email failed:", emailError);
    note.textContent = "Your reservation is saved, but we couldn’t send the confirmation email. Please keep your reference number.";
  }
}

/* ---------- summaries (the layout is in book.html; this only fills in the text) ---------- */
function fillBookingSummaries() {
  const { room, search, contact } = bookingState;
  const nights = `${search.nights} ${search.nights === 1 ? "night" : "nights"}`;
  const adults = `${search.adults} ${search.adults === 1 ? "adult" : "adults"}`;
  const children = search.children ? `, ${search.children} ${search.children === 1 ? "child" : "children"}` : "";
  const subtotal = bookingCurrency(Number(room.nightly_rate) * search.nights);

  setText("sumRoom", `${room.room_type} · Room ${room.room_number}`);
  setText("sumStay", `${formatBookingDate(search.checkIn)} – ${formatBookingDate(search.checkOut)} (${nights})`);
  setText("sumArrival", search.checkInTime);
  setText("sumDeparture", search.checkOutTime);
  setText("sumGuests", `${adults}${children}`);
  setText("sumCapacity", `Up to ${room.capacity} guests`);
  setText("sumGuest", contact.fullName);
  setText("sumEmail", contact.email || bookingState.user?.email || "—");
  setText("sumPhone", contact.phone);

  setText("sumRate", `${bookingCurrency(room.nightly_rate)} × ${nights}`);
  setText("sumSubtotal", subtotal);
  setText("finalTotalValue", subtotal);
}

/* ---------- available rooms (the card layout is the <template> in book.html) ---------- */
function clearRoomResults() {
  document.getElementById("roomGrid").replaceChildren();
  document.getElementById("resultsTitle").hidden = true;
  document.getElementById("resultsEmpty").hidden = true;
}

function renderAvailableRooms(rooms) {
  clearRoomResults();
  const needed = bookingState.search.adults + bookingState.search.children;
  const suitableRooms = rooms.filter((room) => Number(room.capacity) >= needed);
  if (!suitableRooms.length) {
    const empty = document.getElementById("resultsEmpty");
    empty.textContent = rooms.length
      ? "Rooms are available, but none have enough capacity for your group. Try a smaller group or a different room type."
      : "No rooms are available for those dates. Try another date range.";
    empty.hidden = false;
    return;
  }

  const title = document.getElementById("resultsTitle");
  title.textContent = `${suitableRooms.length} ${suitableRooms.length === 1 ? "room" : "rooms"} available`;
  title.hidden = false;

  const template = document.getElementById("roomCardTemplate");
  const grid = document.getElementById("roomGrid");
  suitableRooms.forEach((room) => {
    const card = template.content.cloneNode(true);
    const field = (name) => card.querySelector(`[data-field="${name}"]`);
    field("type").textContent = room.room_type;
    field("number").textContent = `Room ${room.room_number}`;
    field("capacity").textContent = `Up to ${room.capacity} guests`;
    field("rate").textContent = `${bookingCurrency(room.nightly_rate)} / night`;
    card.querySelector("[data-choose]").addEventListener("click", async () => {
      bookingState.room = room;
      if (!saveBookingDraft()) return;
      const { user, contact } = bookingState;
      document.getElementById("guestName").value = contact?.fullName || bookingState.profile?.full_name || user?.user_metadata?.full_name || "";
      document.getElementById("guestEmail").value = user?.email || contact?.email || "";
      document.getElementById("guestPhone").value = contact?.phone || bookingState.profile?.phone || user?.user_metadata?.phone || "";
      await showBookingStep("guest");
    });
    grid.appendChild(card);
  });
}

async function fetchAvailableRooms(search) {
  const { data: rooms, error: availabilityError } = await sb.rpc("get_available_rooms", {
    p_check_in: search.checkIn,
    p_check_out: search.checkOut,
    p_room_type_id: search.roomTypeId
  });
  if (availabilityError) throw new Error(availabilityError.message);

  let availableRooms = rooms || [];
  if (availableRooms.length) {
    const { data: roomStates, error: roomStateError } = await sb.rpc("get_room_cleaning_states", {
      p_room_ids: availableRooms.map((room) => String(room.id))
    });
    if (roomStateError) throw new Error(roomStateError.message);
    const stateByRoom = new Map((roomStates || []).map((room) => [String(room.room_id), room]));
    availableRooms = availableRooms.filter((room) => {
      const state = stateByRoom.get(String(room.id));
      if (!state || ["maintenance", "out_of_service", "inactive"].includes(state.status)) return false;
      if (search.checkIn > localDateOffset(0)) return true;
      return ["clean", "inspected"].includes(state.cleaning_status) &&
        !["cleaning", "occupied"].includes(state.status);
    });
  }
  return availableRooms;
}

async function restoreBookingDraft() {
  if (!bookingState.user) return;
  const draft = readBookingDraft();
  if (!draft?.search || !draft?.roomId) return;

  const { search } = draft;
  Object.entries({
    checkIn: search.checkIn,
    checkOut: search.checkOut,
    checkInTime: search.checkInTime,
    checkOutTime: search.checkOutTime,
    adults: search.adults,
    children: search.children,
    roomType: search.roomTypeId || ""
  }).forEach(([id, value]) => {
    document.getElementById(id).value = value;
  });

  bookingState.search = search;
  try {
    const rooms = await fetchAvailableRooms(search);
    renderAvailableRooms(rooms);
    const selectedRoom = rooms.find((room) => String(room.id) === String(draft.roomId));
    if (!selectedRoom) {
      bookingState.room = null;
      showBookingStep("search");
      showBookingStatus("Your selected room is no longer available for those dates. Choose another available room to continue.");
      return;
    }
    bookingState.room = selectedRoom;
    document.getElementById("guestName").value = bookingState.profile?.full_name || bookingState.user.user_metadata?.full_name || "";
    document.getElementById("guestEmail").value = bookingState.user.email || "";
    document.getElementById("guestPhone").value = bookingState.profile?.phone || bookingState.user.user_metadata?.phone || "";
    await showBookingStep("guest");
  } catch (restoreError) {
    showBookingStep("search");
    showBookingStatus(`Unable to restore your booking: ${restoreError.message}`);
  }
}

/* ---------- page start ---------- */
async function initBookingPage() {
  const { data, error } = await sb.auth.getSession();
  if (error) {
    document.getElementById("bookingApp").hidden = false;
    showBookingStatus(`Unable to check your sign-in: ${error.message}`);
    return;
  }
  bookingState.user = data.session?.user || null;

  if (bookingState.user && !await requireGuestRole()) return;

  if (bookingState.user) {
    const { data: guestRow } = await sb
      .from("guests")
      .select("full_name,phone")
      .eq("profile_id", bookingState.user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    bookingState.profile = guestRow || null;
  }

  // Signed-in guests go back to their own dashboard instead of the public home page.
  // The link texts for that case are written in book.html (data-member-text).
  const guestEmail = document.getElementById("guestEmail");
  if (bookingState.user) {
    const home = "../guest/guest-dashboard.html";
    document.querySelectorAll(".brand-booking, .booking-home-link, #doneLink").forEach((link) => { link.href = home; });
    document.querySelectorAll("[data-member-text]").forEach((link) => { link.textContent = link.dataset.memberText; });
    // The account's email is used, so the field is hidden and no longer required.
    guestEmail.readOnly = true;
    guestEmail.required = false;
    document.getElementById("guestEmailField").hidden = true;
    document.getElementById("memberNote").hidden = false;
  }
  document.getElementById("bookingApp").hidden = false;

  const { data: settings, error: settingsError } = await sb.rpc("public_booking_settings");
  if (settingsError) {
    document.getElementById("searchRooms").disabled = true;
    document.getElementById("completeBooking").disabled = true;
    showBookingStatus(`Unable to load booking settings: ${settingsError.message}`);
    return;
  }
  // Admin > System settings > "Online booking enabled". When it is off, guests cannot search or book.
  if (settings.online_booking_enabled === false) {
    document.getElementById("searchRooms").disabled = true;
    document.getElementById("completeBooking").disabled = true;
    showBookingStatus("Online booking is temporarily unavailable. Please contact the hotel to make a reservation.");
    return;
  }
  if (!settings.default_check_in_time || !settings.default_check_out_time) {
    document.getElementById("searchRooms").disabled = true;
    document.getElementById("completeBooking").disabled = true;
    showBookingStatus("Default check-in and check-out times are not configured. Please contact the hotel.");
    return;
  }
  document.getElementById("checkInTime").value = settings.default_check_in_time.slice(0, 5);
  document.getElementById("checkOutTime").value = settings.default_check_out_time.slice(0, 5);

  document.getElementById("stayHere").addEventListener("click", stopReturnCountdown);
  document.getElementById("printConfirmation").addEventListener("click", () => {
    window.addEventListener("afterprint", () => document.body.classList.remove("printing-confirmation"), { once: true });
    document.body.classList.add("printing-confirmation");
    window.print();
  });

  const checkIn = document.getElementById("checkIn");
  const checkOut = document.getElementById("checkOut");
  const yearLimits = currentYearBookingLimits();
  const today = localDateOffset(0);
  const tomorrow = localDateOffset(1);
  checkIn.min = today;
  checkIn.max = yearLimits.lastCheckIn;
  checkOut.max = yearLimits.lastCheckout;
  if (today <= yearLimits.lastCheckIn) {
    checkIn.value = tomorrow <= yearLimits.lastCheckIn ? tomorrow : today;
    checkOut.min = dateOffsetFrom(checkIn.value, 1);
    checkOut.value = checkOut.min;
  } else {
    checkIn.value = "";
    checkOut.value = "";
    document.getElementById("searchRooms").disabled = true;
    showBookingStatus(`No one-night stays can start before the end of ${yearLimits.year}.`);
  }
  checkIn.addEventListener("change", () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(checkIn.value)) return;
    checkOut.min = dateOffsetFrom(checkIn.value, 1);
    if (checkOut.value < checkOut.min || checkOut.value > yearLimits.lastCheckout) {
      checkOut.value = checkOut.min <= yearLimits.lastCheckout ? checkOut.min : "";
    }
  });

  const { data: roomTypes, error: roomTypesError } = await sb.rpc("get_active_room_types");
  if (roomTypesError) {
    showBookingStatus(`Unable to load room types: ${roomTypesError.message}`);
    return;
  }
  roomTypes.forEach((roomType) => {
    document.getElementById("roomType").appendChild(new Option(roomType.name, roomType.id));
  });

  /* ---- step 1: search for rooms ---- */
  document.getElementById("availabilityForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const { data: settingsNow, error: settingsNowError } = await sb.rpc("public_booking_settings");
    if (settingsNowError) {
      document.getElementById("searchRooms").disabled = true;
      document.getElementById("completeBooking").disabled = true;
      showBookingStatus(`Unable to verify booking settings: ${settingsNowError.message}`);
      return;
    }
    if (settingsNow.online_booking_enabled === false) {
      document.getElementById("searchRooms").disabled = true;
      document.getElementById("completeBooking").disabled = true;
      showBookingStatus("Online booking is temporarily unavailable. Please contact the hotel to make a reservation.");
      return;
    }
    clearBookingStatus();
    const checkInValue = checkIn.value;
    const checkOutValue = checkOut.value;
    const dateError = `Dates must use a four-digit year and stay within ${yearLimits.year}.`;
    if (checkInValue && !isWithinBookingYear(checkInValue, yearLimits.lastCheckIn)) {
      showBookingStatus(dateError);
      checkIn.focus();
      return;
    }
    if (checkOutValue && !isWithinBookingYear(checkOutValue, yearLimits.lastCheckout)) {
      showBookingStatus(dateError);
      checkOut.focus();
      return;
    }
    if (!form.reportValidity()) return;

    const adults = Number(document.getElementById("adults").value);
    const children = Number(document.getElementById("children").value);
    if (checkOutValue <= checkInValue || checkInValue < localDateOffset(0)) {
      showBookingStatus("Choose a valid check-in date and a later check-out date.");
      return;
    }
    if (!Number.isInteger(adults) || adults < 1 || !Number.isInteger(children) || children < 0) {
      showBookingStatus("Enter a valid number of adults and children.");
      return;
    }

    const searchButton = document.getElementById("searchRooms");
    clearRoomResults();
    searchButton.disabled = true;
    searchButton.textContent = "Checking rooms…";
    bookingState.search = {
      checkIn: checkInValue,
      checkOut: checkOutValue,
      checkInTime: document.getElementById("checkInTime").value,
      checkOutTime: document.getElementById("checkOutTime").value,
      adults,
      children,
      roomTypeId: document.getElementById("roomType").value || null,
      nights: nightsBetween(checkInValue, checkOutValue)
    };
    try {
      const availableRooms = await fetchAvailableRooms(bookingState.search);
      renderAvailableRooms(availableRooms);
    } catch (searchError) {
      showBookingStatus(`Unable to check room availability: ${searchError.message}`);
    } finally {
      searchButton.disabled = false;
      searchButton.textContent = "Search available rooms";
    }
  });

  /* ---- step 2: guest details ----
     The browser checks the name, email and phone before this runs (rules are in book.html). */
  document.getElementById("guestForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    bookingState.contact = {
      fullName: document.getElementById("guestName").value.trim(),
      email: guestEmail.value.trim(),
      phone: document.getElementById("guestPhone").value.trim(),
      specialRequests: document.getElementById("specialRequests").value.trim()
    };
    if (!await requireGuestAccount()) return;
    fillBookingSummaries();
    showBookingStep("room");
  });

  document.querySelectorAll("[data-back]").forEach((button) => {
    button.addEventListener("click", () => showBookingStep(button.dataset.back));
  });
  document.querySelectorAll("[data-next]").forEach((button) => {
    button.addEventListener("click", () => showBookingStep(button.dataset.next));
  });

  /* ---- step 5: complete the booking ---- */
  document.getElementById("completeBooking").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const { data: settingsNow, error: settingsNowError } = await sb.rpc("public_booking_settings");
    if (settingsNowError) {
      document.getElementById("searchRooms").disabled = true;
      button.disabled = true;
      showBookingStatus(`Unable to verify booking settings: ${settingsNowError.message}`);
      return;
    }
    if (settingsNow.online_booking_enabled === false) {
      document.getElementById("searchRooms").disabled = true;
      button.disabled = true;
      showBookingStep("search");
      showBookingStatus("Online booking is temporarily unavailable. Please contact the hotel to make a reservation.");
      return;
    }
    if (!await requireGuestAccount()) return;
    if (!bookingState.room || !bookingState.search || !bookingState.contact) {
      showBookingStatus("Complete the room search and guest details before confirming your reservation.");
      return;
    }
    const currentYearLimits = currentYearBookingLimits();
    if (
      !isWithinBookingYear(bookingState.search.checkIn, currentYearLimits.lastCheckIn)
      || !isWithinBookingYear(bookingState.search.checkOut, currentYearLimits.lastCheckout)
    ) {
      showBookingStep("search");
      showBookingStatus(`Dates must use a four-digit year and stay within ${currentYearLimits.year}.`);
      return;
    }
    button.disabled = true;
    button.textContent = "Completing booking…";
    clearBookingStatus();
    try {
      const reservationParams = {
        p_room_id: String(bookingState.room.id),
        p_check_in: bookingState.search.checkIn,
        p_check_out: bookingState.search.checkOut,
        p_check_in_time: bookingState.search.checkInTime,
        p_check_out_time: bookingState.search.checkOutTime,
        p_adults: bookingState.search.adults,
        p_children: bookingState.search.children,
        p_full_name: bookingState.contact.fullName,
        p_phone: bookingState.contact.phone,
        p_special_requests: bookingState.contact.specialRequests || null
      };
      const { data: reservationId, error: reservationError } = await sb.rpc(
        "reserve_room_with_details",
        reservationParams
      );
      if (reservationError) throw new Error(reservationError.message);

      clearBookingDraft();
      setText("confRef", String(reservationId).slice(0, 8).toUpperCase());
      setText("confGuestName", bookingState.contact.fullName);
      setText("confGuestEmail", bookingState.contact.email || bookingState.user?.email || "—");
      setText("confGuestPhone", bookingState.contact.phone);
      setText("confRoomType", bookingState.room.room_type);
      setText("confRoomNumber", String(bookingState.room.room_number));
      setText("confGuests", `${bookingState.search.adults} adult(s) · ${bookingState.search.children} child(ren)`);
      setText("confCheckIn", formatBookingDate(bookingState.search.checkIn));
      setText("confCheckOut", formatBookingDate(bookingState.search.checkOut));
      setText("confArrival", bookingState.search.checkInTime);
      setText("confDeparture", bookingState.search.checkOutTime);
      setText("confRequests", bookingState.contact.specialRequests || "None");
      setText("confStatus", "Reservation received");
      setText("confNights", `× ${bookingState.search.nights} night(s)`);
      setText("confRate", bookingCurrency(Number(bookingState.room.nightly_rate)));
      setText("confNightCount", String(bookingState.search.nights));
      setText("confSubtotal", bookingCurrency(Number(bookingState.room.nightly_rate) * bookingState.search.nights));
      setText("confTotal", bookingCurrency(Number(bookingState.room.nightly_rate) * bookingState.search.nights));
      sendConfirmationEmail(reservationId);
      showBookingStep("complete");
      startReturnCountdown();
    } catch (bookingError) {
      const text = bookingError.message || "";
      button.disabled = false;
      button.textContent = "Complete booking";
      // The database checks the details again; send the guest back to the field it rejected.
      const detailIssues = [
        [/email/i, "guestEmail", "The booking system could not accept that email address. Please check it and try again."],
        [/valid guest name/i, "guestName", "Please enter your full name."],
        [/contact phone/i, "guestPhone", "Please enter a phone number we can reach you on."]
      ];
      const issue = detailIssues.find(([pattern]) => pattern.test(text));
      if (issue) {
        showBookingStep("guest");
        showBookingStatus(issue[2]);
        document.getElementById(issue[1]).focus();
        return;
      }
      showBookingStatus(`We couldn’t complete the booking: ${text}`);
    }
  });

  await restoreBookingDraft();
}

initBookingPage().catch((error) => {
  document.getElementById("bookingApp").hidden = false;
  showBookingStatus(`Booking page failed to load: ${error.message}`);
});