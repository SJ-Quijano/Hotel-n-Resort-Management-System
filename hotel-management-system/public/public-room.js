// Presentation details and fallback photos for public room types.
const roomPresentations = {
  "standard room": {
    image: "https://images.unsplash.com/photo-1631049307264-da0ec9d70304?auto=format&fit=crop&w=1200&q=85",
    alt: "Bright standard hotel room with a comfortable bed",
    description: "Basic accommodation with thoughtful comforts for a restful stay.",
    guestRange: "1–2 guests",
    inclusions: ["1 queen bed or 2 single beds", "Private bathroom", "Air conditioning", "Television", "Wi-Fi", "Closet and desk"]
  },
  "deluxe room": {
    image: "https://images.unsplash.com/photo-1591088398332-8a7791972843?auto=format&fit=crop&w=1200&q=85",
    alt: "Spacious deluxe hotel room with a king bed and seating area",
    description: "A spacious interior with added comforts for a more relaxed stay.",
    guestRange: "2–3 guests",
    inclusions: ["1 king or queen bed", "Spacious interior", "Private bathroom", "Mini refrigerator", "Coffee and tea maker", "Balcony, if available"]
  },
  "family room": {
    image: "https://images.unsplash.com/photo-1595576508898-0ad5c879a061?auto=format&fit=crop&w=1200&q=85",
    alt: "Family hotel room with two beds",
    description: "A comfortable room with space for families to settle in together.",
    guestRange: "4–5 guests",
    inclusions: ["2 queen beds", "Spacious family area", "Private bathroom", "Television", "Air conditioning", "Wi-Fi"]
  },
  "executive suite": {
    image: "https://images.unsplash.com/photo-1578683010236-d716f9a3f461?auto=format&fit=crop&w=1200&q=85",
    alt: "Executive suite with a king bed and separate sitting area",
    description: "A suite with a separate living space and room to unwind.",
    guestRange: "2–3 guests",
    inclusions: ["King-size bed", "Separate living area", "Private bathroom", "Dining area", "Mini bar", "Premium toiletries"]
  },
  "honeymoon suite": {
    image: "https://images.unsplash.com/photo-1587985064135-0366536eab42?auto=format&fit=crop&w=1200&q=85",
    alt: "Warmly lit honeymoon suite with a king bed",
    description: "A romantic retreat for two with special touches for your stay.",
    guestRange: "2 guests",
    inclusions: ["King-size bed", "Romantic room setup", "Bathtub", "Private balcony", "Mini bar", "Special room decorations"]
  },
  "private pool villa": {
    image: "https://images.unsplash.com/photo-1584132967334-10e028bd69f7?auto=format&fit=crop&w=1200&q=85",
    alt: "Private villa outdoor lounge beside a swimming pool",
    description: "A private escape with a personal pool and outdoor lounge.",
    guestRange: "2–4 guests",
    inclusions: ["King-size bed", "Private swimming pool", "Private bathroom", "Living area", "Outdoor lounge", "Mini refrigerator"]
  }
};

let allRooms = [];
let activeFilter = "all";

// Normalize room names for matching and filter values.
function normalizeRoomName(name) {
  return String(name || "").trim().toLowerCase().replace(/\s+/g, " ");
}

// Select a presentation for a room, including a fallback for unknown types.
function getRoomPresentation(room, index = 0) {
  const key = normalizeRoomName(room.name);
  const alias = key === "standard" ? "standard room"
    : key === "deluxe" ? "deluxe room"
      : key === "family" ? "family room"
        : key === "suite" ? "executive suite"
          : key;
  const presentation = roomPresentations[alias];
  if (presentation) return presentation;

  const image = Object.values(roomPresentations)[index % Object.keys(roomPresentations).length];
  return {
    ...image,
    alt: `Photo of the ${room.name} room`,
    description: room.description || "A comfortable room for a considered stay.",
    guestRange: `Up to ${room.capacity} ${Number(room.capacity) === 1 ? "guest" : "guests"}`,
    inclusions: room.description ? [room.description] : ["Contact our reservations team for room details."]
  };
}

// Create the room image element from a template or new DOM nodes.
function createRoomArt(room, index, detail = false) {
  const template = document.getElementById("roomCardTemplate");
  if (template) {
    const card = template.content.cloneNode(true);
    const art = card.querySelector("[data-room-art]");
    const image = card.querySelector("[data-room-image]");
    const presentation = getRoomPresentation(room, index);
    art.className = `room-art room-art--${(index % 3) + 1}${detail ? " room-detail-art" : ""}`;
    if (detail) art.dataset.roomArt = "";
    image.src = presentation.image;
    image.alt = presentation.alt;
    image.addEventListener("error", () => image.remove(), { once: true });
    return art;
  }

  const art = document.createElement("div");
  art.className = `room-art room-art--${(index % 3) + 1}${detail ? " room-detail-art" : ""}`;
  if (detail) art.dataset.roomArt = "";
  const image = document.createElement("img");
  const presentation = getRoomPresentation(room, index);
  image.src = presentation.image;
  image.alt = presentation.alt;
  image.loading = "lazy";
  image.addEventListener("error", () => image.remove(), { once: true });
  art.appendChild(image);
  return art;
}

// Format a room nightly rate using the configured currency.
function roomCurrency(value) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: CURRENCY_CODE
  }).format(Number(value));
}

