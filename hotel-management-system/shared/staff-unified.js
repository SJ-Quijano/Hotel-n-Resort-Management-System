"use strict";

(() => {
  function formatDisplayName(value) {
    const name = String(value || "").trim();
    return name ? name.charAt(0).toUpperCase() + name.slice(1) : "";
  }

  function getDepartmentLabel() {
    if (document.body.classList.contains("adm")) return "ADMINISTRATION";
    if (document.body.classList.contains("housekeeping-page")) {
      return document.getElementById("activeViewLabel")?.textContent.trim() || "HOUSEKEEPING";
    }
    if (document.body.classList.contains("maintenance-page")) {
      return document.getElementById("activeViewLabel")?.textContent.trim() || "MAINTENANCE";
    }
    if (document.querySelector(".receptionist-shell")) return "FRONT DESK";
    return "PROPERTY MANAGEMENT";
  }

  function getDisplayName(root) {
    const explicit = root.querySelector("#userName, #guestName");
    const greetingName = root.querySelector(".hk-greeting strong, .mt-greeting strong");
    const value = explicit?.textContent?.trim() || greetingName?.textContent?.trim();
    return formatDisplayName(value || "Staff");
  }

  function getRoleLabel(root) {
    const roleElement = root.querySelector(
      "#roleBadge, .adm-badge, .hk-role-badge, .mt-role-badge"
    );
    const value = roleElement?.textContent?.replace(/^[^\w]+/, "").trim();
    if (value && !/staff workspace/i.test(value)) return value;
    if (document.body.classList.contains("adm")) return "Administrator";
    if (document.body.classList.contains("housekeeping-page")) return "Housekeeping";
    if (document.body.classList.contains("maintenance-page")) return "Maintenance";
    if (document.querySelector(".receptionist-shell")) return "Receptionist";
    return "Staff";
  }

  function removeStaffFooters(root) {
    root.querySelectorAll(
      ".hk-footer, .mt-footer, .rc-footer, .sidebar-foot, .hk-sidebar-foot, .mt-sidebar-foot, .adm-foot"
    ).forEach((element) => {
      if (element.classList.contains("adm-foot")) return;
      element.remove();
    });
  }

  function normalizeTopBar(root) {
    const topbar = root.querySelector(
      ".topbar, .adm-top, .hk-topbar, .mt-topbar"
    );
    if (!topbar) return;

    topbar.classList.add("staff-topbar");

    let department = topbar.querySelector(
      "#sectionEyebrow, #activeViewLabel, #eyebrow, .eyebrow, .hk-eyebrow, .mt-eyebrow, .adm-eyebrow"
    );
    if (!department) {
      department = document.createElement("p");
      department.className = "eyebrow";
      topbar.prepend(department);
    }
    const departmentLabel = getDepartmentLabel();
    if (department.textContent.trim() !== departmentLabel) {
      department.textContent = departmentLabel;
    }

    let nameElement = topbar.querySelector("#userName");
    let greeting = nameElement?.parentElement ||
      topbar.querySelector(".who, .lunara-greeting, .hk-greeting, .mt-greeting");
    if (!greeting) {
      greeting = document.createElement(topbar.classList.contains("hk-topbar") ||
        topbar.classList.contains("mt-topbar") ? "p" : "div");
      greeting.className = topbar.classList.contains("hk-topbar")
        ? "hk-greeting"
        : topbar.classList.contains("mt-topbar")
          ? "mt-greeting"
          : "who";
      department.after(greeting);
    }

    if (!nameElement || nameElement.parentElement !== greeting) {
      nameElement = greeting.querySelector("strong");
    }
    if (!nameElement) {
      nameElement = document.createElement("strong");
      greeting.appendChild(nameElement);
    }
    nameElement.id = "userName";
    const greetingPrefix = greeting.firstChild;
    if (greetingPrefix?.nodeType === Node.TEXT_NODE) {
      if (greetingPrefix.nodeValue !== "Good day, ") greetingPrefix.nodeValue = "Good day, ";
    } else {
      greeting.insertBefore(document.createTextNode("Good day, "), nameElement);
    }
    const name = getDisplayName(root);
    if (nameElement.textContent !== name) nameElement.textContent = name;

    const roleElement = topbar.querySelector(
      "#roleBadge, .adm-badge, .hk-role-badge, .mt-role-badge"
    );
    if (roleElement) {
      const roleLabel = getRoleLabel(root);
      if (roleElement.textContent.trim() !== roleLabel) roleElement.textContent = roleLabel;
      roleElement.classList.add("lunara-role-badge");
    }
  }

  function normalizeSidebar(root) {
    const aside = root.querySelector(
      ".sidebar, .adm-side, .hk-sidebar, .mt-sidebar"
    );
    if (!aside) return;

    let logoutButton = aside.querySelector(
      "#logoutButton, #logoutBtn, .hk-nav-logout, .mt-nav-logout, .lunara-staff-logout"
    );
    if (!logoutButton) {
      logoutButton = [...aside.querySelectorAll("button, a")]
        .find((element) => /^(logout|log out)$/i.test(element.textContent.trim()));
    }

    aside.querySelectorAll(
      ".sidebar-foot, .hk-sidebar-foot, .mt-sidebar-foot, .adm-foot"
    ).forEach((element) => element.remove());

    if (!aside.querySelector(".lunara-staff-logout-block")) {
      const block = document.createElement("div");
      block.className = "lunara-staff-logout-block";
      aside.appendChild(block);
    }
    const block = aside.querySelector(".lunara-staff-logout-block");

    if (logoutButton) {
      logoutButton.classList.remove("nav-item", "role-logout-button");
      logoutButton.classList.add("lunara-staff-logout");
      if (logoutButton.textContent.trim() !== "Log out") logoutButton.textContent = "Log out";
      if (logoutButton.getAttribute("type") !== "button") logoutButton.setAttribute("type", "button");
      if (logoutButton.parentElement !== block) block.appendChild(logoutButton);
    } else {
      const fallback = document.createElement("button");
      fallback.type = "button";
      fallback.className = "lunara-staff-logout";
      fallback.textContent = "Log out";
      fallback.addEventListener("click", async () => {
        if (typeof RoleGuard !== "undefined" && RoleGuard.signOutWithConfirmation) {
          await RoleGuard.signOutWithConfirmation("../public/home.html");
        }
      });
      block.appendChild(fallback);
    }

    aside.querySelectorAll(".hk-nav-group, .mt-nav-group").forEach((group) => {
      if (!group.querySelector("a, button") ||
          !group.textContent.trim()) group.remove();
    });
  }

  function normalizeMenuToggle(root) {
    const topbar = root.querySelector(
      ".staff-topbar, .topbar, .adm-top, .hk-topbar, .mt-topbar"
    );
    if (!topbar) return;

    let button = topbar.querySelector(
      "#menuBtn, #menuToggle, .adm-menu, .lunara-staff-menu"
    );
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.className = "lunara-staff-menu";
      button.setAttribute("aria-label", "Open menu");
      button.textContent = "☰";
      topbar.prepend(button);
    } else {
      button.classList.add("lunara-staff-menu");
    }
    if (button.dataset.lunaraStaffMenuBound !== "true") {
      button.dataset.lunaraStaffMenuBound = "true";
      button.addEventListener("click", () => {
        document.body.classList.toggle("lunara-staff-sidebar-open");
        button.setAttribute(
          "aria-expanded",
          String(document.body.classList.contains("lunara-staff-sidebar-open"))
        );
      });
    }
  }

  function apply(root) {
    if (!root.classList.contains("lunara-staff")) root.classList.add("lunara-staff");
    removeStaffFooters(root);
    normalizeTopBar(root);
    normalizeSidebar(root);
    normalizeMenuToggle(root);

    root.querySelectorAll(".lunara-staff-logout-block").forEach((block) => {
      block.querySelectorAll("button").forEach((button, index) => {
        if (index > 0) button.remove();
      });
    });
  }

  function start() {
    apply(document.body);
    const observer = new MutationObserver(() => apply(document.body));
    const topbar = document.querySelector(".topbar, .adm-top, .hk-topbar, .mt-topbar");
    const navigation = document.querySelector("#nav, .hk-nav, .mt-nav");
    const options = { childList: true, subtree: true, characterData: true };
    if (topbar) observer.observe(topbar, options);
    if (navigation) observer.observe(navigation, options);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
