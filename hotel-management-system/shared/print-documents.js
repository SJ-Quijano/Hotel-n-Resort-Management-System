// Provides shared staff utilities print documents behavior and data handling.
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
          #printArea dd{margin:0;white-space:pre-line}
          #printArea table{width:100%;border-collapse:collapse;font-size:14px}
          #printArea th,#printArea td{text-align:left;padding:6px 4px;border-bottom:1px solid #ccc}
          #printArea .pa-foot{margin-top:28px;font-size:12px;color:#555}
                    @page receipt{margin:0}
          body.printing-doc #printArea.pa-receipt{page:receipt;width:80mm;max-width:80mm;padding:8mm 5mm;
            font-family:"Courier New",Courier,monospace;font-size:12px;line-height:1.5;color:#000}
          .pa-receipt .pa-brand{text-align:center;font-size:18px;font-weight:bold;letter-spacing:.25em;margin:0 0 2px}
          .pa-receipt h1{text-align:center;font-size:13px;letter-spacing:.14em;text-transform:uppercase;margin:0;padding-bottom:8px;border-bottom:1px dashed #000}
          .pa-receipt .pa-ref{text-align:center;color:#000;font-size:12px;margin:6px 0 0}
          .pa-receipt h2{font-size:11px;letter-spacing:.12em;text-transform:uppercase;border-bottom:0;border-top:1px dashed #000;padding-top:8px;margin:12px 0 4px}
          .pa-receipt dl{grid-template-columns:1fr auto;gap:2px 8px;font-size:12px}
          .pa-receipt dt{color:#000}
          .pa-receipt dd{text-align:right}
          .pa-receipt .pa-strong{font-size:14px;font-weight:bold}
          .pa-receipt table{font-size:11px}
          .pa-receipt th,.pa-receipt td{padding:2px 0;border-bottom:1px dashed #999}
          .pa-receipt .pa-foot{text-align:center;color:#000;margin-top:14px;padding-top:8px;border-top:1px dashed #000}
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

  function printDocument({ heading, reference, sections, footer, layout }) {
    const area = ensurePrintArea();
    area.replaceChildren();
    area.className = layout === "receipt" ? "pa-receipt" : "";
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
        section.rows.forEach(([label, value, strong]) => {
          const dt = document.createElement("dt");
          dt.textContent = label;
          const dd = document.createElement("dd");
          if (strong) { dt.className = "pa-strong"; dd.className = "pa-strong"; }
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
      `${record.adults ?? 0} adult(s) · ${record.children ?? 0} child(ren)`;
    const nights = nightsOf(reservation);
    const rate = Number(reservation.nightly_rate || 0);
    const requestLines = String(reservation.special_requests || "")
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const markerTextOf = (line) => {
      const text = String(line || "").trim();
      if (!text.startsWith("[")) return "";
      const close = text.indexOf("]");
      return close >= 0 ? text.slice(0, close + 1) : "";
    };
    const specialRequests = requestLines
      .filter((line) => {
        const marker = markerTextOf(line).toLowerCase();
        return !marker.startsWith("[guest change request") && !marker.startsWith("[change request handled") && !marker.startsWith("[request handled");
      })
      .map((line) => `- ${line}`)
      .join("\n");
    const changeRequests = requestLines
      .filter((line) => markerTextOf(line).toLowerCase().startsWith("[guest change request") || markerTextOf(line).toLowerCase().startsWith("[change request handled"))
      .map((line) => {
        const marker = markerTextOf(line).toLowerCase();
        const status = marker.startsWith("[guest change request") ? "Pending" : "Completed";
        return `- ${line.slice(markerTextOf(line).length).trim()} (${status})`;
      })
      .join("\n");
    printDocument({
      heading: "Booking confirmation",
      reference: `Reservation reference: ${String(reservation.id).slice(0, 8).toUpperCase()}`,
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
            ["Special requests", specialRequests || "No special requests"],
            ["Change requests", changeRequests || "No change requests"],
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