// Replace the room grid with a loading or error status.
function showRoomListStatus(message, isError = false) {
  const template = document.getElementById("roomStatusTemplate");
  if (template) {
    const status = template.content.firstElementChild.cloneNode(true);
    status.classList.toggle("error", isError);
    status.textContent = message;
    document.getElementById("publicRoomGrid").replaceChildren(status);
    return;
  }

  const status = document.createElement("p");
  status.className = `room-list-status${isError ? " error" : ""}`;
  status.textContent = message;
  document.getElementById("publicRoomGrid").replaceChildren(status);
}

// Fill and open the room details dialog.
function openRoomDetails(room, index) {
  const presentation = getRoomPresentation(room, index);
  document.getElementById("roomDetailTitle").textContent = room.name;
  document.getElementById("roomDetailDescription").textContent = presentation.description;
  document.getElementById("roomDetailCapacity").textContent = presentation.guestRange;
  document.getElementById("roomDetailRate").textContent = `${roomCurrency(room.nightly_rate)} per night`;
  document.getElementById("roomDetailInclusions").replaceChildren(
    ...presentation.inclusions.map((item) => {
      const inclusion = document.createElement("li");
      inclusion.textContent = item;
      return inclusion;
    })
  );

  const dialog = document.getElementById("roomDetailDialog");
  const art = createRoomArt(room, index, true);
  dialog.querySelector("[data-room-art]").replaceWith(art);
  dialog.showModal();
}

// Build one room card for the public room grid.
function buildRoomCard(room, index) {
  const template = document.getElementById("roomCardTemplate");
  if (template) {
    const card = template.content.firstElementChild.cloneNode(true);
    const presentation = getRoomPresentation(room, index);
    card.setAttribute("aria-label", `View details for ${room.name}`);
    const art = card.querySelector("[data-room-art]");
    art.className = `room-art room-art--${(index % 3) + 1}`;
    const image = card.querySelector("[data-room-image]");
    image.src = presentation.image;
    image.alt = presentation.alt;
    image.addEventListener("error", () => image.remove(), { once: true });
    card.querySelector("[data-room-name]").textContent = room.name;
    card.querySelector("[data-room-description]").textContent = presentation.description;
    card.querySelector("[data-room-guests]").textContent = presentation.guestRange;
    card.querySelector("[data-room-rate]").textContent = `${roomCurrency(room.nightly_rate)} / night`;
    card.addEventListener("click", () => openRoomDetails(room, index));
    return card;
  }

  const card = document.createElement("button");
  card.className = "public-room-card";
  card.type = "button";
  card.setAttribute("aria-label", `View details for ${room.name}`);
  const presentation = getRoomPresentation(room, index);
  card.appendChild(createRoomArt(room, index));

  const copy = document.createElement("div");
  copy.className = "public-room-copy";
  const title = document.createElement("h3");
  title.textContent = room.name;
  const description = document.createElement("p");
  description.textContent = presentation.description;
  const meta = document.createElement("div");
  meta.className = "public-room-meta";
  const capacity = document.createElement("span");
  capacity.textContent = presentation.guestRange;
  const rate = document.createElement("strong");
  rate.textContent = `${roomCurrency(room.nightly_rate)} / night`;
  meta.append(capacity, rate);
  copy.append(title, description, meta);
  card.appendChild(copy);
  card.addEventListener("click", () => openRoomDetails(room, index));
  return card;
}

// Render room cards for the selected category.
function renderRoomCards() {
  const visible = allRooms
    .map((room, index) => ({ room, index }))
    .filter(({ room }) => activeFilter === "all" || normalizeRoomName(room.name) === activeFilter);
  if (!visible.length) {
    showRoomListStatus("No rooms in this category yet.");
    return;
  }
  document.getElementById("publicRoomGrid")
    .replaceChildren(...visible.map(({ room, index }) => buildRoomCard(room, index)));
}

// Build the room category filter buttons.
function renderRoomFilters() {
  const container = document.querySelector(".room-kind-tabs");
  const filters = [
    { label: "All Rooms", value: "all" },
    ...[...new Set(allRooms.map((room) => room.name))]
      .map((name) => ({ label: name, value: normalizeRoomName(name) }))
  ];
  const template = document.getElementById("roomFilterTemplate");
  container.replaceChildren(...filters.map((filter, index) => {
    const button = template
      ? template.content.firstElementChild.cloneNode(true)
      : document.createElement("button");
    button.className = `kind-tab${index === 0 ? " is-active" : ""}`;
    button.type = "button";
    button.dataset.roomFilter = filter.value;
    button.textContent = filter.label;
    button.addEventListener("click", () => {
      activeFilter = filter.value;
      container.querySelectorAll(".kind-tab").forEach((tab) => {
        tab.classList.toggle("is-active", tab === button);
      });
      renderRoomCards();
    });
    return button;
  }));
}

// Load public room types and initialize the room grid.
async function loadPublicRoomTypes() {
  const { data: rooms, error } = await sb.rpc("get_public_room_types");
  if (error) {
    console.error("Unable to load public room types:", error);
    showRoomListStatus(`Room types could not be loaded: ${error.message}`, true);
    return;
  }
  if (!rooms?.length) {
    showRoomListStatus("There are no active room types to display yet.");
    return;
  }
  allRooms = rooms;
  renderRoomFilters();
  renderRoomCards();
}

document.querySelector(".room-detail-close").addEventListener("click", () => {
  document.getElementById("roomDetailDialog").close();
});
document.getElementById("roomDetailDialog").addEventListener("click", (event) => {
  if (event.target === event.currentTarget) event.currentTarget.close();
});

// Load room types and show a fallback status if the page setup fails.
loadPublicRoomTypes().catch((error) => {
  console.error("Room type page failed to load:", error);
  showRoomListStatus(`Room types could not be loaded: ${error.message}`, true);
});