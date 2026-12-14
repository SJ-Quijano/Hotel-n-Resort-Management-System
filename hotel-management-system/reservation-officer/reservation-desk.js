// Provides reservation desk reservation desk behavior and data handling.
/* Reservation officer workspace for staff/dashboard.html. */
(function () {
  "use strict";

  const ROUTES = [
    "Booking Calendar",
    "Room Availability",
    "Guest Booking Details",
    "Reservation Requests",
    "Booking Changes",
    "Cancellation Records",
    "Reservation Reports",
    "New Reservation"
  ];

  function handles(name) {
    return ROUTES.includes(name);
  }

  async function render(name, content) {
    if (name === "Guest Booking Details") return window.ReservationDeskPages.renderRegister(content);
    if (name === "New Reservation") return window.ReservationDeskPages.renderBooking(content, "New Reservation");
    if (name === "Booking Calendar") return window.ReservationDeskSchedule.renderCalendar(content);
    if (name === "Room Availability") return window.ReservationDeskSchedule.renderAvailabilityPage(content);
    if (name === "Reservation Requests") return window.ReservationDeskRecords.renderRequests(content);
    if (name === "Booking Changes") return window.ReservationDeskRecords.renderChanges(content);
    if (name === "Cancellation Records") return window.ReservationDeskRecords.renderCancellations(content);
    if (name === "Reservation Reports") return window.ReservationDeskRecords.renderReports(content);
  }

  window.ReservationDesk = {
    handles,
    render,
    overview: window.ReservationDeskPages.overview,
    renderBooking: window.ReservationDeskPages.renderBooking
  };
})();
