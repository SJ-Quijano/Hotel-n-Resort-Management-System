  function ensurePrintArea() {
    if (!document.getElementById("fdPrintStyles")) {
      const style = document.createElement("style");
      style.id = "fdPrintStyles";
      style.textContent = `
        #printArea{display:none}
        @media print{
          body.printing-doc > *:not(#printArea){display:none !important}
          body.printing-doc #printArea{display:block;font-family:Georgia,"Times New Roman",serif;color:#111;
            background:#fff;padding:24px;max-width:720px;margin:0 auto}
          #printArea .pa-brand{font-size:13px;letter-spacing:.14em;margin-bottom:16px}
          #printArea h1{font-size:28px;margin:0 0 4px}
          #printArea .pa-ref{color:#555;margin:0 0 8px;font-size:14px}
          #printArea h2{font-size:15px;margin:22px 0 8px;padding-bottom:4px;border-bottom:1px solid #999}
          #printArea dl{display:grid;grid-template-columns:200px 1fr;gap:6px 16px;margin:0;font-size:14px}
          #printArea dt{color:#555}
          #printArea dd{margin:0}
          #printArea table{width:100%;border-collapse:collapse;font-size:14px}
          #printArea th,#printArea td{text-align:left;padding:6px 4px;border-bottom:1px solid #ccc}
          #printArea .pa-foot{margin-top:28px;font-size:12px;color:#555}
        }`;
      document.head.appendChild(style);
    }
    let area = document.getElementById("printArea");
    if (!area) {
      area = document.createElement("div");
      area.id = "printArea";
      document.body.appendChild(area);
    }
    return area;
  }

  function printDocument({ heading, reference, sections, footer }) {
    const area = ensurePrintArea();
    area.replaceChildren();
    const brand = document.createElement("div");
    brand.className = "pa-brand";
    brand.textContent = "LUNARA · HOTEL & RESORT";
    const title = document.createElement("h1");
    title.textContent = heading;
    area.append(brand, title);
    if (reference) {
      const ref = document.createElement("p");
      ref.className = "pa-ref";
      ref.textContent = reference;
      area.appendChild(ref);
    }
    sections.forEach((section) => {
      if (section.title) {
        const h2 = document.createElement("h2");
        h2.textContent = section.title;
        area.appendChild(h2);
      }
      if (section.rows) {
        const list = document.createElement("dl");
        section.rows.forEach(([label, value]) => {
          const dt = document.createElement("dt");
          dt.textContent = label;
          const dd = document.createElement("dd");
          dd.textContent = value === null || value === undefined || value === "" ? "—" : String(value);
          list.append(dt, dd);
        });
        area.appendChild(list);
      }
      if (section.table) {
        const table = document.createElement("table");
        const head = document.createElement("tr");
        section.table.headers.forEach((header) => {
          const th = document.createElement("th");
          th.textContent = header;
          head.appendChild(th);
        });
        table.appendChild(head);
        section.table.rows.forEach((values) => {
          const tr = document.createElement("tr");
          values.forEach((value) => {
            const td = document.createElement("td");
            td.textContent = value === null || value === undefined || value === "" ? "—" : String(value);
            tr.appendChild(td);
          });
          table.appendChild(tr);
        });
        area.appendChild(table);
      }
    });
    if (footer) {
      const foot = document.createElement("p");
      foot.className = "pa-foot";
      foot.textContent = footer;
      area.appendChild(foot);
    }
    document.body.classList.add("printing-doc");
    const cleanup = () => document.body.classList.remove("printing-doc");
    window.addEventListener("afterprint", cleanup, { once: true });
    window.print();
  }

  function printBookingConfirmation(reservation) {
    const hm = (value) => (value ? String(value).slice(0, 5) : "—");
    const guestName = (record) => record.guests?.full_name || "Guest";
    const roomLabel = (record) => (record.rooms
      ? `${record.rooms.room_number} · ${record.rooms.room_types?.name || "Room"}`
      : "—");
    const nightsOf = (record) =>
      Math.max(0, Math.round((new Date(`${record.check_out}T00:00:00`) - new Date(`${record.check_in}T00:00:00`)) / 86400000));
    const guestCountOf = (record) =>
      `${Number(record.adults || 0) + Number(record.children || 0)} (${record.adults} adult(s), ${record.children} child(ren))`;
    const nights = nightsOf(reservation);
    const rate = Number(reservation.nightly_rate || 0);
    printDocument({
      heading: "Booking confirmation",
      reference: `Reservation reference: ${reservation.id}`,
      sections: [
        {
          title: "Guest",
          rows: [
            ["Name", guestName(reservation)],
            ["Phone", reservation.guests?.phone],
            ["Email", reservation.guests?.email]
          ]
        },
        {
          title: "Stay",
          rows: [
            ["Room", roomLabel(reservation)],
            ["Check-in", `${formatDate(reservation.check_in)} from ${hm(reservation.check_in_time)}`],
            ["Check-out", `${formatDate(reservation.check_out)} by ${hm(reservation.check_out_time)}`],
            ["Nights", nights],
            ["Guests", guestCountOf(reservation)],
            ["Special requests", reservation.special_requests],
            ["Status", humanize(reservation.status)]
          ]
        },
        {
          title: "Price",
          rows: [
            ["Nightly rate", currency(rate)],
            ["Estimated room total", currency(nights * rate)],
            ["Payment", "Pay at the property"]
          ]
        }
      ],
      footer: "Please bring a valid ID at check-in. Taxes and any additional charges are confirmed by the property."
    });
  }

