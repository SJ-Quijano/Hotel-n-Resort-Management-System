// Provides shared staff utilities print documents behavior and data handling.
  function ensurePrintArea() {
    if (!document.getElementById("fdPrintStyles")) {
      const style = document.createElement("style");
      style.id = "fdPrintStyles";
      style.textContent = `
        #printArea{display:none}
        @media print{
          @page{size:A4;margin:14mm}
          @page receipt{size:A4;margin:8mm}
          body.printing-doc > *:not(#printArea){display:none !important}
          body.printing-doc #printArea{display:block;font-family:"DM Sans","Segoe UI",Arial,sans-serif;color:#1c3038;
            background:#fff;padding:18mm 16mm;max-width:210mm;margin:0 auto;border-top:5mm solid #122b3a}
          #printArea .pa-brand{display:flex;align-items:center;gap:10px;margin-bottom:18px;padding-bottom:12px;
            border-bottom:1.5px solid #c49a5a;color:#122b3a;font-size:13px;font-weight:700;letter-spacing:.14em}
          #printArea .pa-mark{display:grid;width:38px;height:38px;place-items:center;flex:0 0 38px;
            border:1px solid #c49a5a;color:#a17d49;font:600 21px "Playfair Display",Georgia,serif}
          #printArea .pa-brand-copy{display:block}
          #printArea .pa-brand-copy small{display:block;margin-top:3px;color:#718087;font-size:8px;letter-spacing:.18em}
          #printArea .pa-property{margin:-10px 0 14px;padding-left:49px;color:#718087;font-size:10px}
          #printArea h1{color:#122b3a;font:600 25px "Playfair Display",Georgia,serif;margin:0 0 5px}
          #printArea .pa-ref{color:#718087;margin:0 0 8px;font-size:12px}
          #printArea h2{color:#122b3a;font-size:11px;margin:18px 0 7px;padding-bottom:5px;
            border-bottom:1px solid #e4e6e2;letter-spacing:.12em;text-transform:uppercase}
          #printArea dl{display:grid;grid-template-columns:200px 1fr;gap:6px 16px;margin:0;font-size:12px}
          #printArea dt{color:#718087}
          #printArea dd{margin:0;white-space:pre-line;color:#1c3038}
          #printArea table{width:100%;border-collapse:collapse;font-size:12px}
          #printArea th,#printArea td{text-align:left;padding:7px 5px;border-bottom:1px solid #e4e6e2}
          #printArea th{color:#a17d49;font-size:10px;letter-spacing:.08em;text-transform:uppercase}
          #printArea .pa-strong{color:#122b3a;font-weight:700}
          #printArea .pa-foot{margin-top:24px;padding-top:12px;border-top:1px solid #c49a5a;
            color:#718087;font:italic 12px "Playfair Display",Georgia,serif;text-align:center}
          body.printing-doc #printArea.pa-receipt{
            page:receipt;width:194mm;max-width:194mm;box-sizing:border-box;margin:0 auto;padding:6mm 7mm;
            border-top:3mm solid #122b3a;background-color:#fff;color:#252b2e;font-size:9.5px;line-height:1.28;
            -webkit-print-color-adjust:exact!important;print-color-adjust:exact!important
          }
          body.printing-doc #printArea.pa-receipt *{
            -webkit-print-color-adjust:exact!important;print-color-adjust:exact!important
          }
          #printArea.pa-receipt .pa-brand{
            gap:8px;margin-bottom:8px;padding:6px 9px;background-color:#f5f4f0;border-bottom:1.5px solid #c49a5a;font-size:11px
          }
          #printArea.pa-receipt .pa-mark{width:30px;height:30px;flex-basis:30px;font-size:17px}
          #printArea.pa-receipt .pa-brand-copy small{margin-top:2px;font-size:7px}
          #printArea.pa-receipt .pa-property{margin:0 0 7px;padding:4px 9px;background-color:#f5f4f0;color:#52636a;font-size:8px}
          #printArea.pa-receipt h1{text-align:left;color:#122b3a;font-size:19px;margin:0 0 3px}
          #printArea.pa-receipt .pa-ref{
            margin:0 0 6px;padding:4px 8px;background-color:#f5f4f0;border-left:2px solid #c49a5a;color:#52636a;font-size:9px
          }
          #printArea.pa-receipt .pa-section-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2mm 7mm}
          #printArea.pa-receipt .pa-section{min-width:0;break-inside:avoid;page-break-inside:avoid}
          #printArea.pa-receipt .pa-section--wide{grid-column:1/-1}
          #printArea.pa-receipt h2{
            margin:7px 0 4px;padding:4px 7px;border:0;border-left:2px solid #c49a5a;
            background-color:#f5f4f0;color:#122b3a;font-size:8px;letter-spacing:.1em
          }
          #printArea.pa-receipt dl{grid-template-columns:minmax(0,.85fr) minmax(0,1.15fr);gap:2px 6px;font-size:8.5px}
          #printArea.pa-receipt dt{overflow-wrap:anywhere}
          #printArea.pa-receipt dd{text-align:right;overflow-wrap:anywhere}
          #printArea.pa-receipt table{table-layout:fixed;font-size:7.5px;line-height:1.2}
          #printArea.pa-receipt th,#printArea.pa-receipt td{padding:3px 4px;overflow-wrap:anywhere}
          #printArea.pa-receipt th{background-color:#f5f4f0;color:#a17d49;font-size:7px}
          #printArea.pa-receipt .pa-strong{
            padding:3px 5px;border-left:2px solid #c49a5a;background-color:#f5f4f0;color:#122b3a
          }
          #printArea.pa-receipt .pa-foot{
            margin-top:7px;padding-top:6px;border-top:1.5px solid #c49a5a;color:#718087;font-size:9px
          }
          #printArea.pa-receipt h2,#printArea.pa-receipt tr{break-inside:avoid;page-break-inside:avoid}
          #printArea.pa-receipt .pa-section-grid{break-inside:avoid;page-break-inside:avoid}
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

  function printDocument({ heading, reference, sections, footer, layout, propertyInfo }) {
    const area = ensurePrintArea();
    area.replaceChildren();
    area.className = layout === "receipt" ? "pa-receipt" : "";
    const brand = document.createElement("div");
    brand.className = "pa-brand";
    const mark = document.createElement("span");
    mark.className = "pa-mark";
    mark.textContent = "L";
    const brandCopy = document.createElement("span");
    brandCopy.className = "pa-brand-copy";
    brandCopy.append(document.createTextNode("LUNARA"));
    const brandSmall = document.createElement("small");
    brandSmall.textContent = "HOTEL & RESORT";
    brandCopy.appendChild(brandSmall);
    brand.append(mark, brandCopy);
    const title = document.createElement("h1");
    title.textContent = heading;
    area.appendChild(brand);
    if (propertyInfo) {
      const property = document.createElement("p");
      property.className = "pa-property";
      property.textContent = propertyInfo;
      area.appendChild(property);
    }
    area.appendChild(title);
    if (reference) {
      const ref = document.createElement("p");
      ref.className = "pa-ref";
      ref.textContent = reference;
      area.appendChild(ref);
    }
    const receiptLayout = layout === "receipt";
    const sectionContainer = receiptLayout ? document.createElement("div") : area;
    if (receiptLayout) sectionContainer.className = "pa-section-grid";
    sections.forEach((section) => {
      const sectionElement = receiptLayout ? document.createElement("section") : null;
      if (sectionElement) {
        sectionElement.className = "pa-section";
        const title = String(section.title || "").toLowerCase();
        if (["payment summary", "payment transactions"].includes(title)) sectionElement.classList.add("pa-section--wide");
      }
      const target = sectionElement || sectionContainer;
      if (section.title) {
        const h2 = document.createElement("h2");
        h2.textContent = section.title;
        target.appendChild(h2);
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
        target.appendChild(list);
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
        target.appendChild(table);
      }
      if (sectionElement) sectionContainer.appendChild(sectionElement);
    });
    if (receiptLayout) area.appendChild(sectionContainer);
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

